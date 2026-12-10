// The practice's agents, the Centauri ledger, sign-in and the assistant connector. Nothing here leaves the
// machine: Centauri and Google's certificate endpoint are stand-ins, and sign-in tokens are signed with a
// key made for the test.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, createSign } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

process.env.NODE_ENV = 'test';
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_KEY', 'OPENAI_KEY', 'OPENAI_API_KEY', 'GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROK_KEY', 'XAI_API_KEY', 'META_KEY', 'KIMI_KEY', 'MOONSHOT_API_KEY', 'GLM_KEY', 'ZAI_API_KEY', 'CENTAURI_URL', 'PROFITDENTAL_AI', 'PROFITDENTAL_AUTH', 'FIREBASE_PROJECT_ID', 'PROFITDENTAL_ALLOWED_EMAILS', 'K_SERVICE']) delete process.env[k];
process.env.PROFITDENTAL_MCP_TOKEN = 'test-connector-token';

const { createLedger } = await import('../src/lib/centauri.js');
const { createAuth, tokenOf, sessionCookie } = await import('../src/lib/auth.js');
const { sampleBook } = await import('../src/lib/demo.js');
const { buildServer } = await import('../src/server.js');

const dir = mkdtempSync(join(tmpdir(), 'profitdental-agents-'));
type Sent = { url: string; method: string; headers: Record<string, string>; body: any };
const sent: Sent[] = []; let centauriUp = true;
/** a stand-in for Centauri: remembers what it was sent and answers the way the real one does */
const centauri = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url)); const body = init?.body ? JSON.parse(String(init.body)) : null;
  sent.push({ url: u.pathname + u.search, method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>, body });
  if (!centauriUp) return new Response(JSON.stringify({ error: 'down for the test' }), { status: 503 });
  if (u.pathname === '/v1/append') return new Response(JSON.stringify({ appended: body.events.map((_: unknown, i: number) => `ev-${sent.length}-${i}`) }));
  if (u.pathname === '/v1/history') return new Response(JSON.stringify({ events: sent.filter((s) => s.url === '/v1/append').flatMap((s) => s.body.events).filter((e: { subject: string }) => e.subject === u.searchParams.get('subject')) }));
  if (u.pathname === '/v1/stats') return new Response(JSON.stringify({ events: 42 }));
  return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
}) as typeof fetch;

let app: FastifyInstance;
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => { const r = await app.inject({ method, url: '/api' + url, ...(payload !== undefined ? { payload: payload as object } : {}) }); return { status: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body }; };
const mcp = async (body: unknown, headers: Record<string, string> = { authorization: 'Bearer test-connector-token' }, url = '/mcp') => { const r = await app.inject({ method: 'POST', url, payload: body as object, headers }); return { status: r.statusCode, body: r.body ? r.json() : null }; };

before(async () => { app = await buildServer(join(dir, 'store.json'), { ledger: createLedger({ url: 'https://centauri.test/', token: 'ledger-token', orgId: 'org1', fetchFn: centauri, log: { log() {}, error() {} } }) }); });
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });

/* ── the agents ─────────────────────────────────────────────────────────── */
test('every seat reports, and what the agents ask is one list, most important first, with a reason for its place', async () => {
  const { status, body } = await call('GET', '/agents');
  assert.equal(status, 200); assert.equal(body.seats.length, 8); assert.equal(body.sample, true);
  assert.ok(body.ask.length >= 8, 'the sample practice gives the agents something to ask'); assert.ok(body.worth > 0);
  for (let i = 1; i < body.ask.length; i++) assert.ok(body.ask[i - 1].priority >= body.ask[i].priority, 'ranked');
  for (const a of body.ask) { assert.ok(a.title && a.why && a.reason && a.guardrailWhy, a.id); assert.ok(body.seats.some((s: { key: string }) => s.key === a.seat)); assert.equal(a.status, 'ask'); }
  assert.equal(new Set(body.ask.map((a: { id: string }) => a.id)).size, body.ask.length, 'no suggestion is asked twice');
  assert.equal(body.todo.length, 0); assert.equal(body.handled.length, 0);
  const today = (await call('GET', '/today')).body.agents; assert.equal(today.waiting, body.ask.length); assert.equal(today.top.length, 3); assert.equal(today.top[0].id, body.ask[0].id);
});

