// The Profit Plan: where the next open chair-hour, and the next dollar, should go.
//
// Analytics tools report what happened, messaging tools send campaigns, reputation tools collect
// reviews. None of them is asked the question a dentist actually has on a Monday: "I have this
// much open time, these patients waiting, this market and this team. What do I do first, what do
// I stop paying to promote, and do I hire?" This engine answers it from four things it already
// holds, set against each other:
//
//   1. open chair time    the appointment book for the next four weeks against the days each chair is staffed
//   2. profit per hour    what each kind of work leaves after lab, supplies and the pay of whoever is in the room
//   3. who is waiting     the patients on the Patients page lists, and the share who say yes
//   4. the market         what local patients want and how many nearby practices already offer it
//
// Deterministic and local: no AI, and nothing here leaves the server. Every figure it assumes
// rather than reads from the practice's own records is listed in `assumptions` and can be changed.
import type { Practice, PatientBook, Opportunity, ISODate } from '../types.js';
import type { DemandView } from './market.js';
import type { PayBenchmark } from './team.js';
import { openPlanItems } from './revenue.js';
import { FEES } from './demo.js';

export type Provider = 'doctor' | 'hygiene' | 'assistant';
export interface Schedule { doctorDays: number; hygieneDays: number; hoursPerDay: number }
export const DEFAULT_SCHEDULE: Schedule = { doctorDays: 4, hygieneDays: 4, hoursPerDay: 8 };
export const HORIZON_WEEKS = 4;
/** the dentist's time in each cleaning visit, for the exam */
export const EXAM_MINUTES = 10;
/** what an associate's day is costed at: a share of what they produce */
export const ASSOCIATE_SHARE = 0.3;
const FULL_AT = 90, TIGHT_AT = 75;

/** a kind of work, with a starting point for how long it holds a chair and what it costs in lab fees and supplies.
    The minutes and the cost share are planning figures to be replaced with the practice's own (practice.economics). */
export interface WorkItem { key: string; name: string; plain: string; service: string; provider: Provider; parts: { code: string; qty: number }[]; minutes: number; costPct: number }
export const WORK: WorkItem[] = [
  { key: 'hygiene', name: 'Cleaning and exam', plain: 'cleanings', service: 'cleaning', provider: 'hygiene', parts: [{ code: 'D1110', qty: 1 }, { code: 'D0120', qty: 1 }, { code: 'D0274', qty: 0.5 }], minutes: 60, costPct: 0.06 },
  { key: 'child', name: "Child's cleaning and exam", plain: "children's cleanings", service: 'kids', provider: 'hygiene', parts: [{ code: 'D1120', qty: 1 }, { code: 'D0120', qty: 1 }, { code: 'D1206', qty: 1 }], minutes: 40, costPct: 0.06 },
  { key: 'perio', name: 'Gum maintenance visit', plain: 'gum maintenance visits', service: 'perio', provider: 'hygiene', parts: [{ code: 'D4910', qty: 1 }], minutes: 60, costPct: 0.06 },
  { key: 'deep', name: 'Deep cleaning (one quadrant)', plain: 'deep cleanings', service: 'perio', provider: 'hygiene', parts: [{ code: 'D4341', qty: 1 }], minutes: 45, costPct: 0.08 },
  { key: 'sealants', name: 'Sealants (four teeth)', plain: 'sealants', service: 'kids', provider: 'hygiene', parts: [{ code: 'D1351', qty: 4 }], minutes: 30, costPct: 0.08 },
  { key: 'filling', name: 'Tooth-colored filling', plain: 'fillings', service: 'crowns', provider: 'doctor', parts: [{ code: 'D2391', qty: 1 }], minutes: 40, costPct: 0.1 },
  { key: 'crown', name: 'Crown', plain: 'crowns', service: 'crowns', provider: 'doctor', parts: [{ code: 'D2740', qty: 1 }], minutes: 90, costPct: 0.2 },
  { key: 'rootcanal', name: 'Root canal', plain: 'root canals', service: 'rootcanal', provider: 'doctor', parts: [{ code: 'D3330', qty: 1 }], minutes: 90, costPct: 0.1 },
  { key: 'implant', name: 'Implant placement', plain: 'implants', service: 'implants', provider: 'doctor', parts: [{ code: 'D6010', qty: 1 }], minutes: 90, costPct: 0.25 },
  { key: 'extraction', name: 'Extraction', plain: 'extractions', service: 'extractions', provider: 'doctor', parts: [{ code: 'D7140', qty: 1 }], minutes: 30, costPct: 0.06 },
  { key: 'aligners', name: 'Clear aligner case', plain: 'clear aligners', service: 'aligners', provider: 'doctor', parts: [{ code: 'D8090', qty: 1 }], minutes: 180, costPct: 0.4 },
  { key: 'nightguard', name: 'Night guard', plain: 'night guards', service: 'nightguard', provider: 'assistant', parts: [{ code: 'D9944', qty: 1 }], minutes: 30, costPct: 0.25 },
  { key: 'whitening', name: 'Whitening', plain: 'whitening', service: 'whitening', provider: 'assistant', parts: [{ code: 'D9972', qty: 1 }], minutes: 60, costPct: 0.15 },
];
const itemForCode = (code: string) => WORK.find((w) => w.parts.some((p) => p.code === code && w.parts[0]!.code === code)) ?? WORK.find((w) => w.parts.some((p) => p.code === code));
/** which list on the Patients page feeds which kind of work */
const POOL_ITEM: Record<string, string> = { recall: 'hygiene', lapsed: 'hygiene', sealants: 'sealants', nightguard: 'nightguard', implant: 'implant', whitening: 'whitening' };

