// The practice's own software: Open Dental through its API, Dentrix and Dentrix Ascend through their
// report exports, and the office bridge. Open Dental here is a stand-in that answers with the field
// names Open Dental documents; no real practice system is contacted.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { fromExports, openDentalPull, openDentalFromEnv, createOpenDentalSync, PmsError, PMS_SYSTEMS, OPENDENTAL_REMOTE, OPENDENTAL_LOCAL, type OpenDentalConfig } from '../src/lib/pms.js';
import { runBridgeOnce, pickExports } from '../src/bridge.js';

process.env.NODE_ENV = 'test';
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_KEY', 'OPENAI_KEY', 'OPENAI_API_KEY', 'GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROK_KEY', 'XAI_API_KEY', 'META_KEY', 'KIMI_KEY', 'MOONSHOT_API_KEY', 'GLM_KEY', 'ZAI_API_KEY', 'CENTAURI_URL', 'PROFITDENTAL_AI', 'PROFITDENTAL_AUTH', 'PROFITDENTAL_MCP_TOKEN', 'PROFITDENTAL_BRIDGE_TOKEN', 'OPENDENTAL_DEVELOPER_KEY', 'OPENDENTAL_CUSTOMER_KEY', 'OPENDENTAL_API_URL']) delete process.env[k];
const { buildServer } = await import('../src/server.js');
const { createAuth } = await import('../src/lib/auth.js');