test('two agents pulling opposite ways on the same chair are shown as a disagreement, on both suggestions', async () => {
  const { body } = await call('GET', '/agents');
  assert.ok(body.conflicts.length >= 1, 'the sample practice has a full hygiene chair and a recall list');
  for (const c of body.conflicts) {
    assert.ok(c.aTitle && c.bTitle && c.note); const a = [...body.ask, ...body.todo].find((x: { id: string }) => x.id === c.a);
    assert.ok(a.conflicts.some((x: { with: string }) => x.with === c.b), 'the suggestion itself carries the disagreement');
  }
});

test('an answer is kept, moves the suggestion, and a refusal needs a reason', async () => {
  const first = (await call('GET', '/agents')).body.ask[0];
  assert.equal((await call('POST', '/agents/decide', { action: first.id, what: 'skipped' })).status, 409, 'not now needs a reason');
  assert.equal((await call('POST', '/agents/decide', { action: first.id, what: 'adjusted' })).status, 409, 'a change needs saying what changed');
  assert.equal((await call('POST', '/agents/decide', { action: 'nothing:like:this', what: 'approved' })).status, 409);
  assert.equal((await call('POST', '/agents/decide', { action: first.id, what: 'sideways' })).status, 400);

  const ok = await call('POST', '/agents/decide', { action: first.id, what: 'approved' });
  assert.equal(ok.status, 200); assert.equal(ok.body.decision.what, 'approved'); assert.equal(ok.body.decision.seat, first.seat); assert.equal(ok.body.decision.value, first.value);
  assert.ok(!ok.body.ask.some((a: { id: string }) => a.id === first.id)); assert.ok(ok.body.todo.some((a: { id: string }) => a.id === first.id), 'approved work goes on the to-do list');
  assert.equal(ok.body.record[0].action, first.id); assert.equal(ok.body.recorded, 1);

  const done = await call('POST', '/agents/decide', { action: first.id, what: 'done', worked: true });
  assert.equal(done.status, 200); assert.ok(!done.body.todo.some((a: { id: string }) => a.id === first.id)); assert.ok(!done.body.ask.some((a: { id: string }) => a.id === first.id), 'done work is not asked again straight away');

  const second = done.body.ask[0];
  const no = await call('POST', '/agents/decide', { action: second.id, what: 'skipped', reason: 'Not this month' });
  assert.equal(no.status, 200); assert.ok(!no.body.ask.some((a: { id: string }) => a.id === second.id), 'a refused suggestion rests');
  const back = await call('POST', '/agents/decide', { action: second.id, what: 'undone' });
  assert.equal(back.status, 200); assert.ok(back.body.ask.some((a: { id: string }) => a.id === second.id), 'and undoing the answer brings it back');

  const rec = (await call('GET', `/agents/record?action=${encodeURIComponent(first.id)}`)).body;
  assert.deepEqual(rec.decisions.map((d: { what: string }) => d.what), ['done', 'approved'], 'the record keeps every answer, newest first');
});

test('how much an agent does on its own is the dentist\'s setting, and big or uncertain work always comes back to a person', async () => {
  const bad = await call('PUT', '/agents/settings', { stages: { patients: 'runs-everything' } }); assert.equal(bad.status, 400);
  const set = await call('PUT', '/agents/settings', { stages: { patients: 'exceptions', marketing: 'delegated' }, priorities: ['hygiene-chair'], limit: 2500 });
  assert.equal(set.status, 200); assert.equal(set.body.settings.stages.patients, 'exceptions'); assert.equal(set.body.seats.find((s: { key: string }) => s.key === 'marketing').stage, 'delegated');
  assert.equal(set.body.seats.find((s: { key: string }) => s.key === 'schedule').stage, 'recommend', 'a seat that was not named keeps its setting');
  assert.ok(set.body.handled.length >= 1, 'something routine is taken on');
  for (const a of set.body.handled) { assert.ok(['patients', 'marketing'].includes(a.seat)); assert.equal(a.guardrail, 'within'); assert.ok(a.confidence >= 70, 'nothing under the confidence floor'); if (a.seat === 'patients') assert.ok(a.value <= 2500, 'nothing over the limit is taken on alone'); else assert.equal(a.routine, true); }
  for (const a of set.body.ask.filter((x: { seat: string }) => x.seat === 'patients' || x.seat === 'marketing')) assert.equal(a.guardrail, 'person', 'what is still asked is what a person must decide');
  assert.ok(set.body.ask.filter((a: { aligned: boolean }) => a.aligned).length >= 1, 'a stated priority marks the suggestions that serve it');
  const hire = [...set.body.ask, ...set.body.todo].filter((a: { seat: string }) => a.seat === 'team'); for (const a of hire) assert.equal(a.guardrail, 'person', 'hiring is never delegated');
  await call('PUT', '/agents/settings', { stages: { patients: 'recommend', marketing: 'recommend' }, priorities: [] });
});

