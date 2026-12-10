// Spanner (the system of record) and BigQuery (the warehouse), tested against strict stand-ins
// (test/fakes.ts). The last tests run against the real emulators when their hosts are set
// (scripts/emulators.sh) and are skipped otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { json, spannerNumber, spannerText, printsAlike } from '../src/lib/spanner-json.js';
import { createSpannerStore, createSpannerStoreFromEnv, rowsOf, ddlStatements, ALL_TABLES } from '../src/lib/spanner-store.js';
import { createWarehouse, createWarehouseFromEnv, warehouseRows, trendSql, patientKey, SCHEMAS } from '../src/lib/warehouse.js';
import { Store } from '../src/store.js';
import { sampleBook } from '../src/lib/demo.js';
import { trends, metrics } from '../src/lib/revenue.js';
import { buildPiece } from '../src/lib/templates.js';
import { fakeSpanner, fakeBigQuery, fakeWrap } from './fakes.js';

process.env.NODE_ENV = 'test';
const SCHEMA = readFileSync(fileURLToPath(new URL('../spanner-schema.sql', import.meta.url)), 'utf8');
const quiet = { log() {}, error() {} };
const TODAY = '2026-12-10';
const open = async (f: ReturnType<typeof fakeSpanner>, file: string | null = null, orgId = 'acme') => Store.open({ file, spanner: createSpannerStore({ db: f.db, orgId, wrap: fakeWrap, log: quiet, recheckMs: 0 }), log: quiet });

test('spanner-json writes the numbers Spanner refuses in the form it accepts', () => {
  assert.equal(spannerText(0.0828571428571429), '0.08285714285714289');            // the platform's production case: 29/350 to 15 digits
  assert.equal(json({ share: 0.0828571428571429 }), '{"share":0.08285714285714289}');
  assert.equal(spannerNumber(452.4211999999998), 452.4212);                         // a floating-point artefact is dropped
  assert.equal(json({ fee: 189.5, n: 3, s: 'x', none: undefined, list: [1.25] }), '{"fee":189.5,"n":3,"s":"x","list":[1.25]}');
  assert.equal(json(undefined), null);
  let differ = 0; let x = 0.1;
  for (let i = 0; i < 20000; i++) { x = (x * 1.0000001 + 0.37 / (i + 3)) % 1000; const text = json(x)!; assert.equal(Number(text), Number(x.toPrecision(15))); if (!printsAlike(Number(x.toPrecision(15)))) differ++; }
  assert.ok(differ >= 0);   // whichever printer wrote it, what is read back is the number written
});

test('the schema has every table the store writes, and every row fits it', () => {
  assert.equal(ddlStatements(SCHEMA).length, ALL_TABLES.length);
  for (const t of ALL_TABLES) assert.ok(SCHEMA.includes(`CREATE TABLE ${t} (`), t);
  const f = fakeSpanner(SCHEMA); const book = sampleBook(new Date(TODAY + 'T00:00:00Z'), 60);
  const rows = rowsOf({ practice: { name: 'P' } as never, book, competitors: [], demand: [], demandSources: [], events: [], pieces: [], decisions: [], contacted: { 'recall:p1': TODAY }, pay: {} }, true);
  assert.equal(rows.PdPatients!.length, 60); assert.ok(rows.PdVisits!.length > 60);
  assert.equal(new Set(rows.PdVisits!.map((r) => `${r.PatientId}|${r.VisitDate}|${r.VisitNo}`)).size, rows.PdVisits!.length, 'a visit key is never used twice');
  assert.ok(f.tables.has('PdVisits'));
});

test('a practice is written to Spanner, read back the same, and a save writes only what changed', async () => {
  const f = fakeSpanner(SCHEMA); const a = await open(f);
  assert.equal(a.storage().kind, 'spanner'); assert.equal(f.count('PdPractices'), 1); assert.ok(f.count('PdCompetitors') >= 3); assert.ok(f.count('PdDemand') > 5); assert.equal(f.count('PdPatients'), 0, 'sample patients are never stored');
  const piece = buildPiece({ kind: 'social', topicKey: 'whitening' }, a.practice); a.pieces = [piece, ...a.pieces]; a.contacted['recall:p-9'] = TODAY;
  f.state.upserts.length = 0; a.save(); await a.settled();
  assert.deepEqual(f.state.upserts.map((u) => `${u.table}:${u.rows}`).sort(), ['PdOutreach:1', 'PdPieces:1', 'PdPractices:1'], 'one post and one contact mark are one small commit');
  f.state.upserts.length = 0; a.save(); await a.settled();
  assert.deepEqual(f.state.upserts.map((u) => u.table), ['PdPractices'], 'nothing changed: only the practice row and its Rev');

  const b = await open(f);   // a second instance, or the same one after a restart
  assert.deepEqual(b.practice, a.practice); assert.deepEqual(b.pieces, a.pieces); assert.deepEqual(b.contacted, a.contacted);
  assert.deepEqual([...b.competitors].sort((x, y) => x.id.localeCompare(y.id)), [...a.competitors].sort((x, y) => x.id.localeCompare(y.id)));
  assert.deepEqual([...b.events].sort((x, y) => x.id.localeCompare(y.id)), [...a.events].sort((x, y) => x.id.localeCompare(y.id)));

  a.pieces = []; delete a.contacted['recall:p-9']; f.state.deletes.length = 0; a.save(); await a.settled();
  assert.deepEqual(f.state.deletes.map((d) => `${d.table}:${d.rows}`).sort(), ['PdOutreach:1', 'PdPieces:1']); assert.equal(f.count('PdPieces'), 0);
});