const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const us = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(0, 4)}`;
const dirs: string[] = []; const apps: FastifyInstance[] = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'profitdental-pms-')); dirs.push(d); return d; };
after(async () => { for (const a of apps) await a.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const server = async (opts: Parameters<typeof buildServer>[1] = {}) => { const app = await buildServer(join(temp(), 'store.json'), opts); apps.push(app); return app; };
const call = async (app: FastifyInstance, method: 'GET' | 'POST', url: string, payload?: unknown, headers: Record<string, string> = {}) => { const r = await app.inject({ method, url: '/api' + url, headers, ...(payload !== undefined ? { payload: payload as object } : {}) }); return { status: r.statusCode, body: r.json() }; };

/* ── report exports ──────────────────────────────────────────────────────── */
const DENTRIX = {
  patients: ['Patient List', `Printed ${us(TODAY)}`, '', 'Chart #,Patient Name,Birth Date,Home Phone,E-Mail,Primary Insurance Carrier,Status',
    '1001,"Lopez, Maria T",3/9/1984,(512) 555-0101,maria@example.com,Delta Dental,Active', '1002,"Nguyen, Bao",11/22/1975,512-555-0102,,None,Active', '1003,"Okafor, Chidi",01/05/2015,,,Cigna,Active', '1004,"Old, Pat",2/2/1950,,,Aetna,Inactive', ',"No Number",1/1/1990,,,,Active', '1006,"Nobirth, Sam",,,,,Active'].join('\r\n'),
  visits: ['Patient Name\tProcedure Date\tADA Code\tDescription\tAmount', `Lopez, Maria T\t${us(day(-200))}\tD1110\tAdult prophy\t$125.00`, `Lopez, Maria T\t${us(day(-200))}\t0120\tPeriodic exam\t65`, `Nguyen, Bao\t${us(day(-30))}\tD2740\tCrown\t"1,350.00"`, `Stranger, Some\t${us(day(-30))}\tD1110\tAdult prophy\t125`].join('\n'),
  plans: ['Chart #,Code,Fee,Date Planned,Status', `1002,D2740,1350,${us(day(-60))},Proposed`, `1001,D2391,240,${us(day(-20))},Accepted - appointed`, `1003,D1351,60,${us(day(-10))},Rejected`, `9999,D2740,1350,${us(day(-10))},Proposed`].join('\n'),
  appointments: ['Chart #;Appointment Date;Reason', `1001;${us(day(12))} 9:00 AM;Prophy and exam`, `1002;${us(day(20))} 2:30 PM;Crown prep`, `1003;not a date;Sealants`].join('\n'),
};

test('report exports are read whatever the columns are called: title lines, "Last, First", US dates, tabs and semicolons', () => {
  const r = fromExports(DENTRIX);
  assert.deepEqual(r.counts, { patients: 4, visits: 2, plans: 3, appointments: 2 });
  assert.ok(r.book.patients.some((p) => p.firstName === 'No' && p.lastName === 'Number' && p.id.length > 2), 'a patient with no number is still kept, under a key made from the name');
  const maria = r.book.patients.find((p) => p.id === '1001')!; assert.equal(maria.firstName, 'Maria'); assert.equal(maria.lastName, 'Lopez'); assert.equal(maria.dob, '1984-03-09'); assert.equal(maria.insurance, 'Delta Dental'); assert.equal(maria.email, 'maria@example.com');
  assert.equal(r.book.patients.find((p) => p.id === '1002')!.insurance, null, '"None" is not an insurer');
  assert.ok(!r.book.patients.some((p) => p.id === '1004'), 'an inactive patient is left out'); assert.match(r.notes.join(' '), /1 inactive or archived/);
  assert.equal(r.skipped.patients, 1, 'a patient with no date of birth is counted as skipped, not dropped silently');
  /* visits name the patient, not the number; a four-digit code gets its D; money with a comma is read */
  const v = r.book.visits.find((x) => x.patientId === '1001')!; assert.equal(v.date, day(-200)); assert.deepEqual(v.codes, [{ code: 'D1110', fee: 125 }, { code: 'D0120', fee: 65 }]);
  assert.equal(r.book.visits.find((x) => x.patientId === '1002')!.codes[0]!.fee, 1350); assert.equal(r.matchedByName, 3); assert.equal(r.skipped.visits, 1);
  assert.deepEqual(r.book.plans.map((p) => p.status).sort(), ['declined', 'proposed', 'scheduled']); assert.equal(r.skipped.plans, 1);
  assert.deepEqual(r.book.appointments.map((a) => a.date), [day(12), day(20)]); assert.equal(r.skipped.appointments, 1); assert.equal(r.book.appointments[0]!.type, 'Prophy and exam');
  /* and it says which columns it took for what */
  assert.equal(r.columns.patients!.found.patient_id, 'chart'); assert.equal(r.columns.patients!.found.date_of_birth, 'birth_date'); assert.equal(r.columns.patients!.titleLines, 3); assert.equal(r.columns.visits!.found.code, 'ada_code');
  assert.deepEqual(r.columns.patients!.missing, []);
});

test('an export it cannot read says what is missing instead of guessing', () => {
  const r = fromExports({ patients: 'Account Holder,City\nSmith,Austin\n', visits: 'Chart #,When\n1,3/3/2026\n' });
  assert.equal(r.book.patients.length, 0); assert.ok(r.columns.patients!.missing.length >= 2); assert.match(r.notes.join(' '), /patients file has no column for/); assert.match(r.notes.join(' '), /visits file has no column for/);
  /* the app's own column names still work, so one reader serves every system */
  const plain = fromExports({ patients: 'patient_id,first_name,last_name,date_of_birth\n7,Ana,Ruiz,1990-04-01\n' }); assert.equal(plain.book.patients[0]!.lastName, 'Ruiz'); assert.match(plain.notes.join(' ') || 'none', /none|^$/);
  assert.deepEqual(PMS_SYSTEMS.map((s) => s.key), ['opendental', 'dentrix', 'ascend']); assert.ok(!PMS_SYSTEMS.find((s) => s.key === 'ascend')!.ways.includes('api'), 'Dentrix Ascend is not claimed as a live connection');
});

/* ── Open Dental ─────────────────────────────────────────────────────────── */
const CFG: OpenDentalConfig = { baseUrl: OPENDENTAL_REMOTE, developerKey: 'dev-key', customerKey: 'cust-key', local: false, paceMs: 1100, historyMonths: 24 };
function openDental({ patients = 230, refuse = {} as Record<string, number>, key = 'ODFHIR dev-key/cust-key' } = {}) {
  const seen: { path: string; query: Record<string, string>; auth: string }[] = [];
  const pats = Array.from({ length: patients }, (_, i) => ({ PatNum: i + 1, FName: 'First' + (i + 1), LName: 'Last' + (i + 1), Birthdate: i === 5 ? '0001-01-01' : '1980-06-15', PatStatus: i % 10 === 9 ? 'Inactive' : 'Patient', WirelessPhone: i === 0 ? '5125550100' : '', HmPhone: '5125550199', Email: i === 0 ? 'one@example.com' : '' }));
  const tables: Record<string, Record<string, unknown>[]> = {
    '/patients': pats, '/patplans': [{ PatPlanNum: 1, PatNum: 1 }, { PatPlanNum: 2, PatNum: 2 }],
    '/procedurelogs': [
      { ProcNum: 1, PatNum: 1, ProcDate: day(-40), ProcFee: '125.00', ProcStatus: 'C', procCode: 'D1110', AptNum: 0 }, { ProcNum: 2, PatNum: 1, ProcDate: day(-40), ProcFee: '65.00', ProcStatus: 'C', procCode: 'D0120', AptNum: 0 },
      { ProcNum: 3, PatNum: 2, ProcDate: day(-900), ProcFee: '1350.00', ProcStatus: 'C', procCode: 'D2740', AptNum: 0 }, { ProcNum: 4, PatNum: 10, ProcDate: day(-40), ProcFee: '125.00', ProcStatus: 'C', procCode: 'D1110', AptNum: 0 },
      { ProcNum: 5, PatNum: 2, ProcDate: '0001-01-01', DateTP: day(-15), ProcFee: '1350.00', ProcStatus: 'TP', procCode: 'D2740', AptNum: 77 }, { ProcNum: 6, PatNum: 3, ProcDate: day(-5), ProcFee: '240.00', ProcStatus: 'TP', procCode: 'D2391', AptNum: 0 },
    ],
    '/appointments': [{ AptNum: 77, PatNum: 2, AptStatus: 'Scheduled', AptDateTime: `${day(9)} 14:00:00`, IsHygiene: 'false', ProcDescript: 'PFM Crown' }, { AptNum: 78, PatNum: 1, AptStatus: 'Scheduled', AptDateTime: `${day(30)} 09:00:00`, IsHygiene: 'true', ProcDescript: 'Pro, Ex' }, { AptNum: 79, PatNum: 3, AptStatus: 'Broken', AptDateTime: `${day(3)} 09:00:00`, IsHygiene: 'false', ProcDescript: '' }],
  };
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url)); const path = u.pathname.replace('/api/v1', ''); const query = Object.fromEntries(u.searchParams); const auth = (init?.headers as Record<string, string>).Authorization ?? ''; seen.push({ path, query, auth });
    if (auth !== key) return new Response('Unauthorized', { status: 401 }); if (refuse[path] && !(path === '/procedurelogs' && !query.DateTStamp)) return new Response('Bad Request: not allowed', { status: refuse[path] });
    let rows = tables[path]; if (!rows) return new Response('Not found', { status: 404 });
    if (query.ProcStatus) rows = rows.filter((r) => r.ProcStatus === query.ProcStatus);
    const off = Number(query.Offset ?? 0), lim = Number(query.Limit ?? 100); return new Response(JSON.stringify(rows.slice(off, off + lim)));
  }) as typeof fetch;
  return { fetchFn, seen };
}

test('Open Dental is read with its key header, page by page and no faster than it allows, into one patient book', async () => {
  const od = openDental(); const waits: number[] = []; const lines: string[] = [];
  const r = await openDentalPull(CFG, TODAY, { fetchFn: od.fetchFn, sleep: async (ms) => { waits.push(ms); }, onProgress: (l) => lines.push(l) });
  assert.ok(od.seen.every((s) => s.auth === 'ODFHIR dev-key/cust-key'));
  /* 230 patients at 100 a page: three requests, the last one short */
  assert.deepEqual(od.seen.filter((s) => s.path === '/patients').map((s) => [s.query.Offset, s.query.Limit]), [['0', '100'], ['100', '100'], ['200', '100']]);
  assert.equal(waits.length, r.requests - 1); assert.ok(waits.every((ms) => ms === 1100));
  assert.equal(r.counts.patients, 230 - 23 - 1, 'inactive patients are left out and one has no birth date'); assert.equal(r.skipped.patients, 1); assert.match(r.notes.join(' '), /23 patients who are not active/);
  const one = r.book.patients[0]!; assert.equal(one.id, '1'); assert.equal(one.phone, '5125550100'); assert.equal(one.insurance, 'Insured'); assert.equal(r.book.patients[2]!.insurance, null); assert.equal(r.book.patients[1]!.phone, '5125550199');
  /* completed work in the window, grouped into visits; work on a patient who is not active is counted as skipped */
  assert.deepEqual(r.book.visits, [{ patientId: '1', date: day(-40), codes: [{ code: 'D1110', fee: 125 }, { code: 'D0120', fee: 65 }] }]); assert.equal(r.skipped.visits, 1);
  const done = od.seen.find((s) => s.path === '/procedurelogs' && s.query.ProcStatus === 'C')!; assert.match(done.query.DateTStamp!, /^\d{4}-\d{2}-\d{2} 00:00:00$/);
  /* the schedule ahead, and planned treatment marked scheduled when it sits on a booked appointment */
  assert.deepEqual(r.book.appointments, [{ patientId: '2', date: day(9), type: 'Treatment' }, { patientId: '1', date: day(30), type: 'Hygiene' }]);
  const ap = od.seen.find((s) => s.path === '/appointments')!; assert.equal(ap.query.dateStart, TODAY);
  assert.deepEqual(r.book.plans.map((p) => [p.id, p.patientId, p.code, p.fee, p.proposedOn, p.status]), [['od5', '2', 'D2740', 1350, day(-15), 'scheduled'], ['od6', '3', 'D2391', 240, day(-5), 'proposed']]);
  assert.match(r.notes.join(' '), /benefits remaining/); assert.ok(lines.some((l) => /^Patients: 230 read$/.test(l)));
});

test('Open Dental refusing the keys stops the read with a plain reason; refusing a filter or the insurance list does not', async () => {
  await assert.rejects(openDentalPull(CFG, TODAY, { fetchFn: openDental({ key: 'ODFHIR other/keys' }).fetchFn, sleep: async () => {} }), (e: unknown) => e instanceof PmsError && e.status === 401 && /did not accept the keys/.test(e.message));
  const od = openDental({ refuse: { '/patplans': 400, '/procedurelogs': 400 } }); const r = await openDentalPull(CFG, TODAY, { fetchFn: od.fetchFn, sleep: async () => {} });
  assert.ok(r.book.patients.every((p) => p.insurance === null)); assert.match(r.notes.join(' '), /Insurance could not be read/); assert.equal(r.book.visits.length, 1, 'the completed work is asked for again without the date filter');
  await assert.rejects(openDentalPull({ ...CFG, baseUrl: 'http://127.0.0.1:1/api/v1' }, TODAY, { fetchFn: (async () => { throw new Error('connect ECONNREFUSED'); }) as typeof fetch }), /could not be reached/);
  /* settings: nothing without both keys; the Local API is not slowed down and pages by the thousand */
  assert.equal(openDentalFromEnv({ OPENDENTAL_DEVELOPER_KEY: 'a' }), null);
  const remote = openDentalFromEnv({ OPENDENTAL_DEVELOPER_KEY: 'a', OPENDENTAL_CUSTOMER_KEY: 'b' })!; assert.equal(remote.baseUrl, OPENDENTAL_REMOTE); assert.equal(remote.local, false); assert.equal(remote.paceMs, 1100); assert.equal(remote.historyMonths, 24);
  const local = openDentalFromEnv({ OPENDENTAL_DEVELOPER_KEY: 'a', OPENDENTAL_CUSTOMER_KEY: 'b', OPENDENTAL_API_URL: OPENDENTAL_LOCAL + '/' })!; assert.equal(local.local, true); assert.equal(local.paceMs, 0); assert.equal(local.baseUrl, OPENDENTAL_LOCAL);
  const lod = openDental({ key: 'ODFHIR a/b' }); await openDentalPull(local, TODAY, { fetchFn: lod.fetchFn }); assert.equal(lod.seen.filter((s) => s.path === '/patients').length, 1); assert.equal(lod.seen[0]!.query.Limit, '1000');
  assert.equal(openDentalFromEnv({ OPENDENTAL_DEVELOPER_KEY: 'a', OPENDENTAL_CUSTOMER_KEY: 'b', OPENDENTAL_PACE_MS: '5100' })!.paceMs, 5100);
});

/* ── through the server ──────────────────────────────────────────────────── */
test('choosing export files in the app replaces the sample patients, records where the book came from, and keeps who was already contacted', async () => {
  const app = await server(); const before = await call(app, 'GET', '/pms'); assert.equal(before.body.connection, null); assert.equal(before.body.sampleBook, true); assert.equal(before.body.openDental.configured, false); assert.equal(before.body.bridge.configured, false); assert.match(before.body.tried, /real Open Dental, Dentrix or Dentrix Ascend/);
  assert.equal((await call(app, 'POST', '/pms/opendental/sync', {})).status, 409);
  const bad = await call(app, 'POST', '/pms/exports', { system: 'dentrix', files: { patients: 'Account Holder,City\nSmith,Austin\n' } }); assert.equal(bad.status, 400); assert.ok(bad.body.columns.patients.missing.length > 0); assert.equal((await call(app, 'GET', '/pms')).body.sampleBook, true, 'a file that could not be read changes nothing');
  const r = await call(app, 'POST', '/pms/exports', { system: 'dentrix', files: DENTRIX }); assert.equal(r.status, 200); assert.deepEqual(r.body.counts, { patients: 4, visits: 2, plans: 3, appointments: 2 }); assert.equal(r.body.connection.system, 'dentrix'); assert.equal(r.body.connection.via, 'exports'); assert.equal(r.body.sampleBook, false);
  assert.equal((await call(app, 'GET', '/status')).body.sampleBook, false); assert.equal((await call(app, 'GET', '/floor')).body.sampleBook, false);
  type Opp = { key: string; targets: { patientId: string; contacted: boolean }[] }; const opp = ((await call(app, 'GET', '/revenue')).body.opportunities as Opp[]).find((o) => o.targets.length > 0)!; const who = opp.targets[0]!.patientId;
  await call(app, 'POST', '/revenue/contacted', { key: opp.key, patientId: who, contacted: true }); await call(app, 'POST', '/revenue/contacted', { key: opp.key, patientId: 'gone-patient', contacted: true });
  await call(app, 'POST', '/pms/exports', { system: 'ascend', files: DENTRIX });
  assert.equal(((await call(app, 'GET', '/revenue')).body.opportunities as Opp[]).find((o) => o.key === opp.key)!.targets.find((t) => t.patientId === who)!.contacted, true, 'a fresh copy of the book does not forget who was called'); const rev = await app.inject({ method: 'GET', url: '/api/pms' }); assert.equal(rev.json().connection.system, 'ascend');
  const again = await buildServer(join(dirs[dirs.length - 1]!, 'store.json')); apps.push(again); assert.equal((await call(again, 'GET', '/pms')).body.connection.counts.patients, 4, 'kept across a restart');
});

test('the bridge door is closed without its token, opens only for it, works when sign-in is on, and answers with counts alone', async () => {
  const closed = await server(); assert.equal((await call(closed, 'POST', '/pms/push', { system: 'dentrix', files: DENTRIX }, { authorization: 'Bearer anything-at-all-long' })).status, 404);
  const TOKEN = 'bridge-token-0123456789abcdef'; const app = await server({ pms: { bridgeToken: TOKEN }, auth: createAuth({ env: { PROFITDENTAL_AUTH: 'firebase', FIREBASE_PROJECT_ID: 'demo', FIREBASE_WEB_API_KEY: 'k', PROFITDENTAL_ALLOWED_EMAILS: 'dr@practice.example' } }) });
  assert.equal((await call(app, 'GET', '/pms')).status, 401, 'people still sign in'); assert.equal((await call(app, 'POST', '/pms/exports', { system: 'dentrix', files: DENTRIX })).status, 401);
  assert.equal((await call(app, 'POST', '/pms/push', { system: 'dentrix', files: DENTRIX })).status, 401); assert.equal((await call(app, 'POST', '/pms/push', { system: 'dentrix', files: DENTRIX }, { authorization: 'Bearer bridge-token-0123456789abcdeX' })).status, 401);
  const ok = await call(app, 'POST', '/pms/push', { system: 'dentrix', files: DENTRIX }, { authorization: `Bearer ${TOKEN}` }); assert.equal(ok.status, 200); assert.deepEqual(ok.body.counts, { patients: 4, visits: 2, plans: 3, appointments: 2 });
  assert.ok(!JSON.stringify(ok.body).includes('Lopez'), 'the answer names no patient');
  /* a ready-made book, as the bridge sends from Open Dental's Local API: rows for unknown patients are dropped and counted */
  const book = { patients: [{ id: '1', firstName: 'Ana', lastName: 'Ruiz', dob: '1990-04-01', phone: '', email: '', insurance: null, memberPlan: false }], visits: [{ patientId: '1', date: day(-10), codes: [{ code: 'D1110', fee: 125 }] }, { patientId: '404', date: day(-10), codes: [] }], plans: [], appointments: [{ patientId: '1', date: day(5), type: 'Hygiene' }] };
  const sent = await call(app, 'POST', '/pms/push', { system: 'opendental', book, notes: ['from the office'] }, { authorization: `Bearer ${TOKEN}` }); assert.equal(sent.status, 200); assert.deepEqual(sent.body.counts, { patients: 1, visits: 1, plans: 0, appointments: 1 }); assert.equal(sent.body.skipped.visits, 1);
  assert.equal((await call(app, 'POST', '/pms/push', { system: 'opendental', book: { ...book, patients: [{ id: '1' }] } }, { authorization: `Bearer ${TOKEN}` })).status, 400);
  assert.equal((await call(app, 'POST', '/pms/push', { system: 'opendental' }, { authorization: `Bearer ${TOKEN}` })).status, 400);
});

test('with Open Dental connected, "sync now" reads in the background, one read at a time, and the app then runs on that book', async () => {
  const od = openDental({ patients: 40 }); const slow = (async (u: string | URL | Request, i?: RequestInit) => { await new Promise((r) => setTimeout(r, 15)); return od.fetchFn(u, i); }) as typeof fetch; const app = await server({ pms: { openDental: { ...CFG, paceMs: 0 }, fetchFn: slow } });
  const v = await call(app, 'GET', '/pms'); assert.equal(v.body.openDental.configured, true); assert.equal(v.body.openDental.where, OPENDENTAL_REMOTE); assert.equal(v.body.openDental.local, false);
  const s = await call(app, 'POST', '/pms/opendental/sync', {}); assert.equal(s.status, 200); assert.equal(s.body.openDental.running, true); assert.equal((await call(app, 'POST', '/pms/opendental/sync', {})).status, 409);
  for (let i = 0; i < 100 && (await call(app, 'GET', '/pms')).body.openDental.running; i++) await new Promise((r) => setTimeout(r, 20));
  const done = await call(app, 'GET', '/pms'); assert.equal(done.body.openDental.error, null, String(done.body.openDental.error)); assert.match(done.body.openDental.progress, /^Read 35 patients, 1 visits, 2 plans, 2 appointments$/); assert.equal(done.body.connection.system, 'opendental'); assert.equal(done.body.connection.via, 'api'); assert.equal(done.body.sampleBook, false);
  assert.equal((await call(app, 'GET', '/revenue')).body.sample, false);
  /* a failed read leaves the book as it was and says why */
  const sync = createOpenDentalSync(CFG, () => { throw new Error('should not be applied'); }, { fetchFn: openDental({ key: 'no' }).fetchFn }); assert.equal(sync.start(), true); await sync.done(); assert.match(sync.status().error!, /did not accept the keys/);
  assert.equal(createOpenDentalSync(null, () => {}).start(), false);
});

test('the office bridge sends the newest exports in a folder, picks which file is which by name, and will not send patient records over plain http', async () => {
  const folder = temp(); const put = (name: string, text: string, ageMin = 0) => { const f = join(folder, name); writeFileSync(f, text); const t = new Date(Date.now() - ageMin * 60_000); utimesSync(f, t, t); };
  put('Patient List.csv', DENTRIX.patients); put('Patient List (old).csv', 'junk', 60); put('Completed Procedures.txt', DENTRIX.visits); put('Unscheduled Treatment Plans by Patient.csv', DENTRIX.plans); put('Daily Appointment List.csv', DENTRIX.appointments); put('notes.docx', 'x');
  const picked = pickExports(folder); assert.deepEqual(picked.names, { appointments: 'Daily Appointment List.csv', plans: 'Unscheduled Treatment Plans by Patient.csv', visits: 'Completed Procedures.txt', patients: 'Patient List.csv' });
  const TOKEN = 'bridge-token-0123456789abcdef'; const app = await server({ pms: { bridgeToken: TOKEN } }); const out: string[] = []; const log = { log: (...a: unknown[]) => out.push(a.join(' ')), error: (...a: unknown[]) => out.push(a.join(' ')) };
  const toApp = (async (url: string | URL | Request, init?: RequestInit) => { const u = new URL(String(url)); const r = await app.inject({ method: 'POST', url: u.pathname, headers: init!.headers as Record<string, string>, payload: String(init!.body) }); return new Response(r.body, { status: r.statusCode }); }) as typeof fetch;
  const env = { PROFITDENTAL_URL: 'https://practice.example/', PROFITDENTAL_BRIDGE_TOKEN: TOKEN, BRIDGE_SOURCE: 'folder', BRIDGE_FOLDER: folder, BRIDGE_SYSTEM: 'dentrix' };
  const r = await runBridgeOnce(env, { fetchFn: toApp, log }); assert.equal(r.ok, true, r.message); assert.match(r.message, /^Sent 4 patients, 2 visits, 3 plans, 2 appointments\./); assert.ok(!out.join(' ').includes('Lopez'), 'the bridge prints file names and counts, never a patient');
  const c = (await call(app, 'GET', '/pms')).body.connection; assert.equal(c.system, 'dentrix'); assert.equal(c.via, 'bridge');
  assert.match((await runBridgeOnce({ ...env, PROFITDENTAL_URL: 'http://practice.example' }, { fetchFn: toApp, log })).message, /must start with https/);
  assert.match((await runBridgeOnce({ ...env, PROFITDENTAL_BRIDGE_TOKEN: 'wrong-token-0123456789abcdef' }, { fetchFn: toApp, log })).message, /answered 401/);
  assert.match((await runBridgeOnce({ ...env, BRIDGE_FOLDER: temp() }, { fetchFn: toApp, log })).message, /No patient list was found/);
  /* from Open Dental's Local API on the office network */
  const od = openDental({ patients: 12 }); const both = (async (url: string | URL | Request, init?: RequestInit) => (String(url).startsWith(OPENDENTAL_LOCAL) ? od.fetchFn(url, init) : toApp(url, init))) as typeof fetch;
  const o = await runBridgeOnce({ PROFITDENTAL_URL: 'http://localhost:3002', PROFITDENTAL_BRIDGE_TOKEN: TOKEN, BRIDGE_SOURCE: 'opendental', OPENDENTAL_DEVELOPER_KEY: 'dev-key', OPENDENTAL_CUSTOMER_KEY: 'cust-key' }, { fetchFn: both, log });
  assert.equal(o.ok, true, o.message); assert.match(o.message, /^Sent 10 patients, 1 visits, 2 plans, 2 appointments\./); assert.equal(od.seen[0]!.query.Limit, '1000'); assert.equal((await call(app, 'GET', '/pms')).body.connection.system, 'opendental');
});