/* ── the Centauri ledger ────────────────────────────────────────────────── */
test('each answer is written to Centauri as one fact on the suggestion\'s own subject, with totals only', async () => {
  const appended = sent.filter((s) => s.url === '/v1/append'); assert.ok(appended.length >= 4, 'approve, done, not now, undo');
  const names = sampleBook().patients.slice(0, 300);
  for (const s of appended) {
    assert.equal(s.headers.Authorization, 'Bearer ledger-token'); assert.equal(s.body.events.length, 1); const e = s.body.events[0];
    assert.match(e.subject, /^pd:org1:decision:/); assert.equal(e.facet, 'decision'); assert.equal(e.provenance, 'HUMAN_DECISION'); assert.equal(e.source_system, 'profitdental'); assert.ok(e.effective_time && e.source_ref);
    const text = JSON.stringify(e); for (const p of names) { assert.ok(!text.includes(`${p.firstName} ${p.lastName}`)); assert.ok(!p.email || !text.includes(p.email)); assert.ok(!p.phone || !text.includes(p.phone)); }
  }
  const action = appended[0]!.body.events[0].subject.replace('pd:org1:decision:', '');
  const led = await call('GET', `/agents/ledger?action=${encodeURIComponent(action)}`);
  assert.equal(led.status, 200); assert.equal(led.body.status.connected, true); assert.equal(led.body.status.events, 42); assert.deepEqual(led.body.events.map((e: { value: { what: string } }) => e.value.what), ['approved', 'done']);
  assert.equal((await call('GET', '/status')).body.ledger.where, 'centauri.test');
});

test('a Centauri that is down never blocks an answer', async () => {
  centauriUp = false;
  try {
    const next = (await call('GET', '/agents')).body.ask[0]; const r = await call('POST', '/agents/decide', { action: next.id, what: 'approved' });
    assert.equal(r.status, 200); assert.ok(r.body.todo.some((a: { id: string }) => a.id === next.id), 'the answer is kept in the practice\'s own record');
    await new Promise((res) => setTimeout(res, 20));
    const st = (await call('GET', '/status')).body.ledger; assert.equal(st.configured, true); assert.equal(st.connected, false); assert.match(st.lastError, /503/);
  } finally { centauriUp = true; }
});

/* ── the connector for Claude and other assistants ──────────────────────── */
test('the connector speaks MCP, is closed without its token, and offers only read-only tools', async () => {
  assert.equal((await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, {})).status, 401);
  assert.equal((await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { authorization: 'Bearer wrong-token-of-any-length' })).status, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/mcp' })).statusCode, 405);
  for (const u of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server', '/mcp/.well-known/openid-configuration']) assert.equal((await app.inject({ method: 'GET', url: u })).statusCode, 404, 'no sign-in is advertised: the connector takes its token');

  const init = await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.status, 200); assert.equal(init.body.result.protocolVersion, '2025-06-18'); assert.equal(init.body.result.serverInfo.name, 'profitdental'); assert.match(init.body.result.instructions, /read-only/);
  assert.equal((await mcp({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const byPath = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, {}, '/mcp/test-connector-token'); assert.equal(byPath.status, 200, 'the token may ride in the address, as Centauri allows');
  const tools = byPath.body.result.tools; assert.equal(tools.length, 8);
  for (const t of tools) { assert.equal(t.annotations.readOnlyHint, true); assert.equal(t.inputSchema.type, 'object'); assert.ok(t.description.length > 30); }
  assert.equal((await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'delete_everything' } })).body.error.code, -32602);
  assert.equal((await mcp({ jsonrpc: '2.0', id: 4, method: 'resources/list' })).body.error.code, -32601);
  const batch = await mcp([{ jsonrpc: '2.0', id: 5, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]); assert.equal(batch.body.length, 1);
});

