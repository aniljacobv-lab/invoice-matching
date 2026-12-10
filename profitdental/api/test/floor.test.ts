// The practice map: rooms, machines and the shelf set against twelve weeks of expected work, the
// supplier forecast, and the Supply agent that asks for the orders.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SAMPLE_PRACTICE, sampleBook } from '../src/lib/demo.js';
import { payBenchmarks } from '../src/lib/team.js';
import { economics, chairs, WORK } from '../src/lib/plan.js';
import { demand, supplies, machines, floorView, floorBrief, sampleFloor, roomCounts, FORECAST_WEEKS, ORDER_COVER_WEEKS } from '../src/lib/floor.js';
import type { Floor, Machine, PatientBook, SupplyItem } from '../src/types.js';

process.env.NODE_ENV = 'test';
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_KEY', 'OPENAI_KEY', 'OPENAI_API_KEY', 'GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROK_KEY', 'XAI_API_KEY', 'META_KEY', 'KIMI_KEY', 'MOONSHOT_API_KEY', 'GLM_KEY', 'ZAI_API_KEY', 'CENTAURI_URL', 'PROFITDENTAL_AI', 'PROFITDENTAL_AUTH', 'PROFITDENTAL_MCP_TOKEN']) delete process.env[k];
const { buildServer } = await import('../src/server.js');

const TODAY = '2026-12-10';
const P = SAMPLE_PRACTICE; const book = sampleBook(new Date(TODAY + 'T00:00:00Z'));
const items = economics(P, book, TODAY, payBenchmarks(P).rows);
const same = (p: 'doctor' | 'hygiene' | 'assistant') => p;
const D = demand(P, book, TODAY, items, same);
const day = (n: number) => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const supply = (over: Partial<SupplyItem>): SupplyItem => ({ id: 's1', name: 'Prophy paste cups', where: 'hygiene', unit: 'cup', onHand: 500, par: 50, packSize: 200, packCost: 40, supplier: 'North Supply', leadDays: 5, perVisit: 0, uses: { hygiene: 1 }, ...over });
const machine = (over: Partial<Machine>): Machine => ({ id: 'm1', name: 'Autoclave', room: 'steri', uses: ['all'], serviceEveryMonths: 12, lastService: day(-100), status: 'working', ...over });
const one = (s: SupplyItem) => supplies({ machines: [], supplies: [s] }, D, items, TODAY).lines[0]!;

test('twelve weeks are forecast for every chair: what is booked, what to expect, and what the staffed hours hold', () => {
  assert.equal(D.weeks.length, FORECAST_WEEKS); assert.equal(D.weeks[0]!.start, TODAY); assert.equal(D.weeks[1]!.start, day(7));
  for (const w of D.weeks) for (const p of ['doctor', 'hygiene', 'assistant'] as const) { const c = w.chairs[p];
    assert.ok(c.expected >= c.booked - 0.01, `week ${w.week} ${p}: expected ${c.expected} is under booked ${c.booked}`); assert.ok(c.low <= c.expected && c.expected <= c.high); assert.ok(c.capacity >= 0); }
  assert.ok(D.weeks[0]!.chairs.hygiene.capacity > 0 && D.weeks[0]!.chairs.doctor.capacity > 0);
  assert.ok(D.weeks.every((w) => w.visits > 0 && Object.keys(w.items).length === WORK.length));
  /* near weeks are mostly on the book already; far weeks are mostly expected */
  const share = (from: number, to: number) => { const ws = D.weeks.slice(from, to); return ws.reduce((t, w) => t + w.chairs.hygiene.booked, 0) / ws.reduce((t, w) => t + w.chairs.hygiene.expected, 0); }; assert.ok(share(1, 4) > share(8, 12), `${share(1, 4)} against ${share(8, 12)}`);
  assert.ok(D.method.length >= 3 && D.method.every((m) => m.length > 20));
});

