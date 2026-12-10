// The Profit Plan: open chair time, profit per chair-hour, who is waiting, and what follows from them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SAMPLE_PRACTICE, SAMPLE_COMPETITORS, SAMPLE_DEMAND, sampleBook } from '../src/lib/demo.js';
import { metrics, opportunities, openPlanItems, RATE_BENEFITS, RATE_TREATMENT } from '../src/lib/revenue.js';
import { analyseDemand } from '../src/lib/market.js';
import { payBenchmarks, hiringReadiness } from '../src/lib/team.js';
import { buildPlan, planBrief, economics, chairs, WORK, EXAM_MINUTES, HORIZON_WEEKS, DEFAULT_SCHEDULE } from '../src/lib/plan.js';
import type { Practice, PatientBook, Patient } from '../src/types.js';

process.env.NODE_ENV = 'test';
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_KEY', 'OPENAI_KEY', 'OPENAI_API_KEY', 'GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROK_KEY', 'XAI_API_KEY', 'META_KEY', 'KIMI_KEY', 'MOONSHOT_API_KEY', 'GLM_KEY', 'ZAI_API_KEY', 'CENTAURI_URL', 'PROFITDENTAL_AI']) delete process.env[k];

const TODAY = '2026-12-10';
const book = sampleBook(new Date(TODAY + 'T00:00:00Z'));
const P = SAMPLE_PRACTICE; const PAY = payBenchmarks(P).rows;
const planFor = (practice: Practice, b: PatientBook = book, today = TODAY) => { const m = metrics(b, today);
  return buildPlan(practice, b, opportunities(b, practice, today, {}), analyseDemand(practice, SAMPLE_COMPETITORS, SAMPLE_DEMAND, m), payBenchmarks(practice).rows, today); };
const day = (n: number) => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const person = (id: string, over: Partial<Patient> = {}): Patient => ({ id, firstName: 'Pat', lastName: id, dob: '1980-01-01', phone: '', email: '', insurance: null, memberPlan: false, ...over });

test('profit per chair-hour is the fee less lab, supplies and team pay, over the time in the chair', () => {
  const e = economics(P, book, TODAY, PAY); const crown = e.find((x) => x.key === 'crown')!; const assistant = PAY.find((p) => p.role === 'assistant')!.hourly!;
  assert.equal(crown.fee, 1350); assert.equal(crown.feeFrom, 'your fees'); assert.equal(crown.minutes, 90);
  assert.equal(crown.direct, 270); assert.equal(crown.team, Math.round(assistant * 1.5)); assert.equal(crown.profit, Math.round(1350 - 270 - assistant * 1.5));
  assert.equal(crown.perHour, Math.round((1350 - 270 - assistant * 1.5) / 1.5)); assert.equal(crown.productionPerHour, 900);
  const clean = e.find((x) => x.key === 'hygiene')!; const hygienist = PAY.find((p) => p.role === 'hygienist')!.hourly!;
  assert.equal(clean.fee, 65 + 125 + 40); assert.equal(clean.team, Math.round(hygienist)); assert.ok(clean.perHour < crown.perHour);
  assert.equal(e.length, WORK.length); assert.ok(e.every((x) => x.perHour > 0 && x.profit < x.fee));
});

test('the practice\'s own chair time and costs replace the starting figures, and a fee it has never charged falls back to a typical one', () => {
  const mine = economics({ ...P, economics: { crown: { minutes: 60, costPct: 0.3 } } }, book, TODAY, PAY).find((x) => x.key === 'crown')!;
  assert.equal(mine.minutes, 60); assert.equal(mine.direct, 405); assert.equal(mine.edited, true); assert.equal(mine.productionPerHour, 1350);
  const empty: PatientBook = { patients: [], visits: [], plans: [], appointments: [] };
  const none = economics(P, empty, TODAY, PAY).find((x) => x.key === 'crown')!;
  assert.equal(none.feeFrom, 'a typical fee'); assert.equal(none.fee, 1350); assert.equal(none.done12, 0);
});