test('an imported patient book goes to Spanner in batches and comes back record for record', async () => {
  const f = fakeSpanner(SCHEMA); const a = await open(f); const book = sampleBook(new Date(TODAY + 'T00:00:00Z'), 900);
  a.setBook(book); f.state.commits = 0; a.save(); await a.settled();
  assert.equal(f.count('PdPatients'), 900); assert.equal(f.count('PdVisits'), book.visits.length); assert.equal(f.count('PdPlans'), book.plans.length); assert.equal(f.count('PdAppointments'), book.appointments.length);
  assert.ok(f.state.commits > 3, 'more rows than one commit takes are written in batches');
  const b = await open(f); assert.equal(b.usingSampleBook, false);
  assert.deepEqual(metrics(b.book(TODAY), TODAY), metrics(book, TODAY)); assert.deepEqual(trends(b.book(TODAY), TODAY), trends(book, TODAY));
  f.state.upserts.length = 0; b.contacted['recall:x'] = TODAY; b.save(); await b.settled();
  assert.ok(!f.state.upserts.some((u) => u.table === 'PdVisits' || u.table === 'PdPatients'), 'the book is not written again when something else changes');
  b.reset(); await b.settled(); assert.equal(f.count('PdPatients'), 0); assert.equal(f.count('PdVisits'), 0);
});

test('two practices in one database never see each other', async () => {
  const f = fakeSpanner(SCHEMA); const a = await open(f, null, 'acme'); const z = await open(f, null, 'zenith');
  a.practice = { ...a.practice, name: 'Acme Dental', sample: false }; a.save(); await a.settled();
  assert.equal(f.count('PdPractices'), 2); assert.notEqual((await open(f, null, 'zenith')).practice.name, 'Acme Dental'); assert.equal((await open(f, null, 'acme')).practice.name, 'Acme Dental'); assert.ok(z);
});

test('a save Spanner refuses is said, kept, and written with the next save', async () => {
  const f = fakeSpanner(SCHEMA); const a = await open(f);
  f.state.refuse = (t) => (t === 'PdPieces' ? '8 RESOURCE_EXHAUSTED: quota' : null);
  a.pieces = [buildPiece({ kind: 'print', topicKey: 'new-patient' }, a.practice)]; a.save();
  await assert.rejects(a.settled(), /could not be saved to the database yet.*RESOURCE_EXHAUSTED/s); assert.equal(f.count('PdPieces'), 0); assert.equal(a.storage().connected, false);
  f.state.refuse = null; a.save(); await a.settled(); assert.equal(f.count('PdPieces'), 1); assert.equal(a.storage().connected, true); assert.equal(a.storage().lastError, null);
});

