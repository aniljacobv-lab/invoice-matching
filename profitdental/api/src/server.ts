import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { Store, defaultStoreFile } from './store.js';
import { routes } from './routes.js';
import { aiStatus } from './lib/ai.js';
import { createSpannerStoreFromEnv, type SpannerStore } from './lib/spanner-store.js';
import { createWarehouseFromEnv, type Warehouse, type Snapshot } from './lib/warehouse.js';
import { createLedgerFromEnv, type Ledger } from './lib/centauri.js';
import { createAuth, tokenOf, sessionCookie, AuthError, type Auth, type User } from './lib/auth.js';
import { createMcp, type McpTool } from './lib/mcp.js';
import { openDentalFromEnv, type OpenDentalConfig } from './lib/pms.js';

/** .env in the working directory, read once at start; real environment variables win */
function loadEnv() {
  try { for (const line of readFileSync(resolve(process.cwd(), '.env'), 'utf8').split('\n')) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2'); } } catch { /* no .env */ }
}
function findWebDist(): string | null {
  const here = fileURLToPath(new URL('.', import.meta.url));
  for (const c of [resolve(here, '../../web/dist'), resolve(process.cwd(), '../web/dist'), resolve(process.cwd(), 'web/dist')]) if (existsSync(join(c, 'index.html'))) return c;
  return null;
}

const MIRROR_AFTER_MS = 20_000;
/**
 * The app. `spanner` and `warehouse` are made from the environment unless they are handed in (the tests hand in their
 * own, or null for neither): SPANNER_INSTANCE with PROFITDENTAL_SPANNER_DATABASE (else SPANNER_DATABASE) for the system
 * of record, PROFITDENTAL_BQ_DATASET for the BigQuery warehouse.
 */
export async function buildServer(storeFile: string | null = defaultStoreFile(), opts: { spanner?: SpannerStore | null; warehouse?: Warehouse | null; ledger?: Ledger | null; auth?: Auth; pms?: { openDental?: OpenDentalConfig | null; fetchFn?: typeof fetch; bridgeToken?: string; everyHours?: number } } = {}) {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', bodyLimit: 30 * 1024 * 1024 });
  await app.register(cors, { origin: true });
  const orgId = process.env.PROFITDENTAL_ORG_ID || 'default';
  const log = { log: (...a: unknown[]) => app.log.info(a.join(' ')), error: (...a: unknown[]) => app.log.error(a.join(' ')) };
  const spanner = opts.spanner !== undefined ? opts.spanner : await createSpannerStoreFromEnv({ orgId, log });
  const warehouse = opts.warehouse !== undefined ? opts.warehouse : await createWarehouseFromEnv({ orgId, log });
  const ledger = opts.ledger !== undefined ? opts.ledger : createLedgerFromEnv({ orgId, log });
  const store = await Store.open({ file: storeFile, spanner, log });
  const mediaDir = join(storeFile ? dirname(storeFile) : resolve(process.cwd(), '.data'), 'media');
  mkdirSync(mediaDir, { recursive: true });

  /* sign-in: every /api request is checked here, before anything is read. /api/session is how a browser signs in. */
  const auth = opts.auth ?? createAuth(); const secure = !!process.env.K_SERVICE || process.env.NODE_ENV === 'production';
  app.addHook('onRequest', async (req, reply) => {
    /* the office bridge is a program, not a person: /api/pms/push checks its own token and is closed without one */
    if (!req.url.startsWith('/api/') || req.url.split('?')[0] === '/api/session' || req.url.split('?')[0] === '/api/pms/push' || auth.mode === 'off') return;
    if (auth.mode === 'locked') return reply.code(503).send({ error: auth.describe().reason });
    /* a change made with the cookie must come from this app's own pages */
    const origin = req.headers.origin; if (origin && req.method !== 'GET' && !req.headers.authorization) { const host = new URL(origin).host; if (host !== req.headers.host && host !== req.headers['x-forwarded-host']) return reply.code(403).send({ error: 'That request did not come from this app.' }); }
    const token = tokenOf(req.headers); if (!token) return reply.code(401).send({ error: 'Sign in to continue.', signIn: true });
    try { (req as { user?: User }).user = await auth.verify(token); } catch (e) { const err = e instanceof AuthError ? e : new AuthError('Sign in again.'); return reply.code(err.status).send({ error: err.message, signIn: err.status === 401 }); }
  });
  /* what the API answers is one practice's own: never kept by a browser cache or by the CDN in front (Firebase Hosting) */
  app.addHook('onSend', async (req, reply) => { if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'private, no-store'); });
  app.get('/api/session', async (req) => { const d = auth.describe(); if (d.mode !== 'firebase') return { ...d, user: null }; const token = tokenOf(req.headers); let user: User | null = null; if (token) user = await auth.verify(token).catch(() => null); return { ...d, user }; });
  app.post('/api/session', async (req, reply) => {
    const token = String((req.body as { idToken?: unknown } | null)?.idToken ?? ''); if (!token) return reply.code(400).send({ error: 'No sign-in token was sent.' });
    try { const user = await auth.verify(token); reply.header('Set-Cookie', sessionCookie(token, secure)); return { user }; } catch (e) { const err = e instanceof AuthError ? e : new AuthError('Sign in again.'); return reply.code(err.status).send({ error: err.message }); }
  });
  app.delete('/api/session', async (_req, reply) => { reply.header('Set-Cookie', sessionCookie(null, secure)); return { ok: true }; });

  /* the practice is read again when another instance has written; a change is answered only once it is committed */
  app.addHook('onRequest', async (req) => { if (req.url.startsWith('/api/')) await store.refresh(); });
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method === 'GET' || !req.url.startsWith('/api/')) return payload;
    try { await store.settled(); return payload; } catch (e) { reply.code(503).type('application/json; charset=utf-8'); return JSON.stringify({ error: (e as Error).message }); }
  });

  /* the BigQuery warehouse follows the practice: loaded at start, and again a little after the last change */
  const snapshot = (): Snapshot => { const today = new Date().toISOString().slice(0, 10); return { today, book: store.book(today), sample: store.usingSampleBook, pieces: store.pieces, contacted: store.contacted }; };
  let mirrored = -1, timer: NodeJS.Timeout | null = null;
  const mirror = async () => { if (!warehouse) return null; mirrored = store.changes; return warehouse.sync(snapshot()); };
  if (warehouse) {
    void mirror();
    app.addHook('onResponse', async () => { if (store.changes === mirrored || timer) return; timer = setTimeout(() => { timer = null; void mirror(); }, MIRROR_AFTER_MS); timer.unref(); });
  }
  app.addHook('onClose', async () => { if (timer) clearTimeout(timer); await store.close(); });

  app.get('/health', async () => ({ ok: true, storage: store.storage().kind }));
  const hours = Number(process.env.OPENDENTAL_SYNC_HOURS); const pms = opts.pms ?? { openDental: openDentalFromEnv(), bridgeToken: process.env.PROFITDENTAL_BRIDGE_TOKEN ?? '', everyHours: process.env.OPENDENTAL_SYNC_HOURS && Number.isFinite(hours) ? Math.max(0, hours) : 24 };
  let tools: McpTool[] = []; const mcpToken = (process.env.PROFITDENTAL_MCP_TOKEN || '').trim();
  await app.register((api, _o, done) => { routes(api, store, mediaDir, { warehouse, mirror, ledger, auth: auth.describe(), connector: !!mcpToken, pms, expose: (v) => { tools = v.tools; } }).then(() => done(), done); }, { prefix: '/api' });
  /* the connector for Claude and other assistants: read-only, totals only, closed unless PROFITDENTAL_MCP_TOKEN is set */
  const mcp = createMcp({ tools, token: mcpToken, log: { warn: (...a) => app.log.warn(a.join(' ')) } });
  app.all<{ Params: { '*': string } }>('/mcp*', async (req, reply) => {
    const path = req.url.split('?')[0]!; const pathToken = /^\/mcp\/([^/]+)$/.exec(path)?.[1];
    if (mcp.enabled && req.method === 'POST') await store.refresh();
    const r = await mcp.handle({ method: req.method, path, authorization: req.headers.authorization, pathToken, body: req.body });
    for (const [k, v] of Object.entries(r.headers ?? {})) reply.header(k, v);
    return reply.code(r.status).send(r.body);
  });
  /* a post's picture: from this machine's disk, or from Spanner when another instance drew it */
  app.get<{ Params: { name: string } }>('/media/:name', async (req, reply) => {
    const name = req.params.name; if (!/^[A-Za-z0-9_-]+\.(png|jpg)$/.test(name)) return reply.code(404).send({ error: 'not_found' });
    const type = name.endsWith('.png') ? 'image/png' : 'image/jpeg'; const file = join(mediaDir, name);
    if (existsSync(file)) return reply.type(type).send(readFileSync(file));
    const held = await store.getMedia(name); if (!held) return reply.code(404).send({ error: 'not_found' });
    return reply.type(held.contentType).send(held.data);
  });

  const webDist = findWebDist();
  if (webDist) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/', wildcard: false });
    app.setNotFoundHandler((req, reply) => (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/media/') && !req.url.startsWith('/mcp') && !req.url.startsWith('/.well-known/') ? reply.type('text/html').send(readFileSync(join(webDist, 'index.html'), 'utf8')) : reply.code(404).send({ error: 'not_found' })));
  }
  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnv();
  const app = await buildServer();
  const ai = aiStatus();
  app.log.info(ai.available ? `[ai] on · ${ai.model}` : `[ai] off · ${ai.reason}`);
  app.log.info(process.env.SPANNER_INSTANCE ? '[storage] Google Cloud Spanner' : '[storage] local file · set SPANNER_INSTANCE and PROFITDENTAL_SPANNER_DATABASE for Spanner');
  app.log.info(process.env.CENTAURI_URL ? `[ledger] Centauri at ${process.env.CENTAURI_URL}` : '[ledger] off · set CENTAURI_URL to keep the agents\' record in Centauri too');
  app.log.info(process.env.PROFITDENTAL_BQ_DATASET ? `[warehouse] BigQuery dataset ${process.env.PROFITDENTAL_BQ_DATASET}` : '[warehouse] off · set PROFITDENTAL_BQ_DATASET for BigQuery');
  await app.listen({ port: Number(process.env.PORT || 3002), host: process.env.HOST || '0.0.0.0' });
}