test('every connector tool answers in words, marks sample figures, and never names a patient', async () => {
  const names = sampleBook().patients;
  const tools = (await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).body.result.tools as { name: string }[];
  for (const t of tools) {
    const r = await mcp({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: t.name, arguments: {} } });
    assert.equal(r.status, 200, t.name); assert.ok(!r.body.result.isError, t.name + ': ' + r.body.result.content[0].text.slice(0, 200));
    const text = r.body.result.content[0].text as string; assert.ok(text.length > 60, t.name); assert.match(text, /SAMPLE DATA/, t.name);
    assert.ok(!/undefined|NaN|\[object/.test(text), `${t.name}: ${text.match(/.{0,40}(undefined|NaN|\[object).{0,40}/)?.[0]}`);
    for (const p of names) { assert.ok(!text.includes(`${p.firstName} ${p.lastName}`), t.name); assert.ok(!p.email || !text.includes(p.email), t.name); assert.ok(!p.phone || !text.includes(p.phone), t.name); }
  }
  const few = await mcp({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'decisions_waiting', arguments: { limit: 2, seat: 'patients' } } });
  const lines = (few.body.result.content[0].text as string).split('\n').filter((l) => /^\d+\. /.test(l)); assert.ok(lines.length <= 2); for (const l of lines) assert.match(l, /\[Patient/);
});

/* ── sign-in ────────────────────────────────────────────────────────────── */
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64u = (v: object | Buffer) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString('base64url');
const NOW = 1_800_000_000_000;
/** a token the way Firebase issues one, signed with the test's own key */
function idToken(over: Record<string, unknown> = {}, key = privateKey, kid = 'kid-1') {
  const t = Math.floor(NOW / 1000);
  const claims = { iss: 'https://securetoken.google.com/pd-test', aud: 'pd-test', sub: 'user-1', iat: t - 10, exp: t + 3600, email: 'Dr.Rivera@cedargrove.example', email_verified: true, name: 'Dr. Rivera', firebase: { sign_in_provider: 'google.com' }, ...over };
  const head = b64u({ alg: 'RS256', kid, typ: 'JWT' }) + '.' + b64u(claims);
  return head + '.' + createSign('RSA-SHA256').update(head).sign(key).toString('base64url');
}
let certFetches = 0;
const certs = (async () => { certFetches++; return new Response(JSON.stringify({ 'kid-1': publicKey.export({ type: 'spki', format: 'pem' }) }), { headers: { 'cache-control': 'public, max-age=3600' } }); }) as unknown as typeof fetch;
const fbEnv = { PROFITDENTAL_AUTH: 'firebase', FIREBASE_PROJECT_ID: 'pd-test', FIREBASE_WEB_API_KEY: 'web-key', PROFITDENTAL_ALLOWED_EMAILS: 'dr.rivera@cedargrove.example, @partners.example' };
const fbAuth = () => createAuth({ env: fbEnv, fetchFn: certs, now: () => NOW });

test('sign-in is off on a laptop, locked on Cloud Run until it is set up, and says what the browser needs', () => {
  assert.equal(createAuth({ env: {} }).mode, 'off');
  const locked = createAuth({ env: { K_SERVICE: 'profitdental' } }); assert.equal(locked.mode, 'locked'); assert.match(locked.describe().reason!, /PROFITDENTAL_AUTH=firebase/);
  assert.equal(createAuth({ env: { K_SERVICE: 'profitdental', PROFITDENTAL_AUTH: 'off' } }).mode, 'off', 'a deployment guarded another way may say so');
  assert.equal(createAuth({ env: { FIREBASE_PROJECT_ID: 'p', PROFITDENTAL_ALLOWED_EMAILS: 'a@b.example' } }).mode, 'firebase');
  const d = fbAuth().describe(); assert.deepEqual(d.firebase, { apiKey: 'web-key', authDomain: 'pd-test.firebaseapp.com', projectId: 'pd-test' }); assert.equal(d.reason, null);
  assert.match(createAuth({ env: { PROFITDENTAL_AUTH: 'firebase', FIREBASE_PROJECT_ID: 'p' } }).describe().reason!, /nobody is admitted/);
  assert.equal(tokenOf({ authorization: 'Bearer abc.def.ghi' }), 'abc.def.ghi'); assert.equal(tokenOf({ cookie: 'a=1; __session=tok%2E1; b=2' }), 'tok.1'); assert.equal(tokenOf({}), null);
  assert.match(sessionCookie('t', true), /HttpOnly; SameSite=Lax; Max-Age=3600; Secure/); assert.match(sessionCookie(null, false), /Max-Age=0$/);
});