test('the forecast says how far off it was on weeks already past, and uses the seasons only with two years of history', () => {
  assert.equal(D.historyWeeks, 104); assert.ok(D.season && D.season.length === 12 && D.season.every((x) => x >= 0.8 && x <= 1.2));
  assert.equal(D.accuracy.hygiene.weeks, 8); assert.ok(D.accuracy.hygiene.offPct !== null && D.accuracy.hygiene.offPct >= 0);
  const recent: PatientBook = { ...book, visits: book.visits.filter((v) => v.date >= day(-200)) };
  const short = demand(P, recent, TODAY, items, same); assert.equal(short.season, null); assert.ok(short.historyWeeks < 30); assert.match(short.method.join(' '), /season/i);
  const none = demand(P, { patients: [], visits: [], plans: [], appointments: [] }, TODAY, items, same);
  assert.ok(none.weeks.every((w) => w.visits === 0 && w.chairs.doctor.expected === 0)); assert.equal(none.accuracy.doctor.offPct, null);
});

test('a supply is out, to order today, to order soon or fine, by what the coming weeks will use and how long a delivery takes', () => {
  const perWeek = one(supply({})).perWeek; assert.ok(perWeek > 20, 'cleanings a week: ' + perWeek);
  const fine = one(supply({ onHand: Math.ceil(perWeek * 40) })); assert.equal(fine.state, 'ok'); assert.equal(fine.orderPacks, 0); assert.equal(fine.orderBy, null); assert.equal(fine.daysOfCover, null);
  const out = one(supply({ onHand: 0 })); assert.equal(out.state, 'out'); assert.ok(out.orderPacks >= 1); assert.match(out.why, /none on order/);
  /* three days on the shelf and five to deliver: order today, and the work in the gap is counted */
  const late = one(supply({ onHand: Math.round(perWeek / 7 * 3) })); assert.equal(late.state, 'now'); assert.ok(late.daysOfCover !== null && late.daysOfCover <= 4); assert.ok(late.atRisk > 0); assert.match(late.why, /Order today/);
  /* enough for the delivery time and a little more: an order within two weeks */
  const soon = one(supply({ onHand: Math.round(perWeek * 2.2), par: Math.round(perWeek * 0.5) })); assert.equal(soon.state, 'soon'); assert.ok(soon.orderBy! > TODAY && soon.orderBy! <= day(14));
  /* whole packs, enough for six weeks after it lands and back to the minimum */
  assert.equal(late.orderUnits, late.orderPacks * 200); assert.equal(late.orderCost, late.orderPacks * 40);
  assert.ok(late.orderUnits >= perWeek * ORDER_COVER_WEEKS * 0.8 && late.orderUnits <= perWeek * ORDER_COVER_WEEKS * 1.6 + 200 + 50, `${late.orderUnits} units for ${perWeek} a week`);
  /* an order already on its way counts from the day it is due */
  const coming = one(supply({ onHand: Math.round(perWeek / 7 * 6), onOrder: { qty: 1000, due: day(4), orderedOn: day(-1) } })); assert.equal(coming.state, 'ok');
  const nothing = one(supply({ onHand: 0, onOrder: { qty: 1000, due: day(2), orderedOn: day(-3) } })); assert.notEqual(nothing.state, 'out');
  /* lab work is made for each patient; a supply nothing uses is left alone */
  const lab = one(supply({ uses: { crown: 1 }, madeToOrder: true, onHand: 0, packSize: 1, packCost: 150 })); assert.equal(lab.state, 'made'); assert.equal(lab.orderPacks, 0); assert.ok(lab.spend12 > 0);
  const idle = one(supply({ uses: {}, perVisit: 0, onHand: 0 })); assert.equal(idle.state, 'idle');
  /* gloves go with every visit */
  const gloves = one(supply({ uses: {}, perVisit: 4 })); assert.ok(Math.abs(gloves.weekly[0]! - D.weeks[0]!.visits * 4) < 0.2);
});

