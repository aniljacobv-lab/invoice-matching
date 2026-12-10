// The revenue-per-patient engine: reads the practice's own booking and treatment history and
// says, in dollars, where the next revenue is and which patients to call first.
//
// Deterministic and local. Patient records never leave this process: an AI model is only ever
// given the counts and totals from aggregateForAI().
import type { PatientBook, Patient, Practice, Opportunity, OutreachTarget, RevenueMetrics, ISODate } from '../types.js';
import { CODES, HYGIENE_CODES, codeName, serviceByKey } from './services.js';

const DAY = 864e5;
const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const ageOn = (dob: ISODate, today: ISODate) => Math.floor(daysBetween(dob, today) / 365.25);
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const MEMBERSHIP_FEE = 399;
/** the share expected to book recommended treatment after a follow-up: more when benefits are about to reset */
export const RATE_BENEFITS = 0.35, RATE_TREATMENT = 0.3;
const hasBenefitNow = (p: Patient, today: ISODate) => Number(today.slice(5, 7)) >= 10 && !!p.insurance && (p.benefitRemaining ?? 0) >= 250;
/** recommended treatment that was never booked, one row per item, for the patients the 'benefits' and 'treatment' lists hold */
export function openPlanItems(book: PatientBook, today: ISODate): { patientId: string; code: string; fee: number; rate: number; group: 'benefits' | 'treatment' }[] {
  const byId = new Map(book.patients.map((p) => [p.id, p]));
  return book.plans.flatMap((pl) => { const p = byId.get(pl.patientId); if (!p || p.doNotContact || pl.status !== 'proposed' || daysBetween(pl.proposedOn, today) < 14) return [];
    const ben = hasBenefitNow(p, today); return [{ patientId: pl.patientId, code: pl.code, fee: pl.fee, rate: ben ? RATE_BENEFITS : RATE_TREATMENT, group: ben ? 'benefits' as const : 'treatment' as const }]; });
}

interface PatientView { p: Patient; age: number; lastVisit: ISODate | null; lastHygiene: ISODate | null; hygiene24: number; codes: Set<string>; codeDates: Map<string, ISODate>; crownCount: number; hasFuture: boolean; spend12: number }

function views(book: PatientBook, today: ISODate): PatientView[] {
  const byId = new Map<string, PatientView>();
  for (const p of book.patients) byId.set(p.id, { p, age: ageOn(p.dob, today), lastVisit: null, lastHygiene: null, hygiene24: 0, codes: new Set(), codeDates: new Map(), crownCount: 0, hasFuture: false, spend12: 0 });
  for (const v of book.visits) {
    const x = byId.get(v.patientId); if (!x || v.date > today) continue;
    if (!x.lastVisit || v.date > x.lastVisit) x.lastVisit = v.date;
    const since = daysBetween(v.date, today);
    let hygiene = false;
    for (const c of v.codes) {
      x.codes.add(c.code); const had = x.codeDates.get(c.code); if (!had || v.date > had) x.codeDates.set(c.code, v.date);
      if (c.code === 'D2740') x.crownCount++;
      if (HYGIENE_CODES.includes(c.code)) hygiene = true;
      if (since <= 365) x.spend12 += c.fee;
    }
    if (hygiene) { if (!x.lastHygiene || v.date > x.lastHygiene) x.lastHygiene = v.date; if (since <= 730) x.hygiene24++; }
  }
  for (const a of book.appointments) if (a.date >= today) { const x = byId.get(a.patientId); if (x) x.hasFuture = true; }
  return [...byId.values()];
}
const isActive = (x: PatientView, today: ISODate) => !!x.lastVisit && daysBetween(x.lastVisit, today) <= 548;