const DAY = 864e5;
const addDays = (d: ISODate, n: number): ISODate => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const hrs = (n: number) => `${r1(n).toLocaleString('en-US')} hour${r1(n) === 1 ? '' : 's'}`;
const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const isHygieneAppt = (type: string) => /hyg|clean|recall|prophy|maint/i.test(type);

export const scheduleOf = (practice: Practice): Schedule => ({ ...DEFAULT_SCHEDULE, ...(practice.schedule ?? {}) });

/* ── what an hour in the chair earns ──────────────────────────────────────── */
export interface ItemEconomics { key: string; name: string; plain: string; service: string; provider: Provider; fee: number; feeFrom: 'your fees' | 'a typical fee'; minutes: number; costPct: number;
  direct: number; team: number; profit: number; perHour: number; productionPerHour: number; done12: number; edited: boolean }

export function economics(practice: Practice, book: PatientBook, today: ISODate, pay: PayBenchmark[]): ItemEconomics[] {
  const from24 = addDays(today, -730), from12 = addDays(today, -365);
  const fees = new Map<string, { sum: number; n: number }>(), done = new Map<string, number>();
  for (const v of book.visits) { if (v.date > today || v.date < from24) continue;
    for (const c of v.codes) { const f = fees.get(c.code) ?? { sum: 0, n: 0 }; f.sum += c.fee; f.n++; fees.set(c.code, f); if (v.date >= from12) done.set(c.code, (done.get(c.code) ?? 0) + 1); } }
  const hourly = (role: string) => pay.find((p) => p.role === role)?.hourly ?? 0;
  const rate: Record<Provider, number> = { hygiene: hourly('hygienist'), doctor: hourly('assistant'), assistant: hourly('assistant') };
  return WORK.map((w): ItemEconomics => {
    const own = w.parts.every((p) => fees.has(p.code));
    const fee = w.parts.reduce((s, p) => { const f = fees.get(p.code); return s + p.qty * (f ? f.sum / f.n : FEES[p.code] ?? 0); }, 0);
    const o = practice.economics?.[w.key]; const minutes = o?.minutes ?? w.minutes, costPct = o?.costPct ?? w.costPct;
    const direct = fee * costPct, team = rate[w.provider] * (minutes / 60), profit = fee - direct - team;
    return { key: w.key, name: w.name, plain: w.plain, service: w.service, provider: w.provider, fee: Math.round(fee), feeFrom: own ? 'your fees' : 'a typical fee', minutes, costPct, direct: Math.round(direct), team: Math.round(team),
      profit: Math.round(profit), perHour: Math.round(profit / (minutes / 60)), productionPerHour: Math.round(fee / (minutes / 60)), done12: Math.round((done.get(w.parts[0]!.code) ?? 0) / w.parts[0]!.qty), edited: !!o };
  });
}