test('each supplier gets one order for today, the next date to order by, and three months of expected spend', () => {
  const f: Floor = { machines: [], supplies: [supply({ id: 'a', onHand: 0 }), supply({ id: 'b', name: 'Fluoride varnish', onHand: 100000 }), supply({ id: 'c', name: 'Crowns', supplier: 'City Lab', uses: { crown: 1 }, madeToOrder: true, packSize: 1, packCost: 150 })] };
  const s = supplies(f, D, items, TODAY); const north = s.suppliers.find((x) => x.name === 'North Supply')!; const lab = s.suppliers.find((x) => x.name === 'City Lab')!;
  assert.equal(s.suppliers[0]!.name, 'North Supply'); assert.deepEqual(north.orderNow.map((o) => o.id), ['a']); assert.equal(north.orderNowCost, north.orderNow[0]!.cost); assert.equal(s.orderNowCost, north.orderNowCost);
  assert.equal(north.items, 2); assert.equal(lab.orderNow.length, 0); assert.ok(lab.spend12 > lab.spend4 && lab.spend4 > 0);
  assert.equal(north.monthly.length, 3); assert.equal(north.monthly[0]!.month, TODAY.slice(0, 7)); assert.ok(north.monthly.every((m) => m.spend > 0));
  assert.equal(s.spend12, s.lines.reduce((t, l) => t + l.spend12, 0)); assert.equal(s.lines[0]!.id, 'a');
});

test('a machine is down, overdue, due or fine, and says how much work depends on it', () => {
  const f: Floor = { supplies: [], machines: [machine({ id: 'ok' }), machine({ id: 'due', lastService: day(-350) }), machine({ id: 'over', lastService: day(-500) }), machine({ id: 'down', status: 'down', uses: ['crown'], name: 'Intraoral scanner', room: 'doctor' }), machine({ id: 'none', serviceEveryMonths: 0 })] };
  const m = machines(f, D, items, TODAY); const by = (id: string) => m.find((x) => x.id === id)!;
  assert.deepEqual(m.map((x) => x.state), ['down', 'overdue', 'due', 'ok', 'ok']);
  assert.equal(by('ok').nextService, day(-100 + 365)); assert.match(by('over').why, /was due/); assert.match(by('due').why, /Service due/); assert.equal(by('none').nextService, null);
  assert.deepEqual(by('down').uses, ['crown']); assert.ok(by('down').procedures4 > 0 && by('down').production4 > by('down').procedures4 * 500); assert.match(by('down').why, /Not working/);
  assert.equal(by('ok').uses.length, WORK.length); assert.ok(by('ok').procedures4 > by('down').procedures4);
});

test('the map has a tile for every kind of room the practice has, carries no patient, and reads as a few lines for a model', () => {
  const ch = chairs(P, book, TODAY, items).chairs; const v = floorView(P, book, TODAY, items, ch, { toCall: 120, newPatientWaitDays: 9 }); const rc = roomCounts(P);
  assert.equal(v.sample, true); assert.deepEqual(v.rooms.map((r) => r.kind), ['front', 'doctor', 'hygiene', 'spare', 'imaging', 'lab', 'steri'].filter((k) => rc[k as keyof typeof rc] > 0));
  assert.equal(rc.doctor + rc.hygiene + rc.spare, P.operatories);
  for (const r of v.rooms) { assert.ok(r.facts.length >= 1 && r.facts.every((f) => !/undefined|NaN/.test(f)), r.kind); assert.equal(r.attention > 0, r.worst !== 'ok'); }
  assert.ok(v.rooms.find((r) => r.kind === 'hygiene')!.chair && v.rooms.find((r) => r.kind === 'front')!.chair === null); assert.match(v.rooms[0]!.facts.join(' '), /120 follow-ups waiting/);
  assert.equal(v.rooms.reduce((t, r) => t + r.machines.length, 0), sampleFloor(TODAY).machines.length); assert.equal(v.rooms.reduce((t, r) => t + r.supplies.length, 0), sampleFloor(TODAY).supplies.length);
  /* a practice with no hygienist and four rooms: no hygiene tile, and the cleanings go to the dentist's chair */
  const solo = floorView({ ...P, hygienists: 0, operatories: 2 }, book, TODAY, items, ch, { toCall: 0, newPatientWaitDays: 0 });
  assert.ok(!solo.rooms.some((r) => r.kind === 'hygiene' || r.kind === 'spare')); assert.equal(solo.demand.weeks[0]!.chairs.hygiene.expected, 0); assert.ok(solo.demand.weeks[0]!.chairs.doctor.expected > v.demand.weeks[0]!.chairs.doctor.expected);
  const all = JSON.stringify(v) + floorBrief(v); assert.ok(!/undefined|NaN/.test(floorBrief(v)));
  for (const p of book.patients) { assert.ok(!all.includes(`${p.firstName} ${p.lastName}`)); assert.ok(!p.email || !all.includes(p.email)); assert.ok(!p.phone || !all.includes(p.phone)); }
  assert.match(floorBrief(v), /Order today: /); assert.match(floorBrief(v), /Suppliers, next 12 weeks/);
});