export function metrics(book: PatientBook, today: ISODate): RevenueMetrics {
  const vs = views(book, today); const active = vs.filter((x) => isActive(x, today));
  const seen12 = vs.filter((x) => x.lastVisit && daysBetween(x.lastVisit, today) <= 365);
  const production12 = vs.reduce((s, x) => s + x.spend12, 0);
  const current = active.filter((x) => x.hasFuture || (x.lastHygiene && daysBetween(x.lastHygiene, today) <= 210));
  const presented = book.plans.filter((pl) => daysBetween(pl.proposedOn, today) <= 365);
  const accepted = presented.filter((pl) => pl.status === 'completed' || pl.status === 'scheduled');
  const sum = (a: { fee: number }[]) => a.reduce((s, x) => s + x.fee, 0);
  const firstVisit = new Map<string, ISODate>();
  for (const v of book.visits) { const f = firstVisit.get(v.patientId); if (!f || v.date < f) firstVisit.set(v.patientId, v.date); }
  const proc = new Map<string, { count: number; revenue: number }>();
  for (const v of book.visits) if (v.date <= today && daysBetween(v.date, today) <= 365) for (const c of v.codes) { const e = proc.get(c.code) ?? { count: 0, revenue: 0 }; e.count++; e.revenue += c.fee; proc.set(c.code, e); }
  return { activePatients: active.length, seenLast12: seen12.length, production12: Math.round(production12), revenuePerPatient: seen12.length ? Math.round(production12 / seen12.length) : 0,
    recallCurrentPct: active.length ? Math.round((current.length / active.length) * 100) : 0, acceptancePct: sum(presented) ? Math.round((sum(accepted) / sum(presented)) * 100) : 0,
    newPatients90: [...firstVisit.values()].filter((d) => d <= today && daysBetween(d, today) <= 90).length,
    topProcedures: [...proc.entries()].map(([code, e]) => ({ code, name: codeName(code), count: e.count, revenue: e.revenue })).sort((a, b) => b.revenue - a.revenue).slice(0, 8) };
}

interface Rule { key: string; title: string; plain: (n: number, expected: number) => string; rate: number; assumption: string; effort: Opportunity['effort']; action: string; channel: OutreachTarget['channel'];
  pick: (x: PatientView) => { value: number; reason: string } | null; message: (x: PatientView, reason: string, value: number) => string }