/* ── open chair time ──────────────────────────────────────────────────────── */
export interface Chair { provider: Provider; label: string; staffed: string; capacity: number; booked: number; open: number; pct: number; state: 'open' | 'tight' | 'full'; appointments: number }

export function chairs(practice: Practice, book: PatientBook, today: ISODate, items: ItemEconomics[]): { chairs: Chair[]; route: (p: Provider) => Provider } {
  const s = scheduleOf(practice); const until = addDays(today, HORIZON_WEEKS * 7);
  const spare = Math.max(0, practice.operatories - practice.dentists * 2 - practice.hygienists);
  // work with no chair of its own goes to the dentist's: hygiene where there is no hygienist, assistant-led work where there is no spare room
  const route = (p: Provider): Provider => (p === 'hygiene' && practice.hygienists === 0) || (p === 'assistant' && spare === 0) ? 'doctor' : p;
  const cap: Record<Provider, number> = { doctor: practice.dentists * s.doctorDays * s.hoursPerDay * HORIZON_WEEKS, hygiene: practice.hygienists * s.hygieneDays * s.hoursPerDay * HORIZON_WEEKS, assistant: spare * s.doctorDays * s.hoursPerDay * HORIZON_WEEKS };
  const booked: Record<Provider, number> = { doctor: 0, hygiene: 0, assistant: 0 }, count: Record<Provider, number> = { doctor: 0, hygiene: 0, assistant: 0 };
  const scheduled = new Map<string, { provider: Provider; minutes: number }[]>();
  for (const pl of book.plans) { if (pl.status !== 'scheduled') continue; const w = itemForCode(pl.code); const it = w && items.find((i) => i.key === w.key); if (!it) continue;
    const qty = Math.max(1, Math.round(pl.fee / Math.max(1, it.fee))); (scheduled.get(pl.patientId) ?? scheduled.set(pl.patientId, []).get(pl.patientId)!).push({ provider: route(it.provider), minutes: qty * it.minutes }); }
  const seen = new Set<string>();
  for (const a of book.appointments) {
    if (a.date < today || a.date >= until) continue;
    if (isHygieneAppt(a.type)) { const p = route('hygiene'); booked[p] += 1; count[p]++; if (p !== 'doctor') booked.doctor += EXAM_MINUTES / 60; continue; }
    const work = seen.has(a.patientId) ? undefined : scheduled.get(a.patientId); seen.add(a.patientId);
    if (work?.length) { for (const w of work) booked[w.provider] += w.minutes / 60; count[work[0]!.provider]++; } else { booked.doctor += 1; count.doctor++; }
  }
  const label: Record<Provider, string> = { doctor: practice.dentists === 1 ? "The dentist's chair" : "The dentists' chairs", hygiene: practice.hygienists === 1 ? 'The hygiene chair' : 'The hygiene chairs', assistant: 'A spare room with an assistant' };
  const staffed: Record<Provider, string> = { doctor: `${plural(practice.dentists, 'dentist')}, ${plural(s.doctorDays, 'day')} a week, ${s.hoursPerDay} hours a day`, hygiene: `${plural(practice.hygienists, 'hygienist')}, ${plural(s.hygieneDays, 'day')} a week each, ${s.hoursPerDay} hours a day`,
    assistant: `${plural(spare, 'room')} not needed by a dentist or hygienist: whitening and night guards do not take their time` };
  const list = (['doctor', 'hygiene', 'assistant'] as Provider[]).filter((p) => cap[p] > 0).map((p): Chair => {
    const b = Math.min(cap[p], booked[p]); const pct = Math.round((b / cap[p]) * 100);
    return { provider: p, label: label[p], staffed: staffed[p], capacity: r1(cap[p]), booked: r1(b), open: r1(cap[p] - b), pct, state: pct >= FULL_AT ? 'full' : pct >= TIGHT_AT ? 'tight' : 'open', appointments: count[p] };
  });
  return { chairs: list, route };
}

