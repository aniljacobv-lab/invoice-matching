import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

process.env.NODE_ENV = 'test';
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_KEY', 'OPENAI_KEY', 'OPENAI_API_KEY', 'GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROK_KEY', 'XAI_API_KEY', 'META_KEY', 'KIMI_KEY', 'MOONSHOT_API_KEY', 'GLM_KEY', 'ZAI_API_KEY', 'CENTAURI_URL', 'PROFITDENTAL_AI', 'META_PAGE_ID', 'META_PAGE_TOKEN', 'META_IG_USER_ID']) delete process.env[k];
const dir = mkdtempSync(join(tmpdir(), 'profitdental-'));
let app: FastifyInstance;
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => { const r = await app.inject({ method, url: '/api' + url, ...(payload !== undefined ? { payload: payload as object } : {}) }); return { status: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body }; };

before(async () => { const { buildServer } = await import('../src/server.js'); app = await buildServer(join(dir, 'store.json')); });
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });

test('status says AI is off and every channel is copy-and-paste until credentials are set', async () => {
  const { body } = await call('GET', '/status');
  assert.equal(body.ai.available, false); assert.equal(body.sampleBook, true);
  assert.equal(body.channels.length, 8); assert.ok(body.channels.every((c: { connected: boolean }) => !c.connected));
});

test('today gathers the day in one answer', async () => {
  const { status, body } = await call('GET', '/today');
  assert.equal(status, 200); assert.equal(body.moves.length, 3); assert.ok(body.totalExpected > 0); assert.ok(body.tip.text); assert.ok(body.market.finding.title); assert.ok(body.hiring.title);
});

test('a piece goes from draft to approved to published, and the checks hold the gate', async () => {
  const made = await call('POST', '/content/generate', { kind: 'social', topicKey: 'new-patient', channels: ['facebook', 'x'] });
  assert.equal(made.status, 200); const id = made.body.piece.id; assert.equal(made.body.piece.stage, 'draft'); assert.equal(made.body.piece.by, 'template');
  assert.equal((await call('POST', `/content/${id}/publish`, { channel: 'facebook' })).status, 409);           // not approved yet
  const first = await call('POST', `/content/${id}/approve`, {});                                             // the $99 offer raises a terms note
  assert.equal(first.status, 422); assert.equal(first.body.needsAcknowledgement, true);
  const ok = await call('POST', `/content/${id}/approve`, { acknowledged: true }); assert.equal(ok.body.stage, 'ready');
  const pub = await call('POST', `/content/${id}/publish`, { channel: 'facebook' });
  assert.equal(pub.body.result.mode, 'manual'); assert.match(pub.body.result.text, /Cedar Grove/); assert.equal(pub.body.piece.stage, 'ready');   // handed over, not yet posted
  const done = await call('POST', `/content/${id}/publish`, { channel: 'facebook', done: true }); assert.equal(done.body.piece.stage, 'posted'); assert.equal(done.body.piece.published[0].channel, 'facebook');
  const edited = await call('PUT', `/content/${id}`, { title: 'New title', scheduledFor: '2026-12-20', stage: 'posted' }); assert.equal(edited.body.title, 'New title'); assert.equal(edited.body.stage, 'posted');
  assert.equal((await call('POST', '/content/generate', { kind: 'social' })).status, 400);
});

test('editing an approved piece sends it back to draft', async () => {
  const id = (await call('POST', '/content/generate', { kind: 'print', topicKey: 'whitening', format: 'flyer' })).body.piece.id;
  assert.equal((await call('POST', `/content/${id}/approve`, { acknowledged: true })).body.stage, 'ready');
  const p = (await call('GET', '/content')).body.pieces.find((x: { id: string }) => x.id === id);
  assert.equal((await call('PUT', `/content/${id}`, { print: { ...p.print, headline: 'Guaranteed white teeth' } })).body.stage, 'draft');
  assert.match((await call('POST', `/content/${id}/approve`, {})).body.checks[0].message, /guarantee/);
});

