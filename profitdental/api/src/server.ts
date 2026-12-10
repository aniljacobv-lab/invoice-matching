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
export async function buildServer(storeFile: string | null = defaultStoreFile(), opts: { spanner?: SpannerStore | null; warehouse?: Warehouse | null } = {}) {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test', bodyLimit: 12 * 1024 * 1024 });
  await app.register(cors, { origin: true });
  const orgId = process.env.PROFITDENTAL_ORG_ID || 'default';
  const log = { log: (...a: unknown[]) => app.log.info(a.join(' ')), error: (...a: unknown[]) => app.log.error(a.join(' ')) };
  const spanner = opts.spanner !== undefined ? opts.spanner : await createSpannerStoreFromEnv({ orgId, log });
  const warehouse = opts.warehouse !== undefined ? opts.warehouse : await createWarehouseFromEnv({ orgId, log });
  const store = await Store.open({ file: storeFile, spanner, log });
  const mediaDir = join(storeFile ? dirname(storeFile) : resolve(process.cwd(), '.data'), 'media');
  mkdirSync(mediaDir, { recursive: true });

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
  await app.register((api, _o, done) => { routes(api, store, mediaDir, { warehouse, mirror }).then(() => done(), done); }, { prefix: '/api' });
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
    app.setNotFoundHandler((req, reply) => (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/media/') ? reply.type('text/html').send(readFileSync(join(webDist, 'index.html'), 'utf8')) : reply.code(404).send({ error: 'not_found' })));
  }
  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnv();
  const app = await buildServer();
  const ai = aiStatus();
  app.log.info(ai.available ? `[ai] on · ${ai.model}` : `[ai] off · ${ai.reason}`);
  app.log.info(process.env.SPANNER_INSTANCE ? '[storage] Google Cloud Spanner' : '[storage] local file · set SPANNER_INSTANCE and PROFITDENTAL_SPANNER_DATABASE for Spanner');
  app.log.info(process.env.PROFITDENTAL_BQ_DATASET ? `[warehouse] BigQuery dataset ${process.env.PROFITDENTAL_BQ_DATASET}` : '[warehouse] off · set PROFITDENTAL_BQ_DATASET for BigQuery');
  await app.listen({ port: Number(process.env.PORT || 3002), host: process.env.HOST || '0.0.0.0' });
}