/* ── the plan ─────────────────────────────────────────────────────────────── */
export interface PlanLine { key: string; item: string; name: string; source: string; link: string; patients: number; rate: number; cases: number; hours: number; production: number; profit: number; perHour: number;
  fitCases: number; fitHours: number; fitProfit: number; status: 'fits' | 'partly' | 'no room' }
export interface OutsideIdea { service: string; name: string; perHour: number; interest: number; trendPct: number; rivalsOffering: number; rivals: number; why: string }
export interface ChairPlan extends Chair { lines: PlanLine[]; wantedHours: number; unmetHours: number; leftoverHours: number; fitProfit: number; fitProduction: number; waitingProfit: number; outside: OutsideIdea[] }
export interface Signal { service: string; name: string; signal: 'push' | 'steady' | 'hold'; why: string; perHour: number }
export interface Staffing { provider: Provider; title: string; verdict: 'add' | 'soon' | 'fill first'; headline: string; lines: string[]; monthlyCost: number | null; monthlyProduction: number | null; monthlyProfit: number | null; weeksOfWork: number }
export interface Move { title: string; detail: string; value: number; link: string; tone: 'do' | 'stop' | 'hire' }
export interface Plan {
  today: ISODate; until: ISODate; horizonWeeks: number; schedule: Schedule; scheduleIsYours: boolean;
  headline: string; moves: Move[]; chairs: ChairPlan[]; economics: ItemEconomics[]; signals: Signal[]; staffing: Staffing[];
  noChair: { title: string; expected: number; link: string }[]; fitProfit: number; fitProduction: number; assumptions: string[];
}