test('newsletter is served as a finished email, with scripts stripped from edits', async () => {
  const id = (await call('POST', '/content/generate', { kind: 'newsletter', topicKey: 'gum-health' })).body.piece.id;
  const p = (await call('GET', '/content')).body.pieces.find((x: { id: string }) => x.id === id);
  await call('PUT', `/content/${id}`, { newsletter: { ...p.newsletter, html: p.newsletter.html + '<script>alert(1)</script>' } });
  const html = (await call('GET', `/content/${id}/email.html`)).body as string;
  assert.match(html, /<!doctype html>/); assert.ok(!html.includes('<script>')); assert.ok(html.includes('Bright Smile Dental'));
});

test('AI endpoints say plainly that no model is connected', async () => {
  for (const url of ['/content/ideas/ai', '/demand/research', '/grow/events/research', '/competitors/c1/research']) { const r = await call('POST', url, {}); assert.equal(r.status, 409, url); assert.match(r.body.error, /ANTHROPIC_API_KEY/); }
  assert.equal((await call('POST', '/team/pay-research', { role: 'hygienist' })).status, 409);
  const made = await call('POST', '/content/generate', { kind: 'video', topicKey: 'aligners', useAi: true }); assert.equal(made.body.piece.by, 'template'); assert.equal(made.body.piece.video.scenes.length, 5);
});

test('outreach can be ticked off, and survives a restart', async () => {
  const rev = (await call('GET', '/revenue')).body; const o = rev.opportunities[0]; const t = o.targets[0];
  await call('POST', '/revenue/contacted', { key: o.key, patientId: t.patientId, contacted: true });
  assert.equal((await call('GET', '/revenue')).body.opportunities[0].targets[0].contacted, true);
  assert.ok(existsSync(join(dir, 'store.json')));
  const { buildServer } = await import('../src/server.js'); const again = await buildServer(join(dir, 'store.json'));
  assert.equal((await again.inject({ url: '/api/revenue' })).json().opportunities[0].targets[0].contacted, true); await again.close();
});

test('adding your own competitor replaces the sample set; events plan into the board', async () => {
  const c = await call('POST', '/competitors', { name: 'Main Street Dental', services: ['cleaning', 'aligners'], rating: 4.5, reviewCount: 90 });
  assert.equal(c.status, 200); const list = (await call('GET', '/competitors')).body; assert.equal(list.competitors.length, 1); assert.equal(list.analysis.standing.of, 2);
  const grow = (await call('GET', '/grow')).body; assert.ok(grow.playbooks.length >= 8); const ev = grow.events[0];
  await call('PUT', `/grow/events/${ev.id}`, { status: 'attending' });
  const plan = await call('POST', `/grow/events/${ev.id}/plan`, {}); assert.ok(plan.body.pieces.length >= 1); assert.equal(plan.body.pieces[0].stage, 'idea'); assert.equal(plan.body.pieces[0].eventId, ev.id);
  assert.equal((await call('POST', '/grow/events', { name: 'No date' })).status, 400);
});

test('practice edits are validated and leave sample mode; import swaps in the real book', async () => {
  assert.equal((await call('PUT', '/practice', { brandColor: 'teal' })).status, 400);
  const p = await call('PUT', '/practice', { name: 'Oak Dental', services: ['cleaning', 'nonsense'] }); assert.equal(p.body.sample, false); assert.deepEqual(p.body.services, ['cleaning']);
  assert.equal((await call('POST', '/patients/import', { patients: 'name\nx\n' })).status, 400);
  const imp = await call('POST', '/patients/import', { patients: 'patient_id,first_name,last_name,date_of_birth\n1,Ann,Lee,1980-04-02\n', visits: 'patient_id,date,code,fee\n1,2025-01-10,D1110,125\n' });
  assert.deepEqual(imp.body.counts, { patients: 1, visits: 1, plans: 0, appointments: 0 });
  const st = (await call('GET', '/status')).body; assert.equal(st.sampleBook, false);
  assert.equal((await call('GET', '/revenue')).body.metrics.activePatients, 0);   // last seen almost two years ago
  assert.equal((await call('POST', '/reset', {})).status, 200); assert.equal((await call('GET', '/status')).body.sampleBook, true);
});

test('media upload accepts an image and refuses anything else', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const up = await call('POST', '/media', { dataUrl: png }); assert.match(up.body.url, /^\/media\/img-.*\.png$/);
  assert.equal((await app.inject({ url: up.body.url })).statusCode, 200);
  assert.equal((await call('POST', '/media', { dataUrl: 'data:text/html;base64,PGI+' })).status, 400);
});