test('open chair time is the staffed hours less what the appointment book holds in the next four weeks', () => {
  const practice: Practice = { ...P, dentists: 1, hygienists: 1, operatories: 3, schedule: { doctorDays: 4, hygieneDays: 2, hoursPerDay: 8 } };
  const b: PatientBook = { patients: [person('a'), person('b'), person('c'), person('d')], visits: [],
    plans: [{ id: 't1', patientId: 'c', code: 'D2740', fee: 1350, proposedOn: day(-30), status: 'scheduled' }],
    appointments: [{ patientId: 'a', date: day(3), type: 'hygiene' }, { patientId: 'b', date: day(10), type: 'Recall / prophy' }, { patientId: 'c', date: day(5), type: 'treatment' },
      { patientId: 'd', date: day(6), type: 'consult' }, { patientId: 'a', date: day(HORIZON_WEEKS * 7), type: 'hygiene' }, { patientId: 'b', date: day(-1), type: 'hygiene' }] };
  const { chairs: cs, route } = chairs(practice, b, TODAY, economics(practice, b, TODAY, PAY));
  const hyg = cs.find((c) => c.provider === 'hygiene')!, doc = cs.find((c) => c.provider === 'doctor')!;
  assert.equal(hyg.capacity, 1 * 2 * 8 * 4); assert.equal(hyg.booked, 2); assert.equal(hyg.open, 62); assert.equal(hyg.appointments, 2);   // the one four weeks out and yesterday's are not counted
  assert.equal(doc.capacity, 128); assert.equal(doc.booked, Math.round((1.5 + 1 + (2 * EXAM_MINUTES) / 60) * 10) / 10);            // a crown, an hour for the consult, two exams
  assert.equal(cs.some((c) => c.provider === 'assistant'), false); assert.equal(route('assistant'), 'doctor');                     // three rooms: no spare one
  assert.equal(doc.state, 'open');
});

test('with no hygienist, cleanings take the dentist\'s time', () => {
  const practice: Practice = { ...P, hygienists: 0, operatories: 2 };
  const p = planFor(practice);
  assert.deepEqual(p.chairs.map((c) => c.provider), ['doctor']);
  assert.ok(p.chairs[0]!.lines.some((l) => l.item === 'hygiene')); assert.equal(p.staffing.length, 1);
});