test('a Google sign-in on the list is admitted, and anything else is refused with the reason', async () => {
  const auth = fbAuth(); const user = await auth.verify(idToken());
  assert.deepEqual(user, { uid: 'user-1', email: 'dr.rivera@cedargrove.example', name: 'Dr. Rivera' });
  await auth.verify(idToken()); assert.equal(certFetches, 1, 'Google\'s certificates are fetched once and kept');
  assert.equal((await auth.verify(idToken({ email: 'anyone@partners.example', sub: 'u2' }))).email, 'anyone@partners.example', 'a whole domain can be on the list');
  const refused = async (over: Record<string, unknown>, re: RegExp, status: number, key = privateKey) => assert.rejects(auth.verify(idToken({ sub: 'u-' + Math.random(), ...over }, key)), (e: Error & { status: number }) => { assert.match(e.message, re); assert.equal(e.status, status); return true; });
  await refused({ email: 'stranger@elsewhere.example' }, /not on this practice's list/, 403);
  await refused({ email_verified: false }, /no verified email/, 403);
  await refused({ firebase: { sign_in_provider: 'password' } }, /Google account/, 403);
  await refused({ aud: 'another-app' }, /different app/, 401);
  await refused({ iss: 'https://securetoken.google.com/another-app' }, /different app/, 401);
  await refused({ exp: Math.floor(NOW / 1000) - 5 }, /expired/, 401);
  await refused({}, /not signed by Google/, 401, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey);
  await assert.rejects(auth.verify('not-a-token'), /not a sign-in token/);
  const none = idToken(); const forged = b64u({ alg: 'none', kid: 'kid-1' }) + '.' + none.split('.')[1] + '.'; await assert.rejects(auth.verify(forged), /not a sign-in token/);
});

test('with sign-in on, the API answers nobody without a token, and the session cookie carries a browser', async () => {
  const guarded = await buildServer(join(dir, 'guarded.json'), { ledger: null, auth: fbAuth() });
  try {
    const get = (url: string, headers: Record<string, string> = {}) => guarded.inject({ method: 'GET', url, headers });
    const closed = await get('/api/today'); assert.equal(closed.statusCode, 401); assert.equal(closed.json().signIn, true);
    assert.equal((await get('/api/patients/lists')).statusCode, 401, 'every API address is behind it, whether or not it exists');
    assert.equal((await get('/health')).statusCode, 200);
    const who = (await get('/api/session')).json(); assert.equal(who.mode, 'firebase'); assert.equal(who.user, null); assert.equal(who.firebase.apiKey, 'web-key');
    assert.equal((await get('/api/today', { authorization: 'Bearer ' + idToken() })).statusCode, 200);
    assert.equal((await get('/api/today', { authorization: 'Bearer ' + idToken({ email: 'stranger@elsewhere.example', sub: 'x9' }) })).statusCode, 403);

    const signIn = await guarded.inject({ method: 'POST', url: '/api/session', payload: { idToken: idToken() } });
    assert.equal(signIn.statusCode, 200); assert.equal(signIn.json().user.email, 'dr.rivera@cedargrove.example');
    const cookie = String(signIn.headers['set-cookie']).split(';')[0]!; assert.match(cookie, /^__session=/);
    assert.equal((await get('/api/today', { cookie })).statusCode, 200); assert.equal((await get('/api/session', { cookie })).json().user.name, 'Dr. Rivera');
    assert.equal((await guarded.inject({ method: 'POST', url: '/api/session', payload: { idToken: idToken({ email: 'stranger@elsewhere.example', sub: 'x8' }) } })).statusCode, 403);

    /* an answer given with the cookie is recorded under that person's name, and only from the app's own pages */
    const first = (await get('/api/agents', { cookie })).json().ask[0];
    const cross = await guarded.inject({ method: 'POST', url: '/api/agents/decide', payload: { action: first.id, what: 'approved' }, headers: { cookie, origin: 'https://elsewhere.example', host: 'profitdental.example' } }); assert.equal(cross.statusCode, 403);
    const own = await guarded.inject({ method: 'POST', url: '/api/agents/decide', payload: { action: first.id, what: 'approved' }, headers: { cookie, origin: 'https://profitdental.example', host: 'profitdental.example' } });
    assert.equal(own.statusCode, 200); assert.equal(own.json().decision.by, 'dr.rivera@cedargrove.example');
    const out = await guarded.inject({ method: 'DELETE', url: '/api/session' }); assert.match(String(out.headers['set-cookie']), /Max-Age=0/);
  } finally { await guarded.close(); }

  const locked = await buildServer(join(dir, 'locked.json'), { ledger: null, auth: createAuth({ env: { K_SERVICE: 'profitdental' } }) });
  try { const r = await locked.inject({ method: 'GET', url: '/api/today' }); assert.equal(r.statusCode, 503); assert.match(r.json().error, /Sign-in is not set up/); assert.equal((await locked.inject({ method: 'GET', url: '/api/session' })).json().mode, 'locked'); } finally { await locked.close(); }
});