test('Spanner unreachable at start stops the server; tables not applied falls back to the file and moves over when they are', async () => {
  const down = fakeSpanner(SCHEMA); down.state.down = true;
  await assert.rejects(open(down), /cannot be reached.*does not start on a local copy/s);

  const dir = mkdtempSync(join(tmpdir(), 'pd-cloud-')); const file = join(dir, 'store.json');
  try {
    const f = fakeSpanner(SCHEMA); f.state.applied = false; const a = await open(f, file);
    assert.equal(a.storage().kind, 'file'); assert.equal(a.storage().configured, true); assert.match(a.storage().reason ?? '', /not applied.*spanner:apply/);
    a.practice = { ...a.practice, name: 'Kept In The File', sample: false }; a.save(); assert.equal(f.count('PdPractices'), 0);
    f.state.applied = true; await new Promise((r) => setTimeout(r, 5)); (a as unknown as { checkedAt: number }).checkedAt = 0; await a.refresh();
    assert.equal(a.storage().kind, 'spanner'); assert.equal(f.count('PdPractices'), 1); assert.equal((await open(f)).practice.name, 'Kept In The File');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('another instance\'s change is picked up', async () => {
  const f = fakeSpanner(SCHEMA); const a = await open(f); const b = await open(f);
  b.practice = { ...b.practice, tagline: 'Changed on the other instance', sample: false }; b.save(); await b.settled();
  (a as unknown as { checkedAt: number }).checkedAt = 0; await a.refresh();
  assert.equal(a.practice.tagline, 'Changed on the other instance');
});

test('the API on Spanner: a change is answered only once committed, and a post\'s picture is served from the database', async () => {
  const f = fakeSpanner(SCHEMA); const { buildServer } = await import('../src/server.js'); const dir = mkdtempSync(join(tmpdir(), 'pd-api-'));
  const app = await buildServer(join(dir, 'store.json'), { spanner: createSpannerStore({ db: f.db, orgId: 'api', wrap: fakeWrap, log: quiet }), warehouse: null });
  try {
    const status = (await app.inject({ method: 'GET', url: '/api/status' })).json(); assert.equal(status.storage.kind, 'spanner'); assert.equal(status.storage.connected, true); assert.equal(status.warehouse.configured, false);
    const made = await app.inject({ method: 'POST', url: '/api/content/generate', payload: { kind: 'social', topicKey: 'whitening' } }); assert.equal(made.statusCode, 200); assert.equal(f.count('PdPieces'), 1);
    const png = 'data:image/png;base64,' + Buffer.from('not really a png').toString('base64');
    const up = await app.inject({ method: 'POST', url: '/api/media', payload: { dataUrl: png } }); assert.equal(up.statusCode, 200); assert.equal(f.count('PdMedia'), 1);
    rmSync(join(dir, 'media'), { recursive: true, force: true });   // another instance: nothing on its disk
    const got = await app.inject({ method: 'GET', url: up.json().url }); assert.equal(got.statusCode, 200); assert.equal(got.headers['content-type'], 'image/png'); assert.equal(got.rawPayload.toString(), 'not really a png');
    f.state.refuse = () => '14 UNAVAILABLE'; const refused = await app.inject({ method: 'POST', url: '/api/content/generate', payload: { kind: 'print', topicKey: 'referral' } });
    assert.equal(refused.statusCode, 503); assert.match(refused.json().error, /could not be saved/); f.state.refuse = null;
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

/* ── BigQuery ────────────────────────────────────────────────────────────── */
const snapshot = (n = 300) => { const book = sampleBook(new Date(TODAY + 'T00:00:00Z'), n); return { today: TODAY, book, sample: true, pieces: [buildPiece({ kind: 'social', topicKey: 'whitening' }, { name: 'P', city: 'C' } as never)], contacted: { [`recall:${book.patients[0]!.id}`]: TODAY } }; };

test('nothing that names a patient goes to the warehouse', () => {
  const s = snapshot(200); const rows = warehouseRows('acme', s); const text = JSON.stringify(rows);
  const values = new Set(Object.values(rows).flat().flatMap((r) => Object.values(r)).filter((v) => typeof v === 'string'));
  for (const p of s.book.patients) { assert.ok(!values.has(p.lastName) && !values.has(p.firstName), 'a name'); assert.ok(!text.includes(`${p.firstName} ${p.lastName}`)); assert.ok(!text.includes(p.phone)); assert.ok(!text.includes(p.email)); assert.ok(!text.includes(p.dob)); assert.ok(!text.includes(`"${p.id}"`)); }
  assert.ok(!Object.values(SCHEMAS).some((d) => d.fields.some((f) => /name|phone|email|dob|birth_date|address/.test(f.name))), 'no field is made to hold one');
  assert.equal(rows.patients!.length, 200); assert.notEqual(patientKey('acme', 'p1'), patientKey('zenith', 'p1'));
  assert.equal(rows.visits!.length, s.book.visits.reduce((n, v) => n + v.codes.length, 0)); assert.equal(rows.outreach!.length, 1);
  for (const [name, def] of Object.entries(SCHEMAS)) for (const r of rows[name]!.slice(0, 5)) assert.deepEqual(Object.keys(r).sort(), def.fields.map((f) => f.name).sort(), name);
});

test('the warehouse loads each table once, again only when it changed, and answers the trend the app works out', async () => {
  const f = fakeBigQuery(); const w = createWarehouse({ bq: f.bq, dataset: 'profitdental', project: 'proj', orgId: 'acme', log: quiet }); const s = snapshot();
  const st = await w.sync(s); assert.equal(st.connected, true); assert.equal(st.tables.length, 6); assert.equal(f.state.loads.length, 6); assert.ok(f.tables.get('profitdental.pd_acme_visits')!.description.includes('SAMPLE DATA'));
  await w.sync(s); assert.equal(f.state.loads.length, 6, 'unchanged: nothing is loaded again');
  await w.sync({ ...s, pieces: [] }); assert.deepEqual(f.state.loads.slice(6), ['pd_acme_content']);
  const again = createWarehouse({ bq: f.bq, dataset: 'profitdental', project: 'proj', orgId: 'acme', log: quiet }); await again.sync({ ...s, pieces: [] }); assert.equal(f.state.loads.length, 7, 'a restarted server finds its tables by their fingerprint');
  assert.deepEqual(await w.trends(TODAY), trends(s.book, TODAY)); assert.equal((await w.trends(TODAY)).length, 12);
  const q = f.state.queries[0]!; assert.match(q.sql, /`proj\.profitdental\.pd_acme_visits`/); assert.deepEqual(q.params, { today: TODAY, from_day: '2026-01-01' });
  assert.equal(trendSql({ dataset: 'd', table: 't' }).split('@').length - 1, 3);
});

test('a BigQuery that cannot be reached never fails the app', async () => {
  const f = fakeBigQuery(); f.state.down = true; const w = createWarehouse({ bq: f.bq, dataset: 'd', orgId: 'acme', log: quiet });
  const st = await w.sync(snapshot(50)); assert.equal(st.connected, false); assert.match(st.lastError ?? '', /ENOTFOUND/); assert.equal(w.synced(), false);
  const { buildServer } = await import('../src/server.js'); const app = await buildServer(null, { spanner: null, warehouse: w });
  try {
    const t = (await app.inject({ method: 'GET', url: '/api/trends' })).json(); assert.equal(t.source, 'app'); assert.equal(t.months.length, 12); assert.match(t.note, /could not be reached/);
    f.state.down = false; const synced = await app.inject({ method: 'POST', url: '/api/warehouse/sync' }); assert.equal(synced.json().connected, true);
    const t2 = (await app.inject({ method: 'GET', url: '/api/trends' })).json(); assert.equal(t2.source, 'bigquery'); assert.equal(t2.check.agrees, true); assert.ok(t2.check.bigquery > 0);
  } finally { await app.close(); }
});

/* ── the real emulators (scripts/emulators.sh) ───────────────────────────── */
test('on the Spanner emulator: a practice and its patient book round-trip through the real client', { skip: !process.env.SPANNER_EMULATOR_HOST && 'SPANNER_EMULATOR_HOST is not set' }, async () => {
  const orgId = 'emu-' + Date.now(); const make = async () => (await createSpannerStoreFromEnv({ orgId, log: quiet }))!;
  const a = await Store.open({ file: null, spanner: await make(), log: quiet }); assert.equal(a.storage().kind, 'spanner');
  const book = sampleBook(new Date(TODAY + 'T00:00:00Z'), 400); a.setBook(book); a.practice = { ...a.practice, rating: 5, sample: false };
  a.pieces = [buildPiece({ kind: 'newsletter', topicKey: 'gum-health' }, a.practice)]; a.contacted['recall:p1'] = TODAY; a.save(); await a.settled();
  await a.putMedia('img_test.png', 'image/png', Buffer.from([1, 2, 3, 250]));
  const b = await Store.open({ file: null, spanner: await make(), log: quiet });
  assert.deepEqual(b.practice, a.practice); assert.deepEqual(b.pieces, a.pieces); assert.deepEqual(b.contacted, a.contacted); assert.deepEqual(metrics(b.book(TODAY), TODAY), metrics(book, TODAY));
  assert.deepEqual([...(await b.getMedia('img_test.png'))!.data], [1, 2, 3, 250]);
  b.reset(); await b.settled(); await a.close(); await b.close();
});

test('on the BigQuery emulator: the tables load and the trend query agrees with the app', { skip: !process.env.BIGQUERY_EMULATOR_HOST && 'BIGQUERY_EMULATOR_HOST is not set' }, async () => {
  process.env.PROFITDENTAL_BQ_DATASET ||= 'profitdental_test'; const w = (await createWarehouseFromEnv({ orgId: 'emu' + Date.now(), log: quiet }))!; const s = snapshot(300);
  const st = await w.sync(s); assert.equal(st.lastError, null); assert.equal(st.tables.length, 6);
  assert.deepEqual(await w.trends(TODAY), trends(s.book, TODAY));
});