function rules(book: PatientBook, practice: Practice, today: ISODate): Rule[] {
  const yearEnd = `December 31`;
  const fee = (code: string, fallback: number) => { const f = book.visits.flatMap((v) => v.codes).filter((c) => c.code === code).map((c) => c.fee); return f.length ? f.reduce((a, b) => a + b, 0) / f.length : fallback; };
  const hygieneVisit = fee('D0120', 65) + fee('D1110', 125) + fee('D0274', 80) / 2;
  const openPlans = new Map<string, { fee: number; names: string[] }>();
  for (const pl of book.plans) if (pl.status === 'proposed' && daysBetween(pl.proposedOn, today) >= 14) { const e = openPlans.get(pl.patientId) ?? { fee: 0, names: [] }; e.fee += pl.fee; e.names.push(codeName(pl.code).toLowerCase()); openPlans.set(pl.patientId, e); }
  const hasBenefit = (x: PatientView) => hasBenefitNow(x.p, today);
  const sign = `${practice.name}, ${practice.phone}`;
  return [
    { key: 'benefits', title: 'Insurance benefits about to expire', rate: RATE_BENEFITS, effort: 'low', channel: 'text',
      plain: (n, e) => `${n} insured patients have treatment waiting and benefits that reset on January 1. A reminder this week is worth about ${money(e)}.`,
      assumption: 'Assumes about 1 in 3 book before year end when reminded of the benefit they would lose.', action: 'Text these patients this week. December chair time is limited.',
      pick: (x) => { const pl = openPlans.get(x.p.id); if (!pl || !hasBenefit(x)) return null; return { value: pl.fee, reason: `${money(x.p.benefitRemaining ?? 0)} of ${x.p.insurance} benefits left this year; ${pl.names.join(' and ')} not yet booked` }; },
      message: (x) => `Hi ${x.p.firstName}, it's ${practice.name}. You still have about ${money(x.p.benefitRemaining ?? 0)} in dental benefits that reset on ${yearEnd}. We can fit in the treatment ${practice.doctor} recommended before then. Reply YES and we'll find a time, or call ${practice.phone}.` },
    { key: 'treatment', title: 'Treatment recommended but never booked', rate: RATE_TREATMENT, effort: 'low', channel: 'text',
      plain: (n, e) => `${n} patients were told they need treatment and have not booked it. Following up personally is worth about ${money(e)}.`,
      assumption: 'Assumes 3 in 10 say yes after a personal follow-up.', action: 'Have one team member call five of these patients each morning.',
      pick: (x) => { const pl = openPlans.get(x.p.id); if (!pl || hasBenefit(x)) return null; return { value: pl.fee, reason: `${pl.names.join(' and ')} recommended, not yet booked` }; },
      message: (x) => `Hi ${x.p.firstName}, it's ${practice.name}. ${practice.doctor} wanted us to check in about the treatment we talked about at your last visit. Any questions about timing or cost? We're happy to help. ${practice.phone}` },
    { key: 'recall', title: 'Overdue for a cleaning', rate: 0.4, effort: 'low', channel: 'text',
      plain: (n, e) => `${n} patients are more than seven months past their last cleaning with nothing booked. Bringing them back is worth about ${money(e)}.`,
      assumption: 'Assumes 4 in 10 rebook after a friendly text and one follow-up call.', action: 'Send the text today, then call anyone who has not replied by Friday.',
      pick: (x) => { if (!x.lastHygiene || x.hasFuture) return null; const d = daysBetween(x.lastHygiene, today); if (d < 215 || d > 548) return null; return { value: hygieneVisit, reason: `last cleaning ${Math.round(d / 30)} months ago, nothing booked` }; },
      message: (x) => `Hi ${x.p.firstName}, it's ${practice.name}. It's been a little while since your last cleaning and we'd love to see you. Reply YES and we'll send a few times, or book at ${practice.bookingUrl || practice.website}.` },
    { key: 'lapsed', title: 'Patients who drifted away', rate: 0.15, effort: 'medium', channel: 'email',
      plain: (n, e) => `${n} patients have not been in for 18 months or more. A "we miss you" note is worth about ${money(e)}.`,
      assumption: 'Assumes 15 in 100 return after a personal note with an easy way to book.', action: 'Send one warm email, signed by the doctor, with a direct booking link.',
      pick: (x) => { if (!x.lastVisit || x.hasFuture) return null; const d = daysBetween(x.lastVisit, today); if (d <= 548 || d > 1100) return null; return { value: hygieneVisit + 110, reason: `last visit ${Math.round(d / 30)} months ago` }; },
      message: (x) => `Subject: We miss you, ${x.p.firstName}\n\nHi ${x.p.firstName},\n\nIt has been a while since we saw you at ${practice.name}, and I wanted to reach out personally. Life gets busy, and there is no judgement here. If you would like to get back on track, we will make it easy: ${practice.bookingUrl || practice.website}\n\nWarmly,\n${practice.doctor}\n${sign}` },
    { key: 'sealants', title: 'Children without sealants', rate: 0.35, effort: 'low', channel: 'text',
      plain: (n, e) => `${n} children aged 6 to 14 have no sealants on record. Offering them at the next cleaning is worth about ${money(e)}.`,
      assumption: 'Assumes about 1 in 3 parents say yes when it is offered at the visit.', action: 'Flag these charts so the hygienist offers sealants at the next cleaning.',
      pick: (x) => (x.age >= 6 && x.age <= 14 && !x.codes.has('D1351') && isActive(x, today) ? { value: fee('D1351', 60) * 4, reason: `age ${x.age}, no sealants on record` } : null),
      message: (x) => `Hi, it's ${practice.name}. At ${x.p.firstName}'s next cleaning we can add sealants, a quick coating that protects back teeth from cavities. Many plans cover them for children. Want us to add it? ${practice.phone}` },
    { key: 'nightguard', title: 'Likely grinders without a night guard', rate: 0.15, effort: 'medium', channel: 'text',
      plain: (n, e) => `${n} adults have had two or more crowns, or a crown and a root canal, and no night guard. Screening them for grinding is worth about ${money(e)}.`,
      assumption: 'Assumes 15 in 100 need and accept a guard once screened. This is a prompt to look, not a diagnosis.', action: 'Add a grinding check to these patients’ next exam.',
      pick: (x) => (x.age >= 18 && !x.codes.has('D9944') && isActive(x, today) && (x.crownCount >= 2 || (x.crownCount >= 1 && x.codes.has('D3330'))) ? { value: fee('D9944', 520), reason: `${x.crownCount} crown${x.crownCount === 1 ? '' : 's'}${x.codes.has('D3330') ? ' and a root canal' : ''}, no night guard` } : null),
      message: (x) => `Hi ${x.p.firstName}, it's ${practice.name}. At your next visit ${practice.doctor} would like to check for signs of night-time grinding, which can wear down crowns and fillings. It only takes a minute. See you soon!` },
    { key: 'implant', title: 'A missing tooth that was never replaced', rate: 0.1, effort: 'high', channel: 'email',
      plain: (n, e) => `${n} adults had a tooth removed and nothing placed since. An implant conversation is worth about ${money(e)}.`,
      assumption: 'Assumes 1 in 10 go ahead after a consult. Not every patient is a candidate.', action: practice.services.includes('implants') ? 'Invite them to a no-cost implant consult.' : 'You do not place implants: agree a referral arrangement with a local surgeon and restore the crown yourself.',
      pick: (x) => { const d = x.codeDates.get('D7140'); return x.age >= 21 && d && daysBetween(d, today) >= 90 && !x.codes.has('D6010') && isActive(x, today) ? { value: serviceByKey('implants')!.typicalFee, reason: `extraction ${Math.round(daysBetween(d, today) / 30)} months ago, no replacement on record` } : null; },
      message: (x) => `Subject: Options for your missing tooth\n\nHi ${x.p.firstName},\n\nWhen a tooth is removed, the teeth beside it can slowly shift and the bone underneath can shrink. There are good options for replacing it, and ${practice.doctor} would be glad to walk you through them at a short consultation, with no obligation.\n\nBook here: ${practice.bookingUrl || practice.website}\n\n${sign}` },
    { key: 'whitening', title: 'Loyal patients who have never whitened', rate: 0.08, effort: 'low', channel: 'email',
      plain: (n, e) => `${n} regular adult patients have never had whitening. A simple offer at checkout is worth about ${money(e)}.`,
      assumption: 'Assumes 8 in 100 take it up when offered after a cleaning.', action: 'Train the front desk to mention it at checkout and put a small sign at the counter.',
      pick: (x) => (practice.services.includes('whitening') && x.age >= 18 && x.age <= 65 && x.hygiene24 >= 2 && !x.codes.has('D9972') && isActive(x, today) ? { value: fee('D9972', 450), reason: `${x.hygiene24} cleanings in two years, never whitened` } : null),
      message: (x) => `Subject: A little something for your smile\n\nHi ${x.p.firstName},\n\nYou take great care of your teeth, and right after a cleaning is the best time to whiten. If you have ever been curious, ask us at your next visit and we will tell you honestly what result to expect.\n\n${sign}` },
    { key: 'membership', title: 'Uninsured patients not on your membership plan', rate: 0.2, effort: 'medium', channel: 'email',
      plain: (n, e) => `${n} active patients have no insurance and are not on a membership plan. Signing them up is worth about ${money(e)} a year in predictable income.`,
      assumption: `Assumes 1 in 5 join at ${money(MEMBERSHIP_FEE)} a year. Members also accept more treatment, which is not counted here.`, action: practice.features.includes('membership') ? 'Offer the plan at checkout to every uninsured patient.' : 'You have no membership plan yet. Setting one up is the first step.',
      pick: (x) => (!x.p.insurance && !x.p.memberPlan && isActive(x, today) ? { value: MEMBERSHIP_FEE, reason: 'no insurance, not a member' } : null),
      message: (x) => `Subject: Dental care without insurance, made simple\n\nHi ${x.p.firstName},\n\nOur membership plan covers your checkups, cleanings and X-rays for one yearly fee, and takes a percentage off any other treatment. No claim forms and no waiting periods. Ask us at your next visit or call ${practice.phone}.\n\n${sign}` },
  ];
}