/* ── through the server ──────────────────────────────────────────────────── */
const dir = mkdtempSync(join(tmpdir(), 'profitdental-floor-'));
let app: FastifyInstance;
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => { const r = await app.inject({ method, url: '/api' + url, ...(payload !== undefined ? { payload: payload as object } : {}) }); return { status: r.statusCode, body: r.json() }; };
before(async () => { app = await buildServer(join(dir, 'store.json')); });
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });
type Line = { id: string; name: string; state: string; supplier: string; onHand: number; orderPacks: number; packSize: number; onOrder: { qty: number; due: string } | null };

test('the map is served as a sample, Today carries its headline, and the Supply agent asks for one order per supplier', async () => {
  const f = await call('GET', '/floor'); assert.equal(f.status, 200); assert.equal(f.body.sample, true); assert.equal(f.body.demand.weeks.length, 12); assert.ok(f.body.rooms.length >= 6); assert.ok(f.body.work.length === WORK.length);
  const now = (f.body.supply.lines as Line[]).filter((l) => l.state === 'out' || l.state === 'now'); assert.ok(now.length >= 1, 'the sample shelf has something to order today');
  const t = await call('GET', '/today'); assert.equal(t.body.floor.headline, f.body.headline); assert.equal(t.body.floor.orderNow, now.length); assert.equal(t.body.floor.sample, true);
  const a = await call('GET', '/agents'); const seat = a.body.seats.find((s: { key: string }) => s.key === 'supplies'); assert.equal(seat.title, 'Supply agent'); assert.ok(seat.open >= 1);
  const acts = [...a.body.ask, ...a.body.todo, ...a.body.handled, ...(a.body.watching ?? [])].filter((x: { seat: string }) => x.seat === 'supplies') as { id: string; title: string; why: string }[];
  const orders = acts.filter((x) => x.id.startsWith('supplies:order:')); assert.equal(new Set(orders.map((o) => o.id)).size, orders.length);
  assert.ok(orders.some((o) => /today/.test(o.title) && o.title.includes(now[0]!.supplier)), orders.map((o) => o.title).join(' | '));
  assert.ok(acts.some((x) => x.id.startsWith('supplies:service:')), 'a machine in the sample is due a service');
});

test('the first change makes the shelf the practice\'s own; an order is expected after the delivery time, and receiving it fills the shelf', async () => {
  const before = (await call('GET', '/floor')).body; const line = (before.supply.lines as Line[]).find((l) => l.state === 'now' || l.state === 'out')!;
  const o = await call('POST', `/floor/supplies/${line.id}/ordered`, { packs: line.orderPacks }); assert.equal(o.status, 200); assert.equal(o.body.sample, false);
  const after = (o.body.supply.lines as Line[]).find((l) => l.id === line.id)!; assert.equal(after.onOrder!.qty, line.orderPacks * line.packSize); assert.ok(after.onOrder!.due >= before.today); assert.ok(!(after.state === 'out'));
  assert.equal(o.body.supply.lines.length, before.supply.lines.length, 'the rest of the shelf is kept');
  const r = await call('POST', `/floor/supplies/${line.id}/received`, {}); const got = (r.body.supply.lines as Line[]).find((l) => l.id === line.id)!; assert.equal(got.onHand, line.onHand + line.orderPacks * line.packSize); assert.equal(got.onOrder, null); assert.equal(got.state, 'ok');
  assert.equal((await call('POST', `/floor/supplies/${line.id}/received`, {})).status, 400); assert.equal((await call('POST', '/floor/supplies/nope/ordered', { packs: 1 })).status, 404); assert.equal((await call('POST', `/floor/supplies/${line.id}/ordered`, { packs: 0 })).status, 400);
  /* a count from the shelf, and a whole supplier's order in one go */
  const e = await call('PUT', `/floor/supplies/${line.id}`, { onHand: 0, uses: { hygiene: 1, 'not-a-kind-of-work': 3 } }); const zero = (e.body.supply.lines as Line[]).find((l) => l.id === line.id)!; assert.equal(zero.state, 'out');
  assert.equal((await call('PUT', `/floor/supplies/${line.id}`, { onHand: -4 })).status, 400);
  const s = await call('POST', '/floor/suppliers/ordered', { supplier: zero.supplier }); assert.equal(s.status, 200); assert.ok(s.body.ordered.some((x: { id: string }) => x.id === line.id));
  assert.ok((s.body.supply.lines as Line[]).filter((l) => l.supplier === zero.supplier).every((l) => l.state !== 'out' && l.state !== 'now'));
  assert.equal((await call('POST', '/floor/suppliers/ordered', { supplier: zero.supplier })).status, 409);
  /* kept across a restart */
  await app.close(); app = await buildServer(join(dir, 'store.json')); const again = (await call('GET', '/floor')).body; assert.equal(again.sample, false); assert.ok((again.supply.lines as Line[]).find((l) => l.id === line.id)!.onOrder);
});

