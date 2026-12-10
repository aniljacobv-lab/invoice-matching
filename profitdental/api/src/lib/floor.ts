// The practice as a place: the front desk, the chairs, the lab, sterilization and imaging, the machines in
// each, and the supplies on the shelf. Three things are worked out from it and from the practice's own book:
//
//   demand()     what the next twelve weeks will ask of each chair: what is already booked, and what the
//                practice's own history says will still be booked, week by week, with how far off this
//                method was over the last eight weeks
//   supplies()   for every supply: how fast it will be used, when it runs out, the day to order by so it
//                arrives in time, how much to order, and what each supplier will be owed
//   floorView()  the map: each room with its load, its machines and its shelf
//
// Everything is arithmetic on counts. No patient is read by name and nothing here is sent anywhere.
// The starting floor (rooms, machines, supplies, how much each kind of work uses) is a sample to be replaced
// with the practice's own: it is marked as one until the practice edits it.
import type { Practice, PatientBook, ISODate, Floor, Machine, SupplyItem, RoomKind } from '../types.js';
import { WORK, scheduleOf, type ItemEconomics, type Provider, type Chair } from './plan.js';

export const FORECAST_WEEKS = 12, BACKTEST_WEEKS = 8, ORDER_COVER_WEEKS = 6, SOON_DAYS = 14;
const DAY = 864e5;
const addDays = (d: ISODate, n: number): ISODate => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
/** a date as a person says it: Dec 17, with the year only when it is not this one */
export const nice = (d: ISODate, today?: ISODate) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(today && d.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const r1 = (n: number) => Math.round(n * 10) / 10;
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
const isHygieneAppt = (type: string) => /hyg|clean|recall|prophy|maint/i.test(type);
/** the kind of work a procedure code belongs to, and how many of the code make one of it (four sealants are one visit) */
const LEAD = new Map(WORK.map((w) => [w.parts[0]!.code, { key: w.key, per: w.parts[0]!.qty }]));

/* ── the rooms ───────────────────────────────────────────────────────────── */
export const ROOM_KINDS: { key: RoomKind; name: string; icon: string; plain: string }[] = [
  { key: 'front', name: 'Front desk', icon: '🛎️', plain: 'Where patients are greeted, booked and reminded.' },
  { key: 'doctor', name: "Dentist's rooms", icon: '🦷', plain: 'Fillings, crowns, root canals, implants, extractions.' },
  { key: 'hygiene', name: 'Hygiene rooms', icon: '🪥', plain: 'Cleanings, gum care, sealants and children’s visits.' },
  { key: 'spare', name: 'Spare room', icon: '✨', plain: 'Whitening and night guards with an assistant.' },
  { key: 'imaging', name: 'Imaging', icon: '📡', plain: 'Panoramic and 3D X-rays.' },
  { key: 'lab', name: 'Lab', icon: '🧪', plain: 'Models, night guards and the cases that go out to the lab.' },
  { key: 'steri', name: 'Sterilization and supply', icon: '♨️', plain: 'Instruments are cleaned here and the shelf is kept here.' },
];
const CHAIR_OF: Partial<Record<RoomKind, Provider>> = { doctor: 'doctor', hygiene: 'hygiene', spare: 'assistant' };
/** how many rooms of each kind the practice has, from its own numbers */
export function roomCounts(p: Practice): Record<RoomKind, number> {
  const hygiene = Math.min(p.hygienists, p.operatories); const doctor = Math.max(0, Math.min(p.dentists * 2, p.operatories - hygiene)); const spare = Math.max(0, p.operatories - doctor - hygiene);
  return { front: 1, doctor, hygiene, spare, imaging: 1, lab: 1, steri: 1 };
}

/* ── the starting floor: a sample, to be replaced with the practice's own ─── */
const ago = (today: ISODate, months: number) => addDays(today, -Math.round(months * 30.4));
export function sampleFloor(today: ISODate): Floor {
  const m = (id: string, name: string, room: RoomKind, uses: string[], serviceEveryMonths: number, lastMonthsAgo: number, extra: Partial<Machine> = {}): Machine => ({ id, name, room, uses, serviceEveryMonths, lastService: ago(today, lastMonthsAgo), status: 'working', ...extra });
  const s = (id: string, name: string, where: RoomKind, unit: string, onHand: number, par: number, packSize: number, packCost: number, supplier: string, leadDays: number, perVisit: number, uses: Record<string, number> = {}, extra: Partial<SupplyItem> = {}): SupplyItem =>
    ({ id, name, where, unit, onHand, par, packSize, packCost, supplier, leadDays, perVisit, uses, ...extra });
  const A = 'Summit Dental Supply', B = 'Apex Implant Systems', L = 'Hill Country Dental Lab', P = 'Cedar Print Shop';
  return {
    sample: true,
    machines: [
      m('m-pms', 'Front-desk computers and phones', 'front', ['all'], 0, 0),
      m('m-sensor', 'X-ray sensors', 'hygiene', ['hygiene', 'child', 'perio', 'filling', 'crown', 'rootcanal'], 12, 7),
      m('m-scaler', 'Ultrasonic scalers', 'hygiene', ['hygiene', 'perio', 'deep'], 12, 4),
      m('m-scanner', 'Intraoral scanner', 'doctor', ['crown', 'aligners', 'nightguard'], 12, 9),
      m('m-handpieces', 'Handpieces and delivery units', 'doctor', ['filling', 'crown', 'rootcanal', 'extraction', 'implant'], 6, 3),
      m('m-lamp', 'Whitening lamp', 'spare', ['whitening'], 0, 0),
      m('m-cbct', 'Panoramic and 3D X-ray', 'imaging', ['implant', 'extraction', 'rootcanal'], 12, 14),
      m('m-printer', '3D printer and model trimmer', 'lab', ['nightguard'], 12, 10),
      m('m-autoclave', 'Autoclave', 'steri', ['all'], 6, 5.6),
      m('m-compressor', 'Air compressor and suction pump', 'steri', ['all'], 12, 8),
    ],
    supplies: [
      s('s-gloves', 'Exam gloves', 'steri', 'pair', 1400, 600, 100, 14, A, 3, 4),
      s('s-masks', 'Face masks', 'steri', 'mask', 700, 250, 50, 9, A, 3, 2),
      s('s-bibs', 'Patient bibs', 'steri', 'bib', 420, 250, 500, 28, A, 3, 1),
      s('s-pouches', 'Sterilization pouches', 'steri', 'pouch', 900, 400, 200, 19, A, 3, 2),
      s('s-wipes', 'Surface disinfectant wipes', 'steri', 'wipe', 1500, 640, 160, 11, A, 3, 3),
      s('s-prophy', 'Prophy paste cups', 'hygiene', 'cup', 150, 100, 200, 32, A, 3, 0, { hygiene: 1, child: 1, perio: 1 }),
      s('s-varnish', 'Fluoride varnish', 'hygiene', 'dose', 60, 25, 50, 65, A, 3, 0, { child: 1, hygiene: 0.3 }),
      s('s-sealant', 'Sealant material', 'hygiene', 'application', 50, 20, 40, 85, A, 3, 0, { sealants: 4 }),
      s('s-anesthetic', 'Anesthetic cartridges', 'doctor', 'cartridge', 180, 100, 50, 42, A, 3, 0, { filling: 1.5, crown: 2, rootcanal: 3, implant: 3, extraction: 2, deep: 2 }),
      s('s-composite', 'Composite capsules', 'doctor', 'capsule', 34, 30, 20, 58, A, 3, 0, { filling: 2 }),
      s('s-bond', 'Bonding agent', 'doctor', 'use', 140, 50, 100, 95, A, 3, 0, { filling: 1, crown: 0.5 }),
      s('s-temp', 'Temporary crown material', 'doctor', 'crown', 30, 10, 25, 110, A, 3, 0, { crown: 1 }),
      s('s-cement', 'Crown cement capsules', 'doctor', 'capsule', 22, 15, 50, 120, A, 3, 0, { crown: 1 }),
      s('s-files', 'Root canal file packs', 'doctor', 'pack', 9, 6, 6, 54, A, 3, 0, { rootcanal: 1 }),
      s('s-implant', 'Implants', 'doctor', 'implant', 3, 2, 1, 310, B, 7, 0, { implant: 1 }),
      s('s-abutment', 'Healing abutments', 'doctor', 'abutment', 4, 2, 1, 45, B, 7, 0, { implant: 1 }),
      s('s-gel', 'Whitening gel kits', 'spare', 'kit', 7, 4, 10, 190, A, 3, 0, { whitening: 1 }),
      s('s-impression', 'Impression material', 'lab', 'cartridge', 6, 4, 4, 48, A, 3, 0, { nightguard: 1 }),
      s('s-resin', '3D printer resin', 'lab', 'print', 18, 8, 30, 160, A, 5, 0, { nightguard: 1 }),
      s('s-postcards', 'Reminder postcards', 'front', 'card', 300, 100, 250, 40, P, 6, 0, { hygiene: 0.5, child: 0.5 }),
      s('s-labcrown', 'Crowns made by the lab', 'lab', 'case', 0, 0, 1, 145, L, 10, 0, { crown: 1 }, { madeToOrder: true }),
      s('s-labaligner', 'Aligner cases made by the lab', 'lab', 'case', 0, 0, 1, 1750, L, 21, 0, { aligners: 1 }, { madeToOrder: true }),
    ],
  };
}
/** the practice's own floor, or the sample one until it has been edited */
export const floorOf = (p: Practice, today: ISODate): Floor => p.floor ?? sampleFloor(today);

/* ── demand: what the next twelve weeks will ask of each chair ───────────── */
export interface WeekDemand {
  week: number; start: ISODate;
  /** per kind of work: already booked, and the total expected by the time the week arrives */
  items: Record<string, { booked: number; expected: number }>;
  /** chair hours: booked, expected in all, and what the staffed time can hold */
  chairs: Record<Provider, { booked: number; expected: number; low: number; high: number; capacity: number }>;
  visits: number; recallDue: number;
}
export interface DemandForecast {
  weeks: WeekDemand[]; rate: Record<string, number>; season: number[] | null; historyWeeks: number;
  /** how far off this method was, chair by chair, over the last eight weeks it could be checked against */
  accuracy: Record<Provider, { offPct: number | null; weeks: number }>;
  method: string[];
}
/** procedures a week by kind of work, for the weeks ending at `end` (week 0 is the most recent) */
function history(book: PatientBook, end: ISODate, weeks: number): Record<string, number[]> {
  const out: Record<string, number[]> = Object.fromEntries(WORK.map((w) => [w.key, new Array<number>(weeks).fill(0)]));
  for (const v of book.visits) { const back = daysBetween(v.date, end); if (back <= 0 || back > weeks * 7) continue; const wk = Math.floor((back - 1) / 7);
    for (const c of v.codes) { const l = LEAD.get(c.code); if (l) out[l.key]![wk]! += 1 / l.per; } }
  return out;
}
/** the weekly pace to expect: the last quarter, steadied by the last year */
const pace = (h: number[]) => { const q = h.slice(0, 13), y = h.slice(0, 52); return y.length >= 26 ? 0.6 * mean(q) + 0.4 * mean(y) : mean(q.length ? q : y); };
/** how each calendar month runs against the months around it, from two or more years of history; null with less */
function seasonality(book: PatientBook, today: ISODate): number[] | null {
  const first = book.visits.reduce((m, v) => (v.date < m ? v.date : m), today); if (daysBetween(first, today) < 730) return null;
  const byMonth = new Map<string, number>(); for (const v of book.visits) { if (v.date >= today.slice(0, 8) + '01') continue; const k = v.date.slice(0, 7); byMonth.set(k, (byMonth.get(k) ?? 0) + v.codes.length); }
  const months = [...byMonth.keys()].sort().slice(-36); if (months.length < 24) return null;
  /* each month against the average of the twelve around it, so a practice that is growing does not read as a season */
  const ratios: number[][] = Array.from({ length: 12 }, () => []);
  months.forEach((k, i) => { const around = months.slice(Math.max(0, i - 6), i + 6).map((x) => byMonth.get(x)!); const base = mean(around); if (around.length >= 9 && base > 0) ratios[Number(k.slice(5, 7)) - 1]!.push(byMonth.get(k)! / base); });
  if (ratios.some((r) => r.length === 0)) return null;
  /* half-weight and never more than a fifth either way: a hint, not a swing */
  return ratios.map((r) => Math.round(Math.min(1.2, Math.max(0.8, 1 + 0.5 * (mean(r) - 1))) * 100) / 100);
}
export function demand(practice: Practice, book: PatientBook, today: ISODate, items: ItemEconomics[], route: (p: Provider) => Provider): DemandForecast {
  const sched = scheduleOf(practice); const counts = roomCounts(practice);
  const capacity: Record<Provider, number> = { doctor: practice.dentists * sched.doctorDays * sched.hoursPerDay, hygiene: practice.hygienists * sched.hygieneDays * sched.hoursPerDay, assistant: counts.spare * sched.doctorDays * sched.hoursPerDay };
  const minutes = (key: string) => items.find((i) => i.key === key)?.minutes ?? WORK.find((w) => w.key === key)!.minutes;
  const chairOf = (key: string) => route(WORK.find((w) => w.key === key)!.provider);
  const firstVisit = book.visits.reduce((m, v) => (v.date < m ? v.date : m), today); const historyWeeks = Math.min(104, Math.floor(daysBetween(firstVisit, today) / 7));
  const h = history(book, today, Math.max(1, Math.min(52, historyWeeks))); const rate = Object.fromEntries(WORK.map((w) => [w.key, pace(h[w.key]!)])); const season = seasonality(book, today);

  /* what is booked: a hygiene appointment is a cleaning; any other is the work scheduled on that patient's plan */
  const scheduled = new Map<string, string[]>(); for (const pl of book.plans) { if (pl.status !== 'scheduled') continue; const l = LEAD.get(pl.code); if (l) (scheduled.get(pl.patientId) ?? scheduled.set(pl.patientId, []).get(pl.patientId)!).push(l.key); }
  const adults = new Set(book.patients.filter((p) => daysBetween(p.dob, today) >= 18 * 365.25).map((p) => p.id));
  const booked: Record<string, number>[] = Array.from({ length: FORECAST_WEEKS }, () => ({})); const otherBooked = new Array<number>(FORECAST_WEEKS).fill(0); const seen = new Set<string>();
  for (const a of book.appointments) { const ahead = daysBetween(today, a.date); if (ahead < 0 || ahead >= FORECAST_WEEKS * 7) continue; const wk = Math.floor(ahead / 7); const b = booked[wk]!;
    if (isHygieneAppt(a.type)) { const key = adults.has(a.patientId) ? 'hygiene' : 'child'; b[key] = (b[key] ?? 0) + 1; continue; }
    const work = seen.has(a.patientId) ? undefined : scheduled.get(a.patientId); seen.add(a.patientId);
    if (work?.length) for (const key of work) b[key] = (b[key] ?? 0) + 1; else otherBooked[wk]! += 1; }
  /* cleanings coming due: six months after the last one, for patients with nothing booked */
  const lastClean = new Map<string, ISODate>(); for (const v of book.visits) if (v.codes.some((c) => c.code === 'D1110' || c.code === 'D1120' || c.code === 'D4910')) { const l = lastClean.get(v.patientId); if (!l || v.date > l) lastClean.set(v.patientId, v.date); }
  const hasAppt = new Set(book.appointments.filter((a) => a.date >= today).map((a) => a.patientId)); const due = new Array<number>(FORECAST_WEEKS).fill(0);
  for (const [id, l] of lastClean) { if (hasAppt.has(id)) continue; const ahead = daysBetween(today, addDays(l, 183)); if (ahead >= 0 && ahead < FORECAST_WEEKS * 7) due[Math.floor(ahead / 7)]! += 1; }

  /* week to week, a chair's hours swing: the band is one typical swing either side */
  const hoursBack = (p: Provider, hh: Record<string, number[]>, n: number) => Array.from({ length: n }, (_, wk) => sum(WORK.filter((w) => chairOf(w.key) === p).map((w) => (hh[w.key]![wk] ?? 0) * minutes(w.key) / 60)));
  const swing = (p: Provider) => { const x = hoursBack(p, h, Math.min(26, Math.max(1, Math.min(52, historyWeeks)))); const mu = mean(x); return Math.sqrt(mean(x.map((v) => (v - mu) ** 2))); };
  const sd: Record<Provider, number> = { doctor: swing('doctor'), hygiene: swing('hygiene'), assistant: swing('assistant') };

  const weeks: WeekDemand[] = Array.from({ length: FORECAST_WEEKS }, (_, wk) => {
    const start = addDays(today, wk * 7); const idx = season ? season[Number(addDays(start, 3).slice(5, 7)) - 1]! : 1;
    const it: WeekDemand['items'] = {}; const chairs = Object.fromEntries((['doctor', 'hygiene', 'assistant'] as Provider[]).map((p) => [p, { booked: 0, expected: 0, low: 0, high: 0, capacity: r1(capacity[p]) }])) as WeekDemand['chairs'];
    for (const w of WORK) { const b = booked[wk]![w.key] ?? 0; const e = Math.max(b, rate[w.key]! * idx); it[w.key] = { booked: r1(b), expected: r1(e) }; const c = chairs[chairOf(w.key)]; c.booked += b * minutes(w.key) / 60; c.expected += e * minutes(w.key) / 60; }
    chairs.doctor.booked += otherBooked[wk]!; chairs.doctor.expected = Math.max(chairs.doctor.expected, chairs.doctor.booked);
    for (const p of ['doctor', 'hygiene', 'assistant'] as Provider[]) { const c = chairs[p]; c.low = r1(Math.max(c.booked, c.expected - sd[p])); c.high = r1(c.expected + sd[p]); c.booked = r1(c.booked); c.expected = r1(c.expected); }
    return { week: wk, start, items: it, chairs, visits: Math.round(sum(Object.values(it).map((x) => x.expected))), recallDue: due[wk]! };
  });

  /* the check: stand eight weeks back, forecast those weeks from what was known then, and compare with what happened */
  const accuracy = {} as DemandForecast['accuracy'];
  if (historyWeeks >= BACKTEST_WEEKS + 26) {
    const then = addDays(today, -BACKTEST_WEEKS * 7); const before = history(book, then, 52); const after = history(book, today, BACKTEST_WEEKS);
    for (const p of ['doctor', 'hygiene', 'assistant'] as Provider[]) {
      const forecast = sum(WORK.filter((w) => chairOf(w.key) === p).map((w) => pace(before[w.key]!) * minutes(w.key) / 60)) * BACKTEST_WEEKS; const actual = sum(hoursBack(p, after, BACKTEST_WEEKS));
      accuracy[p] = { offPct: actual > 0 ? Math.round(((forecast - actual) / actual) * 100) : null, weeks: BACKTEST_WEEKS };
    }
  } else for (const p of ['doctor', 'hygiene', 'assistant'] as Provider[]) accuracy[p] = { offPct: null, weeks: 0 };

  return { weeks, rate: Object.fromEntries(Object.entries(rate).map(([k, v]) => [k, r1(v)])), season, historyWeeks, accuracy, method: [
    'Booked is what is on the schedule now: each hygiene appointment as a cleaning, each treatment appointment as the work scheduled on that patient’s plan.',
    'Expected is the pace of your own completed work: 60% the last 13 weeks and 40% the last 52. A week never reads below what is already booked.',
    season ? 'Each month is nudged by how that month has run against the months around it in your own history, at half weight and never more than a fifth.' : 'There is not yet two years of history, so no season is applied.',
    'The band is one typical week-to-week swing either side. Capacity is the staffed hours from the Profit plan.',
  ] };
}

/* ── supplies: when each runs out, when to order, and what each supplier is owed ── */
export type SupplyState = 'out' | 'now' | 'soon' | 'ok' | 'idle' | 'made';
export interface SupplyLine {
  id: string; name: string; where: RoomKind; unit: string; supplier: string; leadDays: number; onHand: number; par: number; packSize: number; packCost: number; madeToOrder: boolean; onOrder: SupplyItem['onOrder'] | null;
  perWeek: number; weekly: number[]; daysOfCover: number | null; runsOut: ISODate | null; orderBy: ISODate | null; state: SupplyState; why: string;
  orderPacks: number; orderUnits: number; orderCost: number; spend4: number; spend12: number;
  /** production that needs this supply in the days it would be missing if nothing is ordered today */
  atRisk: number; usedBy: string[];
  /** as entered, for the edit form */
  perVisit: number; uses: Record<string, number>;
}
export interface SupplierLine { name: string; leadDays: number; items: number; orderNow: { id: string; name: string; packs: number; cost: number }[]; orderNowCost: number; nextOrderBy: ISODate | null; spend4: number; spend12: number; monthly: { month: string; spend: number }[] }
export interface SupplyForecast { lines: SupplyLine[]; suppliers: SupplierLine[]; orderNowCost: number; spend4: number; spend12: number; atRisk: number }

export function supplies(floor: Floor, d: DemandForecast, items: ItemEconomics[], today: ISODate): SupplyForecast {
  const horizon = FORECAST_WEEKS * 7; const fee = (key: string) => items.find((i) => i.key === key)?.fee ?? 0;
  const lines = floor.supplies.map((s): SupplyLine => {
    const weekly = d.weeks.map((w) => sum(Object.entries(s.uses).map(([key, n]) => (w.items[key]?.expected ?? 0) * n)) + s.perVisit * w.visits);
    const perWeek = mean(weekly); const unitCost = s.packCost / Math.max(1, s.packSize); const usedBy = Object.keys(s.uses).filter((k) => WORK.some((w) => w.key === k));
    const spend = (n: number) => Math.round(sum(weekly.slice(0, n)) * unitCost);
    const base = { id: s.id, name: s.name, where: s.where, unit: s.unit, supplier: s.supplier, leadDays: s.leadDays, onHand: s.onHand, par: s.par, packSize: s.packSize, packCost: s.packCost, madeToOrder: !!s.madeToOrder, onOrder: s.onOrder ?? null,
      perWeek: r1(perWeek), weekly: weekly.map(r1), spend4: spend(4), spend12: spend(12), usedBy, perVisit: s.perVisit, uses: s.uses };
    if (s.madeToOrder) return { ...base, daysOfCover: null, runsOut: null, orderBy: null, state: 'made', why: `Made for each patient. About ${r1(sum(weekly.slice(0, 4)))} in the next four weeks; allow ${s.leadDays} days for each to come back.`, orderPacks: 0, orderUnits: 0, orderCost: 0, atRisk: 0 };
    if (perWeek <= 0) return { ...base, daysOfCover: null, runsOut: null, orderBy: null, state: 'idle', why: 'Nothing on the forecast uses it.', orderPacks: 0, orderUnits: 0, orderCost: 0, atRisk: 0 };
    /* the shelf, day by day: what is on hand, less each day's use, plus an order already on its way */
    const use = (day: number) => (weekly[Math.min(FORECAST_WEEKS - 1, Math.floor(day / 7))] ?? perWeek) / 7;
    const arrives = s.onOrder ? Math.max(0, daysBetween(today, s.onOrder.due)) : -1;
    let stock = s.onHand, runOut = -1, orderDay = -1; const level: number[] = [];
    for (let day = 0; day < horizon + s.leadDays; day++) { if (day === arrives) stock += s.onOrder!.qty; stock -= use(day); level.push(stock); if (runOut < 0 && stock <= 0) runOut = day; }
    /* order on the last day that still lets the delivery land before the shelf drops under its minimum */
    for (let day = 0; day < horizon; day++) { if ((level[day + s.leadDays] ?? 0) < s.par) { orderDay = day; break; } }
    const daysOfCover = runOut >= 0 ? runOut : null; const lateBy = runOut >= 0 && runOut < s.leadDays ? s.leadDays - runOut : 0;
    const state: SupplyState = s.onHand <= 0 && arrives < 0 ? 'out' : orderDay === 0 ? 'now' : orderDay > 0 && orderDay <= SOON_DAYS ? 'soon' : 'ok';
    /* enough for six weeks after it arrives, back up to the minimum, in whole packs */
    const at = Math.max(0, orderDay); const need = sum(Array.from({ length: ORDER_COVER_WEEKS * 7 }, (_, i) => use(at + s.leadDays + i))) + s.par - Math.max(0, level[at + s.leadDays - 1] ?? s.onHand);
    const orderPacks = orderDay >= 0 ? Math.max(1, Math.ceil(need / Math.max(1, s.packSize))) : 0;
    const atRisk = lateBy > 0 ? Math.round(sum(usedBy.map((k) => (d.weeks[Math.min(FORECAST_WEEKS - 1, Math.floor(runOut / 7))]!.items[k]?.expected ?? 0) / 7 * lateBy * fee(k)))) : 0;
    const why = state === 'out' ? `None on the shelf${s.onOrder ? '' : ' and none on order'}.`
      : lateBy > 0 ? `Runs out in about ${runOut} day${runOut === 1 ? '' : 's'}, and a delivery takes ${s.leadDays}. Order today${atRisk ? `: about $${atRisk.toLocaleString('en-US')} of work needs it in the gap` : ''}.`
      : state === 'now' ? `Order today so it arrives before the shelf drops under ${s.par}.` : state === 'soon' ? `Order by ${nice(addDays(today, orderDay), today)} so it arrives before the shelf drops under ${s.par}.`
      : daysOfCover !== null ? `Enough for about ${Math.round(daysOfCover / 7)} weeks.` : 'Enough for the next twelve weeks.';
    return { ...base, daysOfCover, runsOut: runOut >= 0 ? addDays(today, runOut) : null, orderBy: orderDay >= 0 ? addDays(today, orderDay) : null, state, why, orderPacks, orderUnits: orderPacks * s.packSize, orderCost: Math.round(orderPacks * s.packCost), atRisk };
  });
  const rank: Record<SupplyState, number> = { out: 0, now: 1, soon: 2, ok: 3, made: 4, idle: 5 };
  lines.sort((a, b) => rank[a.state] - rank[b.state] || (a.daysOfCover ?? 9999) - (b.daysOfCover ?? 9999) || a.name.localeCompare(b.name));
  /* by supplier: what to order today, the next date after that, and what the next three months will cost */
  const monthOf = (wk: number) => addDays(today, wk * 7 + 3).slice(0, 7);
  const suppliers = [...new Set(lines.map((l) => l.supplier))].map((name): SupplierLine => {
    const mine = lines.filter((l) => l.supplier === name); const now = mine.filter((l) => l.state === 'out' || l.state === 'now');
    const monthly = new Map<string, number>(); for (const l of mine) { const unit = l.packCost / Math.max(1, l.packSize); l.weekly.forEach((u, wk) => monthly.set(monthOf(wk), (monthly.get(monthOf(wk)) ?? 0) + u * unit)); }
    const later = mine.filter((l) => l.orderBy && l.state !== 'out' && l.state !== 'now').map((l) => l.orderBy!).sort()[0] ?? null;
    return { name, leadDays: Math.max(...mine.map((l) => l.leadDays)), items: mine.length, orderNow: now.map((l) => ({ id: l.id, name: l.name, packs: l.orderPacks, cost: l.orderCost })), orderNowCost: sum(now.map((l) => l.orderCost)), nextOrderBy: later,
      spend4: sum(mine.map((l) => l.spend4)), spend12: sum(mine.map((l) => l.spend12)), monthly: [...monthly].sort().slice(0, 3).map(([month, spend]) => ({ month, spend: Math.round(spend) })) };
  }).sort((a, b) => b.orderNowCost - a.orderNowCost || b.spend12 - a.spend12);
  return { lines, suppliers, orderNowCost: sum(suppliers.map((s) => s.orderNowCost)), spend4: sum(lines.map((l) => l.spend4)), spend12: sum(lines.map((l) => l.spend12)), atRisk: sum(lines.map((l) => l.atRisk)) };
}

/* ── machines: what depends on each, and when it is due a service ────────── */
export type MachineState = 'down' | 'overdue' | 'due' | 'ok';
export interface MachineLine { id: string; name: string; room: RoomKind; state: MachineState; why: string; nextService: ISODate | null; lastService: ISODate | null; serviceEveryMonths: number; note: string; uses: string[]; all: boolean; procedures4: number; production4: number; perWeek: number }
export function machines(floor: Floor, d: DemandForecast, items: ItemEconomics[], today: ISODate): MachineLine[] {
  const fee = (key: string) => items.find((i) => i.key === key)?.fee ?? 0;
  const out = floor.machines.map((m): MachineLine => {
    const keys = m.uses.includes('all') ? WORK.map((w) => w.key) : m.uses.filter((k) => WORK.some((w) => w.key === k)); const four = d.weeks.slice(0, 4);
    const procedures4 = sum(four.map((w) => sum(keys.map((k) => w.items[k]?.expected ?? 0)))); const production4 = sum(four.map((w) => sum(keys.map((k) => (w.items[k]?.expected ?? 0) * fee(k)))));
    const next = m.serviceEveryMonths > 0 && m.lastService ? addDays(m.lastService, Math.round(m.serviceEveryMonths * 30.4)) : null; const inDays = next ? daysBetween(today, next) : null;
    const state: MachineState = m.status === 'down' ? 'down' : inDays !== null && inDays < 0 ? 'overdue' : inDays !== null && inDays <= 30 ? 'due' : 'ok';
    const depends = `${Math.round(procedures4)} visits in the next four weeks depend on it (about $${Math.round(production4).toLocaleString('en-US')})`;
    const why = state === 'down' ? `Not working. ${depends}.` : state === 'overdue' ? `Its service was due ${nice(next!, today)}. ${depends}.` : state === 'due' ? `Service due ${nice(next!, today)}. ${depends}.` : next ? `Next service ${nice(next, today)}.` : 'No service schedule set.';
    return { id: m.id, name: m.name, room: m.room, state, why, nextService: next, lastService: m.lastService ?? null, serviceEveryMonths: m.serviceEveryMonths, note: m.note ?? '', uses: keys, all: m.uses.includes('all'), procedures4: Math.round(procedures4), production4: Math.round(production4), perWeek: r1(procedures4 / 4) };
  });
  const rank: Record<MachineState, number> = { down: 0, overdue: 1, due: 2, ok: 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || b.production4 - a.production4);
}

/* ── the map ─────────────────────────────────────────────────────────────── */
export interface RoomView { kind: RoomKind; name: string; icon: string; plain: string; count: number; chair: { pct: number; open: number; capacity: number; state: Chair['state']; staffed: string } | null; facts: string[]; machines: MachineLine[]; supplies: SupplyLine[]; attention: number; worst: 'bad' | 'warn' | 'ok' }
export interface FloorView { today: ISODate; sample: boolean; rooms: RoomView[]; demand: DemandForecast; supply: SupplyForecast; machines: MachineLine[]; headline: string; workNames: Record<string, string> }
export function floorView(practice: Practice, book: PatientBook, today: ISODate, items: ItemEconomics[], chairList: Chair[], lists: { toCall: number; newPatientWaitDays: number }): FloorView {
  /* work with no room of its own goes to the dentist's, as in the Profit plan */
  const rc = roomCounts(practice); const route = (p: Provider): Provider => ((p === 'hygiene' && practice.hygienists === 0) || (p === 'assistant' && rc.spare === 0) ? 'doctor' : p);
  const floor = floorOf(practice, today); const d = demand(practice, book, today, items, route); const sup = supplies(floor, d, items, today); const mach = machines(floor, d, items, today); const counts = roomCounts(practice);
  const week = d.weeks[0]!; const next7 = book.appointments.filter((a) => a.date >= today && a.date < addDays(today, 7)).length; const four = d.weeks.slice(0, 4);
  const labCases = sum(sup.lines.filter((l) => l.madeToOrder).map((l) => sum(l.weekly.slice(0, 4)))); const loads = Math.max(1, Math.ceil(week.visits / Math.max(1, scheduleOf(practice).doctorDays) / 8));
  const rooms = ROOM_KINDS.filter((k) => counts[k.key] > 0).map((k): RoomView => {
    const p = CHAIR_OF[k.key]; const c = p && chairList.find((x) => x.provider === p); const ms = mach.filter((m) => m.room === k.key); const ss = sup.lines.filter((l) => l.where === k.key);
    const bad = ms.filter((m) => m.state === 'down').length + ss.filter((l) => l.state === 'out' || l.state === 'now').length; const warn = ms.filter((m) => m.state === 'overdue' || m.state === 'due').length + ss.filter((l) => l.state === 'soon').length;
    const hours = p ? r1(sum(four.map((w) => w.chairs[p].expected))) : 0;
    const facts = k.key === 'front' ? [`${next7} appointment${next7 === 1 ? '' : 's'} to confirm in the next seven days`, `${lists.toCall.toLocaleString('en-US')} follow-up${lists.toCall === 1 ? '' : 's'} waiting on the patient lists`, `A new patient waits ${lists.newPatientWaitDays} day${lists.newPatientWaitDays === 1 ? '' : 's'} for a first visit`]
      : p ? [c ? `${c.pct}% booked for the next four weeks, ${c.open} hours open` : 'Not staffed', `About ${hours} hours of work expected in those weeks`]
      : k.key === 'lab' ? [`About ${Math.round(labCases)} cases go out to the lab in the next four weeks`]
      : k.key === 'steri' ? [`About ${week.visits} visits this week: around ${loads} instrument load${loads === 1 ? '' : 's'} a day`, `${sup.lines.filter((l) => l.where === 'steri').length} everyday supplies kept here`]
      : [`${ms.reduce((t, m) => t + m.procedures4, 0)} visits in the next four weeks use the equipment here`];
    return { kind: k.key, name: counts[k.key] > 1 && k.key !== 'doctor' && k.key !== 'hygiene' ? k.name : k.name, icon: k.icon, plain: k.plain, count: counts[k.key], chair: c ? { pct: c.pct, open: c.open, capacity: c.capacity, state: c.state, staffed: c.staffed } : null, facts, machines: ms, supplies: ss, attention: bad + warn, worst: bad ? 'bad' : warn ? 'warn' : 'ok' };
  });
  const now = sup.lines.filter((l) => l.state === 'out' || l.state === 'now').length; const svc = mach.filter((m) => m.state !== 'ok').length;
  const full = (['hygiene', 'doctor'] as Provider[]).map((p) => ({ p, wk: d.weeks.find((w) => w.chairs[p].capacity > 0 && w.chairs[p].expected > w.chairs[p].capacity) })).find((x) => x.wk);
  const headline = [now ? `${now} suppl${now === 1 ? 'y needs' : 'ies need'} ordering today (about $${sup.orderNowCost.toLocaleString('en-US')})` : 'Nothing needs ordering today', svc ? `${svc} machine${svc === 1 ? ' needs' : 's need'} attention` : 'every machine is in service',
    full ? `the ${full.p === 'hygiene' ? 'hygiene' : 'dentist’s'} chairs are expected to be over their staffed hours the week of ${nice(full.wk!.start, today)}` : 'no chair is expected to run over its staffed hours in the next twelve weeks'].join('; ') + '.';
  return { today, sample: !!floor.sample, rooms, demand: d, supply: sup, machines: mach, headline, workNames: Object.fromEntries(WORK.map((w) => [w.key, w.name])) };
}
/** the floor in a few lines for an AI model and for assistants: counts and dollars only */
export function floorBrief(v: FloorView): string {
  const s = v.supply; const w = v.demand.weeks;
  return ['THE FLOOR (rooms, machines, supplies; next twelve weeks): ' + v.headline,
    'Chair hours expected, next 4 weeks vs staffed: ' + (['doctor', 'hygiene', 'assistant'] as Provider[]).filter((p) => w[0]!.chairs[p].capacity > 0).map((p) => `${p === 'assistant' ? 'spare room' : p} ${Math.round(sum(w.slice(0, 4).map((x) => x.chairs[p].expected)))} of ${Math.round(w[0]!.chairs[p].capacity * 4)}`).join(', ') + '.',
    'Order today: ' + (s.lines.filter((l) => l.state === 'out' || l.state === 'now').map((l) => `${l.name} (${l.orderPacks} pack${l.orderPacks === 1 ? '' : 's'} from ${l.supplier}, $${l.orderCost})`).join('; ') || 'nothing') + '.',
    'Suppliers, next 12 weeks: ' + s.suppliers.map((x) => `${x.name} about $${x.spend12.toLocaleString('en-US')}`).join('; ') + '.',
    'Machines needing attention: ' + (v.machines.filter((m) => m.state !== 'ok').map((m) => `${m.name} (${m.state})`).join('; ') || 'none') + '.'].join('\n');
}