test('open time goes to the work that leaves the most per hour, and never more than there is', () => {
  const p = planFor(P);
  for (const c of p.chairs) {
    assert.deepEqual(c.lines.map((l) => l.perHour), [...c.lines.map((l) => l.perHour)].sort((a, b) => b - a), c.label);
    const fitted = c.lines.reduce((s, l) => s + l.fitHours, 0);
    assert.ok(fitted <= c.open + 0.5, `${c.label}: ${fitted} fitted into ${c.open}`);
    assert.ok(Math.abs(c.unmetHours - Math.max(0, c.wantedHours - c.open)) < 0.2); assert.ok(Math.abs(c.leftoverHours - Math.max(0, c.open - c.wantedHours)) < 0.2);
    for (const l of c.lines) { assert.ok(l.fitProfit <= l.profit && l.fitHours <= l.hours + 0.05); assert.equal(l.status === 'fits', l.fitHours >= l.hours - 0.05, l.key); assert.match(l.link, /^patients\//); }
    assert.equal(c.fitProfit, c.lines.reduce((s, l) => s + l.fitProfit, 0));
  }
  assert.equal(p.fitProfit, p.chairs.reduce((s, c) => s + c.fitProfit, 0)); assert.ok(p.fitProfit > 0 && p.fitProduction > p.fitProfit);
});

test('the sample practice: hygiene nearly full with patients waiting, the dentist with time to fill', () => {
  const p = planFor(P); const hyg = p.chairs.find((c) => c.provider === 'hygiene')!, doc = p.chairs.find((c) => c.provider === 'doctor')!;
  assert.equal(hyg.capacity, 2 * 3 * 8 * 4); assert.notEqual(hyg.state, 'open'); assert.ok(hyg.unmetHours > 16, String(hyg.unmetHours));
  assert.ok(hyg.lines.some((l) => l.status !== 'fits')); assert.ok(hyg.waitingProfit > 0); assert.deepEqual(hyg.outside, []);
  assert.equal(doc.state, 'open'); assert.equal(doc.unmetHours, 0); assert.ok(doc.lines.every((l) => l.status === 'fits'));
  // so: hold what the hygiene chairs do, add a hygiene day, and do not add dentist time
  const held = p.signals.filter((s) => s.signal === 'hold').map((s) => s.service);
  assert.ok(held.includes('cleaning') && held.includes('kids')); assert.ok(!held.includes('crowns') && !held.includes('implants'));
  const staff = Object.fromEntries(p.staffing.map((s) => [s.provider, s]));
  assert.equal(staff.hygiene!.verdict, 'add'); assert.equal(staff.doctor!.verdict, 'fill first');
  const hourly = PAY.find((x) => x.role === 'hygienist')!.hourly!; const monthHours = 8 * 52 / 12;
  assert.equal(staff.hygiene!.monthlyCost, Math.round(hourly * monthHours)); assert.ok(staff.hygiene!.monthlyProfit! > 0 && staff.hygiene!.monthlyProfit! < staff.hygiene!.monthlyProduction!);
  assert.match(p.headline, /hygiene chairs are (nearly )?full/); assert.match(p.headline, /dentist's chair has [\d.]+ hours open/);
  assert.ok(p.moves.some((m) => m.tone === 'hire')); assert.ok(p.moves.some((m) => m.tone === 'stop' && /cleanings/i.test(m.title))); assert.ok(p.moves.filter((m) => m.tone === 'do').length >= 2);
  assert.equal(p.noChair[0]!.link, 'patients/membership'); assert.ok(p.assumptions.length >= 5);
});

test('with room to spare nothing is held, nothing is hired, and outside promotion goes only to time the waiting patients do not fill', () => {
  const roomy: Practice = { ...P, hygienists: 4, dentists: 2, operatories: 9, schedule: { doctorDays: 5, hygieneDays: 5, hoursPerDay: 8 } };
  const p = planFor(roomy);
  assert.ok(p.chairs.every((c) => c.state === 'open')); assert.equal(p.signals.filter((s) => s.signal === 'hold').length, 0);
  assert.ok(p.staffing.every((s) => s.verdict === 'fill first' && s.monthlyCost === null));
  assert.equal(p.moves.some((m) => m.tone === 'hire' || m.tone === 'stop'), false);
  for (const c of p.chairs) if (c.outside.length) assert.ok(c.leftoverHours >= 8);
  const pushed = p.signals.filter((s) => s.signal === 'push'); assert.ok(pushed.length > 0);
  assert.ok(pushed.every((s) => roomy.services.includes(s.service)));
});

test('a full dentist chair with patients waiting asks for another dentist day, costed as an associate', () => {
  const busy: Practice = { ...P, schedule: { doctorDays: 1, hygieneDays: 3, hoursPerDay: 8 } };   // one day a week: the same patients cannot fit
  const p = planFor(busy); const doc = p.chairs.find((c) => c.provider === 'doctor')!; const s = p.staffing.find((x) => x.provider === 'doctor')!;
  assert.equal(doc.capacity, 32); assert.equal(doc.state, 'full'); assert.ok(doc.unmetHours > 16);
  assert.equal(s.verdict, 'add'); assert.match(s.lines.join(' '), /associate at 30%/); assert.ok(s.monthlyCost! > s.monthlyProduction! * 0.3);
  assert.ok(p.signals.filter((x) => x.signal === 'hold').some((x) => x.service === 'crowns'));
});

test('unbooked treatment is counted once, at the rate the Patients page states', () => {
  const items = openPlanItems(book, TODAY); const ids = book.plans.filter((pl) => pl.status === 'proposed').length;
  assert.ok(items.length > 0 && items.length <= ids); assert.ok(items.every((i) => i.rate === RATE_BENEFITS || i.rate === RATE_TREATMENT));
  assert.ok(items.some((i) => i.group === 'benefits'));                                             // December: benefits are about to reset
  assert.ok(openPlanItems(sampleBook(new Date('2026-06-10T00:00:00Z')), '2026-06-10').every((i) => i.group === 'treatment' && i.rate === RATE_TREATMENT));
  const hush: PatientBook = { ...book, patients: book.patients.map((p) => ({ ...p, doNotContact: true })) };
  assert.equal(openPlanItems(hush, TODAY).length, 0);
  const p = planFor(P); const ops = opportunities(book, P, TODAY, {});
  const fromPlans = p.chairs.flatMap((c) => c.lines).filter((l) => l.key.endsWith(':plan')).reduce((s, l) => s + l.production, 0);
  const lists = ops.filter((o) => o.key === 'benefits' || o.key === 'treatment').reduce((s, o) => s + o.expected, 0);
  assert.ok(Math.abs(fromPlans - lists) <= 8, `${fromPlans} against ${lists}`);                    // the same money the two lists show
});

test('hiring follows the appointment book when it is given, and the brief for a model holds no patient', () => {
  const p = planFor(P); const m = metrics(book, TODAY); const check = (k: 'hygiene' | 'doctor') => { const s = p.staffing.find((x) => x.provider === k)!; return { verdict: s.verdict, line: s.lines[0]! }; };
  const r = hiringReadiness(P, m, 40, { hygiene: check('hygiene'), doctor: check('doctor') });
  assert.equal(r.find((x) => x.role === 'hygienist')!.verdict, 'hire now'); assert.match(r.find((x) => x.role === 'hygienist')!.reasons[0]!, /% booked for the next four weeks/);
  assert.equal(r.find((x) => x.role === 'associate')!.verdict, 'not yet');
  const brief = planBrief(p); assert.match(brief, /Do not promote to new people[^.]*Cleanings/); assert.match(brief, /hygiene chairs \d+% booked/);
  for (const pt of book.patients.slice(0, 200)) assert.ok(!brief.includes(pt.lastName + ' ') && !brief.includes(pt.email));
  assert.deepEqual(planFor({ ...P, schedule: undefined }).schedule, DEFAULT_SCHEDULE);
});

/* ── through the API ──────────────────────────────────────────────────────── */
const dir = mkdtempSync(join(tmpdir(), 'profitdental-plan-'));
let app: FastifyInstance;
const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => { const r = await app.inject({ method, url: '/api' + url, ...(payload !== undefined ? { payload: payload as object } : {}) }); return { status: r.statusCode, body: r.json() }; };
before(async () => { const { buildServer } = await import('../src/server.js'); app = await buildServer(join(dir, 'store.json'), { spanner: null, warehouse: null }); });
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });

test('the plan is served, Today carries its headline, and Team & pay agrees with it', async () => {
  const plan = (await call('GET', '/plan')).body; assert.equal(plan.sample, true); assert.equal(plan.chairs.length, 3); assert.equal(plan.scheduleIsYours, true);
  const today = (await call('GET', '/today')).body; assert.equal(today.plan.headline, plan.headline); assert.ok(today.plan.moves.length >= 2); assert.equal(today.plan.chairs.length, 3);
  const team = (await call('GET', '/team')).body; const hyg = team.readiness.find((r: { role: string }) => r.role === 'hygienist');
  assert.equal(hyg.verdict, plan.staffing.find((s: { provider: string }) => s.provider === 'hygiene').verdict === 'add' ? 'hire now' : 'plan for it');
});

test('changing the days worked or a chair time changes the plan, is remembered, and leaves the sample practice a sample', async () => {
  const before = (await call('GET', '/plan')).body; const crown0 = before.economics.find((e: { key: string }) => e.key === 'crown');
  const bad = await call('PUT', '/plan/assumptions', { schedule: { doctorDays: 9, hygieneDays: 3, hoursPerDay: 8 } }); assert.equal(bad.status, 400);
  const put = await call('PUT', '/plan/assumptions', { schedule: { doctorDays: 4, hygieneDays: 5, hoursPerDay: 8 }, economics: { crown: { minutes: 60, costPct: 0.2 }, nonsense: { minutes: 10, costPct: 0 } } });
  assert.equal(put.status, 200); const hyg = put.body.chairs.find((c: { provider: string }) => c.provider === 'hygiene'); assert.equal(hyg.capacity, 2 * 5 * 8 * 4);
  const crown = put.body.economics.find((e: { key: string }) => e.key === 'crown'); assert.equal(crown.minutes, 60); assert.equal(crown.edited, true); assert.ok(crown.perHour > crown0.perHour);
  const practice = (await call('GET', '/practice')).body; assert.deepEqual(Object.keys(practice.economics), ['crown']); assert.equal(practice.sample, true);
  const again = (await call('GET', '/plan')).body; assert.equal(again.economics.find((e: { key: string }) => e.key === 'crown').minutes, 60);
  const back = await call('PUT', '/plan/assumptions', { economics: { crown: null } }); assert.equal(back.body.economics.find((e: { key: string }) => e.key === 'crown').edited, false);
  assert.deepEqual((await call('GET', '/practice')).body.economics, {});
  // saving the practice profile does not lose the days worked
  await call('PUT', '/practice', { tagline: 'Gentle dentistry' }); assert.equal((await call('GET', '/plan')).body.schedule.hygieneDays, 5);
});