test('supplies and machines can be added, changed and removed, and a machine that stops working goes to the top of the Supply agent\'s list', async () => {
  const add = await call('POST', '/floor/supplies', { name: 'Bite registration', where: 'doctor', unit: 'cartridge', onHand: 2, packSize: 4, packCost: 60, supplier: 'North Supply', uses: { crown: 0.5 } }); assert.equal(add.status, 200);
  const mine = (add.body.supply.lines as (Line & { usedBy: string[] })[]).find((l) => l.name === 'Bite registration')!; assert.deepEqual(mine.usedBy, ['crown']);
  assert.equal((await call('POST', '/floor/supplies', { name: 'No supplier' })).status, 400);
  const del = await call('DELETE', `/floor/supplies/${mine.id}`); assert.ok(!(del.body.supply.lines as Line[]).some((l) => l.id === mine.id));
  const m = await call('POST', '/floor/machines', { name: 'Milling unit', room: 'lab', uses: ['crown'], serviceEveryMonths: 12, lastService: '2020-01-01' }); const mill = m.body.machines.find((x: { name: string }) => x.name === 'Milling unit'); assert.equal(mill.state, 'overdue');
  const down = await call('PUT', `/floor/machines/${mill.id}`, { status: 'down', note: 'Spindle error' }); assert.equal(down.body.machines[0].id, mill.id); assert.equal(down.body.machines[0].state, 'down'); assert.equal(down.body.rooms.find((r: { kind: string }) => r.kind === 'lab').worst, 'bad');
  assert.equal((await call('PUT', `/floor/machines/${mill.id}`, { lastService: 'last spring' })).status, 400); assert.equal((await call('PUT', '/floor/machines/nope', { status: 'down' })).status, 404);
  const a = await call('GET', '/agents'); const fix = [...a.body.ask, ...a.body.todo, ...a.body.handled].find((x: { id: string }) => x.id === `supplies:fix:${mill.id}`); assert.ok(fix, 'the Supply agent asks for the repair'); assert.match(fix.title, /milling unit working again/);
  const gone = await call('DELETE', `/floor/machines/${mill.id}`); assert.ok(!gone.body.machines.some((x: { id: string }) => x.id === mill.id));
  const empty = await call('POST', '/floor/clear'); assert.equal(empty.body.supply.lines.length, 0); assert.equal(empty.body.machines.length, 0); assert.equal(empty.body.sample, false); assert.match(empty.body.headline, /Nothing needs ordering today/);
  assert.equal((await call('GET', '/agents')).body.seats.find((s: { key: string }) => s.key === 'supplies').open, 0);
});

test('with the Supply agent on "exceptions only", an order is checked against the dollar limit by what it costs', async () => {
  await call('POST', '/reset'); await call('PUT', '/agents/settings', { stages: { supplies: 'exceptions' }, limit: 100000, floor: 50 });
  const big = await call('GET', '/agents'); const order = (list: { id: string }[]) => list.filter((x) => x.id.startsWith('supplies:order:'));
  assert.ok(order(big.body.handled).length >= 1 && order(big.body.ask).length === 0, 'under the limit the agent handles the order itself');
  const small = await call('PUT', '/agents/settings', { limit: 10 }); assert.ok(order(small.body.ask).length >= 1, 'over the limit it asks');
});