export function opportunities(book: PatientBook, practice: Practice, today: ISODate, contacted: Record<string, string> = {}, maxTargets = 25): Opportunity[] {
  const vs = views(book, today).filter((x) => !x.p.doNotContact);
  const out: Opportunity[] = [];
  for (const r of rules(book, practice, today)) {
    const hits = vs.map((x) => ({ x, hit: r.pick(x) })).filter((h): h is { x: PatientView; hit: { value: number; reason: string } } => !!h.hit).sort((a, b) => b.hit.value - a.hit.value);
    if (!hits.length) continue;
    const potential = hits.reduce((s, h) => s + h.hit.value, 0); const expected = Math.round(potential * r.rate);
    out.push({ key: r.key, title: r.title, plain: r.plain(hits.length, expected), patients: hits.length, potential: Math.round(potential), expected, assumption: r.assumption, effort: r.effort, action: r.action,
      targets: hits.slice(0, maxTargets).map(({ x, hit }) => ({ patientId: x.p.id, name: `${x.p.firstName} ${x.p.lastName}`, reason: hit.reason, value: Math.round(hit.value), channel: r.channel, message: r.message(x, hit.reason, hit.value), contacted: !!contacted[`${r.key}:${x.p.id}`] })) });
  }
  return out.sort((a, b) => b.expected - a.expected);
}