export function buildPlan(practice: Practice, book: PatientBook, opps: Opportunity[], demand: DemandView, pay: PayBenchmark[], today: ISODate): Plan {
  const s = scheduleOf(practice); const items = economics(practice, book, today, pay); const byKey = new Map(items.map((i) => [i.key, i]));
  const { chairs: cs, route } = chairs(practice, book, today, items);
  const teamRate = (p: Provider) => pay.find((x) => x.role === (p === 'hygiene' ? 'hygienist' : 'assistant'))?.hourly ?? 0;

  /* who is waiting, as work: recommended treatment never booked (by kind of work), then the lists on the Patients page */
  const raw: Omit<PlanLine, 'fitCases' | 'fitHours' | 'fitProfit' | 'status'>[] = [];
  const open = new Map<string, { patients: Set<string>; units: number; cases: number; production: number; groups: Record<string, number> }>();
  for (const pl of openPlanItems(book, today)) { const w = itemForCode(pl.code); const it = w && byKey.get(w.key); if (!it) continue;
    const e = open.get(it.key) ?? open.set(it.key, { patients: new Set(), units: 0, cases: 0, production: 0, groups: {} }).get(it.key)!; const qty = Math.max(1, Math.round(pl.fee / Math.max(1, it.fee)));
    e.patients.add(pl.patientId); e.units += qty; e.cases += qty * pl.rate; e.production += pl.fee * pl.rate; e.groups[pl.group] = (e.groups[pl.group] ?? 0) + 1; }
  for (const [key, e] of open) { const it = byKey.get(key)!; const hours = e.cases * (it.minutes / 60); const profit = e.production * (1 - it.costPct) - teamRate(it.provider) * hours;
    raw.push({ key: `${key}:plan`, item: key, name: it.name, source: 'were told they need this and have not booked it', link: `patients/${(e.groups.benefits ?? 0) >= (e.groups.treatment ?? 0) ? 'benefits' : 'treatment'}`, patients: e.patients.size, rate: e.units ? e.cases / e.units : 0,
      cases: e.cases, hours, production: e.production, profit, perHour: hours ? profit / hours : 0 }); }
  const SOURCE: Record<string, string> = { recall: 'are overdue for a cleaning', lapsed: 'have not been in for 18 months or more', sealants: 'are children with no sealants on record', nightguard: 'show signs of grinding and have no night guard', implant: 'have a missing tooth that was never replaced', whitening: 'are regulars who have never whitened' };
  for (const o of opps) { const it = byKey.get(POOL_ITEM[o.key] ?? ''); if (!it || !o.potential) continue;
    if ((o.key === 'implant' || o.key === 'nightguard') && !practice.services.includes(it.service)) continue;   // work the practice refers out takes none of its chair time
    const rate = o.expected / o.potential, cases = o.patients * rate, hours = cases * (it.minutes / 60);
    raw.push({ key: `${it.key}:${o.key}`, item: it.key, name: it.name, source: SOURCE[o.key] ?? `are on the list "${o.title}"`, link: `patients/${o.key}`, patients: o.patients, rate, cases, hours, production: cases * it.fee, profit: cases * it.profit, perHour: it.perHour }); }

  /* the open time of each chair goes to the work that leaves the most per hour, until the time runs out */
  const plans = cs.map((c): ChairPlan => {
    let left = c.open; const mine = raw.filter((l) => route(byKey.get(l.item)!.provider) === c.provider).sort((a, b) => b.perHour - a.perHour);
    const lines = mine.map((l): PlanLine => { const fitHours = Math.max(0, Math.min(l.hours, left)); left -= fitHours; const share = l.hours ? fitHours / l.hours : 0;
      return { ...l, rate: Math.round(l.rate * 100) / 100, cases: r1(l.cases), hours: r1(l.hours), production: Math.round(l.production), profit: Math.round(l.profit), perHour: Math.round(l.perHour),
        fitCases: r1(l.cases * share), fitHours: r1(fitHours), fitProfit: Math.round(l.profit * share), status: share >= 0.999 ? 'fits' : share > 0.02 ? 'partly' : 'no room' }; });
    const wanted = mine.reduce((t, l) => t + l.hours, 0);
    return { ...c, lines, wantedHours: r1(wanted), unmetHours: r1(Math.max(0, wanted - c.open)), leftoverHours: r1(Math.max(0, c.open - wanted)), fitProfit: lines.reduce((t, l) => t + l.fitProfit, 0),
      fitProduction: Math.round(mine.reduce((t, l, i) => t + l.production * (l.hours ? lines[i]!.fitHours / l.hours : 0), 0)), waitingProfit: lines.reduce((t, l) => t + (l.profit - l.fitProfit), 0), outside: [] };
  });

  /* time still open after every waiting patient is seated is the only time worth paying to fill from outside */
  const offered = items.filter((i) => practice.services.includes(i.service));
  for (const c of plans) { if (c.leftoverHours < s.hoursPerDay) continue;
    const wanted = demand.rows.filter((r) => r.youOffer && r.verdict === 'promote');
    c.outside = (wanted.length ? wanted : demand.rows.filter((r) => r.youOffer)).flatMap((r) => { const it = offered.filter((i) => i.service === r.service && route(i.provider) === c.provider).sort((a, b) => b.perHour - a.perHour)[0]; return it ? [{ r, it }] : []; })
      .sort((a, b) => b.it.perHour * b.r.score - a.it.perHour * a.r.score).slice(0, 2)
      .map(({ r, it }): OutsideIdea => ({ service: r.service, name: r.name, perHour: it.perHour, interest: r.interest, trendPct: r.trendPct, rivalsOffering: r.rivalsOffering, rivals: r.rivals,
        why: `${it.name} leaves about ${money(it.perHour)} per chair-hour. Local interest is ${r.interest} out of 100${r.trendPct >= 10 ? `, up ${r.trendPct}% in a year` : ''}, and ${r.rivalsOffering} of ${r.rivals} nearby practices offer it.` })); }

  const are = (c: Chair) => (c.provider === 'doctor' && practice.dentists > 1) || (c.provider === 'hygiene' && practice.hygienists > 1);
  /* promote, hold or leave alone: one line per service the practice offers */
  const chairOf = (p: Provider) => plans.find((c) => c.provider === route(p));
  const seenService = new Set<string>();
  const signals = [...offered].sort((a, b) => b.perHour - a.perHour).flatMap((it): Signal[] => {
    if (seenService.has(it.service)) return []; seenService.add(it.service); const c = chairOf(it.provider); if (!c) return [];
    const name = demand.rows.find((r) => r.service === it.service)?.name ?? it.name;
    if (c.state === 'full' || (c.state === 'tight' && c.unmetHours > 0)) return [{ service: it.service, name, signal: 'hold', perHour: it.perHour, why: `${c.label} ${are(c) ? 'are' : 'is'} ${c.pct}% booked for the next four weeks${c.unmetHours > 0 ? `, and your own patients already need ${hrs(c.unmetHours)} more than you have` : ''}. Promoting this to new people only lengthens the wait.` }];
    if (c.outside.some((o) => o.service === it.service)) return [{ service: it.service, name, signal: 'push', perHour: it.perHour, why: `${hrs(c.leftoverHours)} would still be open after every waiting patient is seated, and this is among the best uses of them: about ${money(it.perHour)} per chair-hour.` }];
    return [{ service: it.service, name, signal: 'steady', perHour: it.perHour, why: c.leftoverHours < s.hoursPerDay ? 'Your own waiting patients can fill the open time. Contact them before paying to reach strangers.' : 'There is room, but other work leaves more per hour. Keep it visible without spending on it.' }];
  }).sort((a, b) => ['push', 'steady', 'hold'].indexOf(a.signal) - ['push', 'steady', 'hold'].indexOf(b.signal) || (a.signal === 'hold' ? a.perHour - b.perHour : b.perHour - a.perHour));

  /* hire, add a day, or fill what is there first */
  const monthHours = s.hoursPerDay * 52 / 12;
  const staffing = plans.filter((c) => c.provider !== 'assistant').map((c): Staffing => {
    const backlog = c.unmetHours >= 2 * s.hoursPerDay; const verdict: Staffing['verdict'] = (c.state === 'full' || (c.state === 'tight' && c.unmetHours >= 4 * s.hoursPerDay)) && backlog ? 'add' : c.state !== 'open' ? 'soon' : 'fill first';
    const weeks = r1(c.unmetHours / s.hoursPerDay);
    const mix = items.filter((i) => i.provider === c.provider && i.done12 > 0); const weight = mix.reduce((t, i) => t + i.done12 * i.minutes, 0) || 1;
    const pph = mix.reduce((t, i) => t + i.productionPerHour * i.done12 * i.minutes, 0) / weight, costPct = mix.reduce((t, i) => t + i.costPct * i.done12 * i.minutes, 0) / weight;
    const hygiene = c.provider === 'hygiene'; const hourly = teamRate(c.provider);
    const production = mix.length ? pph * monthHours : null;
    const cost = production == null || !hourly ? null : hygiene ? hourly * monthHours : production * ASSOCIATE_SHARE + hourly * monthHours;
    const profit = production != null && cost != null ? production * (1 - costPct) - cost : null;
    const what = hygiene ? 'hygiene day' : 'dentist day'; const booked = `${c.label} ${are(c) ? 'are' : 'is'} ${c.pct}% booked for the next four weeks`;
    const sums = production != null && cost != null && profit != null ? `One more ${what} a week costs about ${money(cost)} a month (${hygiene ? 'pay only, at the local planning figure' : `an associate at ${Math.round(ASSOCIATE_SHARE * 100)}% of what they produce, plus an assistant`}) and brings in about ${money(production)}: about ${money(profit)} a month after pay, lab and supplies, if the day is full.` : 'There is no pay figure or no history to cost this from yet.';
    if (verdict === 'add') return { provider: c.provider, title: hygiene ? 'Hygiene time' : 'Dentist time', verdict, headline: hygiene ? 'Add one hygiene day a week.' : 'Add a dentist day a week.', monthlyCost: cost && Math.round(cost), monthlyProduction: production && Math.round(production), monthlyProfit: profit && Math.round(profit), weeksOfWork: weeks,
      lines: [`${booked}, and the patients likely to say yes need ${hrs(c.unmetHours)} more than you have.`, sums, `Those waiting patients alone would fill that extra day for about ${plural(Math.round(weeks), 'week')}.`, hygiene ? 'It can be a new hire, or one more day for a hygienist you already have.' : 'It can be an associate, or one more day of your own.'] };
    if (verdict === 'soon') return { provider: c.provider, title: hygiene ? 'Hygiene time' : 'Dentist time', verdict, headline: hygiene ? 'Hygiene is getting tight. Start looking before it is urgent.' : 'Dentist time is getting tight. Plan the next step now.', monthlyCost: cost && Math.round(cost), monthlyProduction: production && Math.round(production), monthlyProfit: profit && Math.round(profit), weeksOfWork: weeks,
      lines: [`${booked}.`, c.unmetHours > 0 ? `Waiting patients need ${hrs(c.unmetHours)} more than you have.` : 'Everyone on your lists who is likely to say yes still fits.', sums] };
    return { provider: c.provider, title: hygiene ? 'Hygiene time' : 'Dentist time', verdict, headline: hygiene ? 'Do not add hygiene time yet.' : 'Do not add dentist time yet.', monthlyCost: null, monthlyProduction: null, monthlyProfit: null, weeksOfWork: 0,
      lines: [`${booked}: ${hrs(c.open)} are open.`, `Fill them first. The list above is worth about ${money(c.fitProfit)} and costs nothing but the calls.`] };
  });

  const membership = opps.find((o) => o.key === 'membership');
  const noChair = membership ? [{ title: membership.title, expected: membership.expected, link: 'patients/membership' }] : [];

  /* the three things to do, largest first */
  const moves: Move[] = [];
  for (const c of plans) for (const l of c.lines.filter((x) => x.fitProfit > 0)) {
    const it = byKey.get(l.item)!;
    moves.push({ tone: 'do', value: l.fitProfit, link: l.link, title: `Fill ${hrs(l.fitHours)} of ${c.provider === 'doctor' ? 'dentist' : c.provider === 'hygiene' ? 'hygiene' : 'spare-room'} time with ${it.plain}`,
      detail: `${plural(l.patients, 'patient')} ${l.source}. About ${Math.round(l.rate * 100)} in 100 say yes, which is ${r1(l.cases)} ${l.cases === 1 ? 'case' : 'cases'}${l.status === 'partly' ? `, and ${r1(l.fitCases)} fit in the time you have` : ''}: about ${money(l.fitProfit)} after lab, supplies and team pay.` });
  }
  moves.sort((a, b) => b.value - a.value); moves.splice(2);
  const add = staffing.find((x) => x.verdict === 'add');
  if (add) moves.push({ tone: 'hire', value: add.monthlyProfit ?? 0, link: 'team', title: add.headline.replace(/\.$/, ''), detail: add.lines.slice(0, 2).join(' ') });
  const held = signals.filter((x) => x.signal === 'hold');
  if (held.length) moves.push({ tone: 'stop', value: 0, link: 'create', title: `Stop promoting ${held.slice(0, 2).map((h) => h.name.toLowerCase()).join(' and ')} to new people for now`, detail: held[0]!.why });
  if (moves.length < 3) for (const c of plans) for (const o of c.outside) if (moves.length < 3) moves.push({ tone: 'do', value: 0, link: 'create', title: `Promote ${o.name.toLowerCase()} outside your patient list`, detail: `${hrs(c.leftoverHours)} of ${c.label.toLowerCase()} would still be open after every waiting patient is seated. ${o.why}` });

  const say = (c: ChairPlan) => { const who = c.provider === 'doctor' ? (practice.dentists === 1 ? "the dentist's chair" : "the dentists' chairs") : c.provider === 'hygiene' ? (practice.hygienists === 1 ? 'the hygiene chair' : 'the hygiene chairs') : 'your spare room';
    return c.state === 'full' ? `${who} ${are(c) ? 'are' : 'is'} full` : c.state === 'tight' ? `${who} ${are(c) ? 'are' : 'is'} nearly full (${hrs(c.open)} left)` : `${who} ${are(c) ? 'have' : 'has'} ${hrs(c.open)} open`; };
  const main = plans.filter((c) => c.provider !== 'assistant');
  const headline = main.length ? `In the next four weeks ${main.map(say).join(' and ')}.` : 'Tell the app how many dentists and hygienists you have to see your plan.';

  return { today, until: addDays(today, HORIZON_WEEKS * 7), horizonWeeks: HORIZON_WEEKS, schedule: s, scheduleIsYours: !!practice.schedule, headline, moves, chairs: plans, economics: [...items].sort((a, b) => b.perHour - a.perHour), signals, staffing, noChair,
    fitProfit: plans.reduce((t, c) => t + c.fitProfit, 0), fitProduction: plans.reduce((t, c) => t + c.fitProduction, 0),
    assumptions: [
      `Open time is your appointment book for the next four weeks, set against the days each chair is staffed. Appointments not in the book are not counted.`,
      `Each cleaning visit also takes ${EXAM_MINUTES} minutes of the dentist's time, for the exam. An appointment with no treatment plan behind it is counted as one hour.`,
      `How long each kind of work holds a chair, and what it costs in lab fees and supplies, start as planning figures and not from your records. Change them to yours: the order can move.`,
      `Team pay is the local planning figure from Team & pay: a hygienist in the hygiene chair, an assistant with the dentist. Rent, the front desk and the dentist's own pay are not taken off, so this is not your net profit.`,
      `The share of patients who say yes is the same one shown for each list on the Patients page.`,
      `A spare room is counted when you have more rooms than two for each dentist and one for each hygienist.`,
      `An extra dentist day is costed as an associate paid ${Math.round(ASSOCIATE_SHARE * 100)}% of what they produce. Between 28% and 35% is commonly quoted.`,
    ] };
}

/** the plan in two sentences, for an AI model writing the practice's marketing: counts and hours only, never a person */
export function planBrief(p: Plan): string {
  const chairsTxt = p.chairs.map((c) => `${c.label.toLowerCase()} ${c.pct}% booked (${c.open} hours open)`).join('; ');
  const by = (k: Signal['signal']) => p.signals.filter((x) => x.signal === k).map((x) => x.name).join(', ') || 'none';
  return `CAPACITY FOR THE NEXT FOUR WEEKS: ${chairsTxt}. Promote to new people: ${by('push')}. Do not promote to new people (no room to seat them): ${by('hold')}. Everything else: keep visible, do not push.`;
}