/** what an AI model may be told about the patient book: counts and totals, never a person */
export function aggregateForAI(book: PatientBook, practice: Practice, today: ISODate): string {
  const m = metrics(book, today); const ops = opportunities(book, practice, today, {}, 0);
  return `PRACTICE NUMBERS (aggregates only): ${m.activePatients} active patients; ${money(m.revenuePerPatient)} revenue per patient seen in the last 12 months; ${m.recallCurrentPct}% current on cleanings; ${m.acceptancePct}% of recommended treatment accepted; ${m.newPatients90} new patients in 90 days. ` +
    `Top procedures by revenue: ${m.topProcedures.slice(0, 5).map((p) => `${p.name} (${p.count})`).join(', ')}. Open opportunities: ${ops.map((o) => `${o.title}: ${o.patients} patients, about ${money(o.expected)}`).join('; ')}.`;
}
export { CODES };

/* ── month by month ──────────────────────────────────────────────────────── */
export interface TrendMonth { month: string; production: number; visits: number; patients: number; newPatients: number }
/** the first day of the month `back` months before the month of `today` */
export const monthStart = (today: ISODate, back: number): ISODate => { const d = new Date(today.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };
/** production, visits, patients seen and new patients for each of the last `months` months. The BigQuery warehouse
    answers the same question with one query (lib/warehouse.ts trendSql): the two are set side by side. */
export function trends(book: PatientBook, today: ISODate, months = 12): TrendMonth[] {
  const from = monthStart(today, months - 1); const by = new Map<string, { production: number; visits: Set<string>; patients: Set<string>; newPatients: number }>();
  for (let i = months - 1; i >= 0; i--) by.set(monthStart(today, i).slice(0, 7), { production: 0, visits: new Set(), patients: new Set(), newPatients: 0 });
  const first = new Map<string, ISODate>();
  for (const v of book.visits) {
    if (v.date > today) continue;
    const f = first.get(v.patientId); if (!f || v.date < f) first.set(v.patientId, v.date);
    if (v.date < from) continue; const m = by.get(v.date.slice(0, 7)); if (!m) continue;
    m.production += v.codes.reduce((s, c) => s + c.fee, 0); m.visits.add(v.patientId + '|' + v.date); m.patients.add(v.patientId);
  }
  for (const f of first.values()) if (f >= from) { const m = by.get(f.slice(0, 7)); if (m) m.newPatients++; }
  return [...by.entries()].map(([month, m]) => ({ month, production: Math.round(m.production * 100) / 100, visits: m.visits.size, patients: m.patients.size, newPatients: m.newPatients }));
}
