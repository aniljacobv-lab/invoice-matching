// The practice's agents: seven seats that each watch one part of the practice and prepare, a Chief seat
// that every agent reports to, and one person who decides. It follows the Centauri agent of the P360
// platform (src/agent-core.js, agent-learning.js, autonomy-stages.js, decision-memory.js):
//
//   actions     every recommendation of every seat becomes an action with a deadline, a confidence, what it
//               is worth, the chair or goal it pulls on, and a guardrail verdict
//   rank        one list for the whole practice: value, urgency, confidence, the dentist's priorities, and
//               what the dentist has done with that seat's suggestions before. The reason is printed.
//   conflicts   two seats pulling the same chair in opposite directions are set against each other
//   learn       approved, changed, not-now and done are kept; a seat the dentist keeps declining ranks
//               lower and nothing of its is put on the list unasked
//   precedents  what this practice did before with the same suggestion, and what came of it. A suggestion
//               that repeats something that did not work is never handled unasked.
//   stages      how much each seat does on its own: Shadow, Prepare, Recommend, Delegated routine,
//               Exceptions only. Hiring, adding a service and spending money always go to a person.
//   decide      one entry point; the record is append-only
//
// Nothing here contacts a patient, publishes or spends: "handled" means it was put on the to-do list
// without asking. Every figure is a count or a sum, never a person, so the digest can go to an AI model.
import type { Practice, Opportunity, LocalEvent, Piece, ISODate } from '../types.js';
import type { Plan, Provider } from './plan.js';
import type { CompetitorAnalysis, DemandView } from './market.js';
import type { StrategyView } from './content.js';
import type { Idea } from './ideas.js';
import type { Partner } from './grow.js';
import { nice, type FloorView } from './floor.js';
import { TOPICS } from './topics.js';

export type SeatKey = 'chief' | 'schedule' | 'patients' | 'marketing' | 'market' | 'demand' | 'growth' | 'team' | 'supplies';
export type Kpi = 'doctor-chair' | 'hygiene-chair' | 'spare-room' | 'new-patients' | 'retention' | 'reputation' | 'content' | 'team' | 'supplies';
export type Stage = 'shadow' | 'prepare' | 'recommend' | 'delegated' | 'exceptions';
export type What = 'approved' | 'adjusted' | 'skipped' | 'done' | 'undone' | 'shadow' | 'used' | 'unused';

export interface Seat { key: SeatKey; title: string; noun: string; icon: string; watches: string; page: string }
export const SEATS: Seat[] = [
  { key: 'chief', title: 'Practice Chief', noun: 'Chief', icon: '🏛️', watches: 'Every agent reports here. It sets their suggestions against each other and against your priorities. You keep the call.', page: 'agents' },
  { key: 'schedule', title: 'Schedule agent', noun: 'Schedule', icon: '🧭', watches: 'Open chair time for the next four weeks and what each kind of work earns per chair-hour.', page: 'plan' },
  { key: 'patients', title: 'Patient agent', noun: 'Patients', icon: '💬', watches: 'Your own patients: who is overdue, who has treatment waiting, whose benefits are about to reset.', page: 'patients' },
  { key: 'marketing', title: 'Marketing agent', noun: 'Marketing', icon: '✏️', watches: 'The month of posts, videos, newsletters and print: what is planned, what waits for you, what is missing.', page: 'create' },
  { key: 'market', title: 'Competitor agent', noun: 'Competitors', icon: '🔭', watches: 'The practices near you: their reviews, services, offers and how often they post.', page: 'competitors' },
  { key: 'demand', title: 'Demand agent', noun: 'Demand', icon: '📈', watches: 'What patients nearby are looking for, and which of it you offer.', page: 'demand' },
  { key: 'growth', title: 'Community agent', noun: 'Community', icon: '🌱', watches: 'Local events and the neighbours worth teaming up with.', page: 'grow' },
  { key: 'team', title: 'Team agent', noun: 'Team', icon: '🧑‍⚕️', watches: 'Whether the chairs need more hands, and what the roles pay locally.', page: 'team' },
  { key: 'supplies', title: 'Supply agent', noun: 'Supplies', icon: '📦', watches: 'The shelf, the suppliers and the machines: what will run out, when to order, and what is due a service.', page: 'floor' },
];
export const seatOf = (k: string) => SEATS.find((s) => s.key === k) ?? null;

export const KPIS: { key: Kpi; name: string; plain: string }[] = [
  { key: 'doctor-chair', name: 'Fill the dentist’s time', plain: 'Crowns, implants, root canals: the work only a dentist does.' },
  { key: 'hygiene-chair', name: 'Fill hygiene time', plain: 'Cleanings, gum care and children’s visits.' },
  { key: 'spare-room', name: 'Use the spare room', plain: 'Whitening and night guards that need a room and an assistant.' },
  { key: 'new-patients', name: 'More new patients', plain: 'People who have never been in.' },
  { key: 'retention', name: 'Keep the patients you have', plain: 'Recalls, membership and the ones drifting away.' },
  { key: 'reputation', name: 'Reviews and reputation', plain: 'How you look next to the practices nearby.' },
  { key: 'content', name: 'Steady marketing', plain: 'Something useful going out every week.' },
  { key: 'team', name: 'The right team', plain: 'Hiring when the chairs say so, at fair local pay.' },
  { key: 'supplies', name: 'Never run out', plain: 'Supplies on the shelf and machines in service, so no visit is put off.' },
];
export const STAGES: { key: Stage; name: string; plain: string }[] = [
  { key: 'shadow', name: 'Shadow', plain: 'The agent only notes what it would have suggested. You say what you did.' },
  { key: 'prepare', name: 'Prepare', plain: 'The agent gets the work ready. You say whether you used it.' },
  { key: 'recommend', name: 'Recommend', plain: 'The agent asks. You approve, change or say not now.' },
  { key: 'delegated', name: 'Delegated routine', plain: 'Routine, reversible steps it is confident about go straight on your to-do list. The rest it asks.' },
  { key: 'exceptions', name: 'Exceptions only', plain: 'Anything under your dollar limit it is confident about goes on the list. You are asked about the rest.' },
];

export interface AgentSettings { stages: Partial<Record<SeatKey, Stage>>; priorities: Kpi[]; note: string; floor: number; limit: number }
export const DEFAULT_SETTINGS: AgentSettings = { stages: {}, priorities: [], note: '', floor: 70, limit: 2500 };
export const settingsOf = (p: Practice): AgentSettings => ({ ...DEFAULT_SETTINGS, ...(p.agents ?? {}), stages: { ...(p.agents?.stages ?? {}) }, priorities: [...(p.agents?.priorities ?? [])] });
export const stageOf = (s: AgentSettings, seat: SeatKey): Stage => s.stages[seat] ?? 'recommend';

/** one line of the record: what a person did with a suggestion, kept for good */
export interface Decision { id: string; at: string; day: ISODate; seat: SeatKey; action: string; title: string; what: What; stage: Stage; value: number; reason?: string; note?: string; worked?: boolean | null; by?: string }
export interface Precedent { day: ISODate; what: What; said: string; worked: boolean | null }
export interface Conflict { a: string; b: string; kpi: Kpi; note: string }

export interface Action {
  id: string; seat: SeatKey; title: string; why: string; value: number; days: number; confidence: number; kpi: Kpi; services: string[];
  direction: 'more' | 'less' | null; routine: boolean; person: boolean; link: string;
  /** what it costs to do, where that is not what it is worth: an order is checked against the dollar limit by its cost */
  cost?: number;
  /* filled when the practice's actions are set against each other */
  priority: number; reason: string; stage: Stage; guardrail: 'within' | 'person'; guardrailWhy: string; aligned: boolean;
  conflicts: { with: string; seat: SeatKey; title: string; note: string }[]; precedents: Precedent[];
  status: 'ask' | 'handled' | 'todo'; since?: ISODate;
}
type Draft = Pick<Action, 'id' | 'seat' | 'title' | 'why' | 'value' | 'days' | 'confidence' | 'kpi' | 'services' | 'direction' | 'routine' | 'person' | 'link' | 'cost'>;

export interface Inputs { practice: Practice; plan: Plan; opps: Opportunity[]; competitors: CompetitorAnalysis; demand: DemandView; view: StrategyView; ideas: Idea[]; pieces: Piece[]; events: LocalEvent[]; partners: Partner[]; today: ISODate; floor?: FloorView }

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const CHAIR: Record<Provider, Kpi> = { doctor: 'doctor-chair', hygiene: 'hygiene-chair', assistant: 'spare-room' };
const CHAIR_NAME: Record<Provider, string> = { doctor: 'dentist', hygiene: 'hygiene', assistant: 'spare-room' };
/* the list a patient is on, and the chair seeing them would load */
const OPP: Record<string, { kpi: Kpi; services: string[]; days: number; confidence: number }> = {
  benefits: { kpi: 'doctor-chair', services: ['crowns'], days: 14, confidence: 75 }, treatment: { kpi: 'doctor-chair', services: ['crowns'], days: 14, confidence: 70 },
  recall: { kpi: 'hygiene-chair', services: ['cleaning'], days: 14, confidence: 75 }, lapsed: { kpi: 'retention', services: ['cleaning'], days: 30, confidence: 55 },
  sealants: { kpi: 'hygiene-chair', services: ['kids'], days: 30, confidence: 65 }, nightguard: { kpi: 'spare-room', services: ['nightguard'], days: 30, confidence: 55 },
  implant: { kpi: 'doctor-chair', services: ['implants'], days: 30, confidence: 55 }, whitening: { kpi: 'spare-room', services: ['whitening'], days: 30, confidence: 55 },
  membership: { kpi: 'retention', services: [], days: 30, confidence: 60 },
};

/** what every seat would suggest today, before anything is ranked: read straight from the engines the pages use */
export function suggestions(i: Inputs): Draft[] {
  const out: Draft[] = []; const { plan, today } = i;
  const serviceOfItem = new Map(plan.economics.map((e) => [e.key, e.service]));
  const planConfidence = plan.scheduleIsYours ? 75 : 62;   // until the practice sets its own days, the chairs are a starting point

  /* Schedule: fill the open hours with the work that earns most, and stop feeding a chair that is full. It speaks for the
     lists that are one kind of work and fit the open time whole; the lists that span many kinds of work (benefits about to
     expire, treatment never booked) and the ones that do not fit stay with the Patient agent, so nobody is counted twice. */
  const whole = (l: { link: string; status: string }) => l.status === 'fits' && !/^patients\/(benefits|treatment)$/.test(l.link);
  for (const c of plan.chairs) for (const l of [...c.lines].filter((x) => x.fitProfit > 0 && whole(x)).sort((a, b) => b.fitProfit - a.fitProfit).slice(0, 2)) {
    out.push({ id: `schedule:fill:${l.item}`, seat: 'schedule', kpi: CHAIR[c.provider], services: [serviceOfItem.get(l.item) ?? l.item], direction: 'more', routine: true, person: false, link: l.link,
      title: `Fill ${Math.round(l.fitHours)} open ${CHAIR_NAME[c.provider]} hours with ${l.name.toLowerCase()}`, value: l.fitProfit, days: 7, confidence: planConfidence,
      why: `${plural(l.patients, 'patient')} ${l.source}. About ${Math.round(l.rate * 100)} in 100 say yes. That is about ${money(l.fitProfit)} after lab, supplies and team pay, at ${money(l.perHour)} a chair-hour.` });
  }
  for (const c of plan.chairs) {
    const held = plan.signals.filter((s) => s.signal === 'hold' && plan.economics.some((e) => e.service === s.service && e.provider === c.provider));
    if (held.length) out.push({ id: `schedule:hold:${c.provider}`, seat: 'schedule', kpi: CHAIR[c.provider], services: held.map((h) => h.service), direction: 'less', routine: true, person: false, link: 'plan',
      title: `Stop promoting ${held.slice(0, 2).map((h) => h.name.toLowerCase()).join(' and ')} to new people for now`, value: 0, days: 3, confidence: planConfidence + 5, why: held[0]!.why });
    for (const o of c.outside.filter((x) => !i.demand.focus.slice(0, 2).some((r) => r.service === x.service)).slice(0, 1)) out.push({ id: `schedule:promote:${o.service}`, seat: 'schedule', kpi: CHAIR[c.provider], services: [o.service], direction: 'more', routine: true, person: false, link: 'create',
      title: `Promote ${o.name.toLowerCase()} beyond your own patients`, value: 0, days: 14, confidence: planConfidence - 7, why: `${Math.round(c.leftoverHours)} ${CHAIR_NAME[c.provider]} hours would still be open after every waiting patient is seated. ${o.why}` });
  }

  /* Patients: the lists on the Patients page. A list the Schedule agent is already fitting into open chair time is its
     suggestion, not a second one: the same patients are not counted twice. */
  const fitted = new Set(out.filter((d) => d.id.startsWith('schedule:fill:')).map((d) => d.link));
  for (const o of i.opps.filter((x) => x.patients > 0 && !fitted.has(`patients/${x.key}`)).slice(0, 5)) {
    const m = OPP[o.key] ?? { kpi: 'retention' as Kpi, services: [], days: 30, confidence: 55 };
    const days = o.key === 'benefits' ? Math.max(1, Math.min(m.days, daysBetween(today, today.slice(0, 4) + '-12-31'))) : m.days;
    out.push({ id: `patients:${o.key}`, seat: 'patients', kpi: m.kpi, services: m.services, direction: 'more', routine: true, person: false, link: `patients/${o.key}`,
      title: `Contact ${plural(o.patients, 'patient')}: ${o.title.toLowerCase()}`, value: o.expected, days, confidence: m.confidence, why: `${o.plain} ${o.assumption}` });
  }

  /* Marketing: what waits for the dentist, what the month is short of, and the next piece worth making */
  const drafts = i.pieces.filter((p) => p.stage === 'draft').length, ready = i.pieces.filter((p) => p.stage === 'ready').length;
  if (drafts) out.push({ id: 'marketing:drafts', seat: 'marketing', kpi: 'content', services: [], direction: null, routine: true, person: true, link: 'create', title: `Read and approve ${plural(drafts, 'draft')}`, value: 0, days: 2, confidence: 90,
    why: 'Nothing is published until you have read it. Each draft has been checked against the dental advertising rules and anything doubtful is marked.' });
  if (ready) out.push({ id: 'marketing:ready', seat: 'marketing', kpi: 'content', services: [], direction: null, routine: true, person: false, link: 'create', title: `Publish ${plural(ready, 'approved piece')}`, value: 0, days: 2, confidence: 90, why: 'Approved and waiting. Publishing takes one click per channel.' });
  for (const g of i.view.mix.filter((m) => m.gap > 0).sort((a, b) => b.gap - a.gap).slice(0, 1)) {
    const left = Math.max(1, daysBetween(today, today.slice(0, 8) + '28'));
    out.push({ id: `marketing:gap:${g.key}`, seat: 'marketing', kpi: 'content', services: [], direction: null, routine: true, person: false, link: 'create', title: `Plan ${plural(g.gap, 'more piece')} on "${g.name}" this month`, value: 0, days: left, confidence: 70,
      why: `The month's plan gives "${g.name}" ${g.target} of ${i.view.volume} pieces and ${g.count} ${g.count === 1 ? 'is' : 'are'} planned.` });
  }
  for (const idea of i.ideas.slice(0, 2)) {
    const service = TOPICS.find((t) => t.key === idea.topicKey)?.service;
    out.push({ id: `marketing:idea:${idea.topicKey}:${idea.kind}`, seat: 'marketing', kpi: service ? chairOfService(plan, service) ?? 'content' : 'content', services: service ? [service] : [], direction: service ? 'more' : null, routine: true, person: false, link: 'create',
      title: `Make: ${idea.title}`, value: 0, days: 7, confidence: 65, why: idea.why });
  }

  /* Competitors: what the practices nearby are doing that matters */
  for (const f of i.competitors.findings.filter((x) => x.severity !== 'LOW').slice(0, 3)) out.push({ id: `market:${slug(f.title)}`, seat: 'market', kpi: /review|rating|star/i.test(f.title + f.detail) ? 'reputation' : 'new-patients', services: [], direction: null,
    routine: false, person: false, link: 'competitors', title: f.action, value: 0, days: f.severity === 'HIGH' ? 14 : 30, confidence: f.severity === 'HIGH' ? 75 : 60, why: `${f.title}. ${f.detail}` });

  /* Demand: what patients nearby look for */
  for (const r of i.demand.focus.slice(0, 2)) out.push({ id: `demand:promote:${r.service}`, seat: 'demand', kpi: chairOfService(plan, r.service) ?? 'new-patients', services: [r.service], direction: 'more', routine: true, person: false, link: 'demand',
    title: `Promote ${r.name.toLowerCase()}: people nearby are looking for it`, value: 0, days: 14, confidence: r.source === 'ai-research' ? 72 : 55, why: r.why });
  for (const r of i.demand.toAdd.slice(0, 1)) out.push({ id: `demand:add:${r.service}`, seat: 'demand', kpi: 'new-patients', services: [r.service], direction: null, routine: false, person: true, link: 'demand',
    title: `Look at offering ${r.name.toLowerCase()}`, value: 0, days: 60, confidence: r.source === 'ai-research' ? 60 : 45, why: r.why });

  /* Community: events to decide on, and the strongest partner not yet approached */
  for (const e of i.events.filter((x) => x.status === 'watching' && x.start >= today && daysBetween(today, x.start) <= 75).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 2)) {
    out.push({ id: `growth:event:${e.id}`, seat: 'growth', kpi: 'new-patients', services: [], direction: null, routine: false, person: true, link: 'grow/events', title: `Decide on ${e.name} (${e.start})`, value: 0, days: Math.max(1, daysBetween(today, e.start) - 14), confidence: 60, why: [e.why, e.idea].filter(Boolean).join(' ') });
  }
  for (const p of i.partners.filter((x) => x.fit === 'strong').slice(0, 1)) out.push({ id: `growth:partner:${p.key}`, seat: 'growth', kpi: 'new-patients', services: [], direction: null, routine: true, person: false, link: 'grow/partners', title: `Introduce yourself to ${p.who.toLowerCase()}`, value: 0, days: 30, confidence: 58, why: `${p.why} First step: ${p.firstStep}` });

  /* Team: hiring follows the appointment book */
  for (const s of plan.staffing.filter((x) => x.verdict !== 'fill first')) out.push({ id: `team:${s.verdict}:${s.provider}`, seat: 'team', kpi: 'team', services: [], direction: null, routine: false, person: true, link: 'team', title: s.headline.replace(/\.$/, ''),
    value: s.monthlyProfit ?? 0, days: s.verdict === 'add' ? 30 : 60, confidence: s.verdict === 'add' ? planConfidence - 5 : 50, why: s.lines.join(' ') });

  /* Supplies: one order per supplier, so the dentist approves a delivery and not a line; and the machines that need a hand */
  if (i.floor) {
    const sure = i.floor.sample ? 62 : 82;   // until the shelf is the practice's own count, an order is a suggestion to check
    for (const s of i.floor.supply.suppliers) {
      const lines = i.floor.supply.lines.filter((l) => l.supplier === s.name); const now = lines.filter((l) => l.state === 'out' || l.state === 'now');
      const soon = lines.filter((l) => l.state === 'soon'); const base = { seat: 'supplies' as const, kpi: 'supplies' as const, services: [], direction: null, routine: true, person: false, link: 'floor/supplies' };
      if (now.length) { const both = [...now, ...soon]; const cost = both.reduce((t, l) => t + l.orderCost, 0);
        out.push({ ...base, id: `supplies:order:${slug(s.name)}`, title: `Order ${plural(both.length, 'item')} from ${s.name} today (about ${money(cost)})`, value: now.reduce((t, l) => t + l.atRisk, 0), cost, days: 1, confidence: sure,
          why: `${now.map((l) => `${l.name}: ${l.why}`).join(' ')}${soon.length ? ` Add to the same order, since they are due within two weeks: ${soon.map((l) => l.name).join(', ')}.` : ''} A delivery takes about ${plural(s.leadDays, 'day')}.` }); }
      else if (soon.length) { const by = soon.map((l) => l.orderBy!).sort()[0]!; const cost = soon.reduce((t, l) => t + l.orderCost, 0);
        out.push({ ...base, id: `supplies:order:${slug(s.name)}`, title: `Order ${plural(soon.length, 'item')} from ${s.name} by ${nice(by, today)} (about ${money(cost)})`, value: 0, cost, days: Math.max(1, daysBetween(today, by)), confidence: sure - 4,
          why: `${soon.map((l) => `${l.name} (${l.orderPacks} pack${l.orderPacks === 1 ? '' : 's'})`).join(', ')}. Ordered by then, each arrives before its shelf drops under the minimum.` }); }
    }
    for (const m of i.floor.machines.filter((x) => x.state !== 'ok')) out.push({ id: `supplies:${m.state === 'down' ? 'fix' : 'service'}:${m.id}`, seat: 'supplies', kpi: 'supplies', services: [], direction: null, routine: m.state !== 'down', person: false, link: 'floor/machines',
      title: m.state === 'down' ? `Get the ${m.name.toLowerCase()} working again` : `Book the service for the ${m.name.toLowerCase()}`, value: m.state === 'down' ? Math.round(m.production4 / 4) : 0, days: m.state === 'due' && m.nextService ? Math.max(1, daysBetween(today, m.nextService)) : 1, confidence: i.floor.sample ? 62 : 85, why: m.why });
  }
  return out;
}
function chairOfService(plan: Plan, service: string): Kpi | null { const e = plan.economics.find((x) => x.service === service); return e ? CHAIR[e.provider] : null; }

/* ── learning: what the dentist did with each seat's suggestions ─────────────────────────────────── */
export interface Learned { seat: SeatKey; asked: number; taken: number; rate: number | null; note: string }
const LEARN_DAYS = 120, MIN_TO_LEARN = 3;
/** the last word on each suggestion: an undo takes back the decision before it */
export function standing(log: Decision[]): Map<string, Decision> { const out = new Map<string, Decision>(); for (const d of effective(log)) out.set(d.action, d); return out; }
export function learned(log: Decision[], today: ISODate): Record<SeatKey, Learned> {
  const out = {} as Record<SeatKey, Learned>;
  const live = effective(log).filter((d) => daysBetween(d.day, today) <= LEARN_DAYS);
  for (const s of SEATS) {
    const mine = live.filter((d) => d.seat === s.key && ['approved', 'adjusted', 'skipped', 'used', 'unused'].includes(d.what)); const taken = mine.filter((d) => d.what === 'approved' || d.what === 'adjusted' || d.what === 'used').length;
    const failed = live.filter((d) => d.seat === s.key && d.what === 'done' && d.worked === false).length;
    const rate = mine.length >= MIN_TO_LEARN ? taken / mine.length : null;
    out[s.key] = { seat: s.key, asked: mine.length, taken, rate, note: rate === null ? (mine.length ? `Still learning: ${mine.length} of ${MIN_TO_LEARN} answers so far.` : 'No answers yet.') : `You took ${taken} of its last ${mine.length} suggestions${failed ? `; ${failed} did not work out` : ''}.` };
  }
  return out;
}
/** the record with undone decisions (and the undo itself) taken out */
export function effective(log: Decision[]): Decision[] {
  const by = new Map<string, Decision[]>(); for (const d of [...log].sort((a, b) => a.at.localeCompare(b.at))) { const l = by.get(d.action) ?? []; if (d.what === 'undone') l.pop(); else l.push(d); by.set(d.action, l); }
  return [...by.values()].flat().sort((a, b) => a.at.localeCompare(b.at));
}
const SAID: Record<What, string> = { approved: 'approved', adjusted: 'approved with a change', skipped: 'not taken', done: 'done', undone: 'undone', shadow: 'noted', used: 'used', unused: 'not used' };
export function precedentsFor(id: string, log: Decision[]): Precedent[] {
  return effective(log).filter((d) => d.action === id && d.what !== 'shadow').slice(-4).reverse().map((d) => ({ day: d.day, what: d.what, worked: d.worked ?? null, said: [SAID[d.what] + (d.what === 'done' && d.worked != null ? (d.worked ? ', and it worked' : ', and it did not work') : ''), d.reason, d.note].filter(Boolean).join(': ') }));
}

/* how long an answer holds before the suggestion may come back */
const TODO_DAYS = 45, SNOOZE_DAYS = 14, DONE_DAYS = 30;

export interface SeatReport extends Seat { stage: Stage; open: number; todo: number; learned: Learned; top: string | null }
export interface Organization { today: ISODate; settings: AgentSettings; seats: SeatReport[]; ask: Action[]; handled: Action[]; todo: Action[]; conflicts: (Conflict & { aTitle: string; bTitle: string })[]; worth: number; digest: string }

/** the practice's agents set against each other: what to ask the dentist, what is already on the list, and why in that order */
export function organize(drafts: Draft[], log: Decision[], settings: AgentSettings, today: ISODate): Organization {
  const last = standing(log); const learn = learned(log, today);
  /* two seats on the same chair, one adding to it and one holding it back */
  const conflicts: Conflict[] = [];
  for (const less of drafts.filter((d) => d.direction === 'less')) for (const more of drafts.filter((d) => d.direction === 'more' && d.seat !== less.seat && d.kpi === less.kpi && (more_overlaps(d, less)))) {
    conflicts.push({ a: more.id, b: less.id, kpi: less.kpi, note: `${seatOf(more.seat)!.noun} wants more of this while ${seatOf(less.seat)!.noun} says that chair is full. Decide them together: filling it further only lengthens the wait.` });
  }
  const actions: Action[] = drafts.map((d) => {
    const stage = stageOf(settings, d.seat); const l = learn[d.seat]; const precedents = precedentsFor(d.id, log); const mine = conflicts.filter((c) => c.a === d.id || c.b === d.id);
    const failedBefore = precedents.some((p) => p.what === 'done' && p.worked === false); const declined = l.rate !== null && l.asked >= 5 && l.rate < 0.34;
    const aligned = settings.priorities.includes(d.kpi);
    /* the guardrail: what may go on the list without asking */
    const blocks = [d.person && 'this kind of decision is always yours', mine.length > 0 && 'another agent disagrees', failedBefore && 'the same step did not work last time', declined && 'you have declined most of this agent’s suggestions',
      d.confidence < settings.floor && `its confidence (${d.confidence}) is under your floor of ${settings.floor}`, stage === 'exceptions' ? (d.cost ?? d.value) > settings.limit && `it is worth more than your ${money(settings.limit)} limit` : !d.routine && 'it is not a routine, reversible step'].filter(Boolean) as string[];
    const guardrail: Action['guardrail'] = blocks.length ? 'person' : 'within';
    const urgency = 1 / (1 + d.days / 7), worth = Math.min(1, Math.log10(1 + Math.max(0, d.value)) / 5), base = 100 * (0.4 * worth + 0.3 * urgency + 0.3 * (d.confidence / 100));
    const priority = Math.round(base * (l.rate === null ? 1 : 0.6 + 0.8 * l.rate) * (aligned ? 1.25 : 1) * (declined ? 0.5 : 1));
    const reason = [d.value > 0 ? `worth about ${money(d.value)}` : null, d.days <= 3 ? 'due in the next few days' : d.days <= 14 ? `due within ${d.days <= 7 ? 'a week' : 'two weeks'}` : null, aligned ? 'matches a priority you set' : null,
      l.rate !== null ? (declined ? 'ranked low: you have declined most of this agent’s suggestions' : `you took ${l.taken} of this agent’s last ${l.asked}`) : null].filter(Boolean).join(' · ') || 'no dollar figure yet: ranked on timing and confidence';
    const prev = last.get(d.id); const age = prev ? daysBetween(prev.day, today) : 0;
    const onList = prev && (prev.what === 'approved' || prev.what === 'adjusted' || prev.what === 'used') && age <= TODO_DAYS;
    const auto = !prev && guardrail === 'within' && (stage === 'delegated' || stage === 'exceptions');
    return { ...d, priority, reason, stage, guardrail, guardrailWhy: blocks.length ? `You are asked because ${blocks[0]}.` : 'Inside your limits: routine, reversible and confident.', aligned, precedents,
      conflicts: mine.map((c) => { const o = drafts.find((x) => x.id === (c.a === d.id ? c.b : c.a))!; return { with: o.id, seat: o.seat, title: o.title, note: c.note }; }),
      status: onList ? 'todo' : auto ? 'handled' : 'ask', ...(onList ? { since: prev!.day } : {}) };
  });
  /* answered and still holding: not asked again until the answer has aged */
  const quiet = (a: Action) => { const p = last.get(a.id); if (!p || a.status === 'todo') return false; const age = daysBetween(p.day, today); return (p.what === 'skipped' || p.what === 'unused' || p.what === 'shadow') ? age < SNOOZE_DAYS : p.what === 'done' ? age < DONE_DAYS : false; };
  const shown = actions.filter((a) => !quiet(a)).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const ask = shown.filter((a) => a.status === 'ask'), handled = shown.filter((a) => a.status === 'handled'), todo = shown.filter((a) => a.status === 'todo');
  const seats: SeatReport[] = SEATS.map((s) => ({ ...s, stage: stageOf(settings, s.key), open: s.key === 'chief' ? ask.length : ask.filter((a) => a.seat === s.key).length, todo: s.key === 'chief' ? todo.length + handled.length : [...todo, ...handled].filter((a) => a.seat === s.key).length,
    learned: learn[s.key], top: s.key === 'chief' ? ask[0]?.title ?? null : ask.find((a) => a.seat === s.key)?.title ?? null }));
  const live = conflicts.filter((c) => shown.some((a) => a.id === c.a) && shown.some((a) => a.id === c.b)).map((c) => ({ ...c, aTitle: drafts.find((d) => d.id === c.a)!.title, bTitle: drafts.find((d) => d.id === c.b)!.title }));
  const org = { today, settings, seats, ask, handled, todo, conflicts: live, worth: ask.reduce((t, a) => t + a.value, 0), digest: '' };
  org.digest = digest(org, log);
  return org;
}
const more_overlaps = (more: Draft, less: Draft) => more.services.length === 0 || more.services.some((s) => less.services.includes(s));

/** the organization in a few lines, for an AI model and for assistants on the connector: counts and sums, never a person */
export function digest(o: Omit<Organization, 'digest'>, log: Decision[]): string {
  const pr = o.settings.priorities.map((k) => KPIS.find((x) => x.key === k)?.name).filter(Boolean);
  const recent = effective(log).filter((d) => d.what !== 'shadow').slice(-6).reverse();
  return ['THE PRACTICE’S AGENTS (they prepare; the dentist decides).',
    pr.length || o.settings.note ? `The dentist's priorities: ${[...pr, o.settings.note].filter(Boolean).join('; ')}.` : 'The dentist has set no priorities yet.',
    o.ask.length ? `Waiting for a decision, most important first: ${o.ask.slice(0, 5).map((a) => `${a.title} (${seatOf(a.seat)!.noun}${a.value > 0 ? ', about ' + money(a.value) : ''})`).join('; ')}.` : 'Nothing is waiting for a decision.',
    o.todo.length + o.handled.length ? `Already on the to-do list: ${[...o.todo, ...o.handled].slice(0, 5).map((a) => a.title).join('; ')}.` : '',
    o.conflicts.length ? `Agents that disagree: ${o.conflicts.map((c) => `"${c.aTitle}" against "${c.bTitle}"`).join('; ')}.` : '',
    recent.length ? `What the dentist did with recent suggestions: ${recent.map((d) => `${d.title}: ${SAID[d.what]}${d.what === 'done' && d.worked != null ? (d.worked ? ' (worked)' : ' (did not work)') : ''}${d.reason ? ' (' + d.reason + ')' : ''}`).join('; ')}. Weigh this: do not push again what was just declined, and do not repeat what did not work.` : '',
  ].filter(Boolean).join('\n');
}

/* ── deciding ──────────────────────────────────────────────────────────────────────────────────── */
export interface DecideInput { action: string; what: What; reason?: string; note?: string; worked?: boolean | null; by?: string }
/** what each stage lets a person say about a suggestion that is being asked */
export const ANSWERS: Record<Stage, What[]> = { shadow: ['shadow', 'skipped'], prepare: ['used', 'unused'], recommend: ['approved', 'adjusted', 'skipped'], delegated: ['approved', 'adjusted', 'skipped'], exceptions: ['approved', 'adjusted', 'skipped'] };
/** the line to add to the record, or the reason it cannot be added */
export function decide(input: DecideInput, org: Organization, log: Decision[], now: Date = new Date()): { decision: Decision } | { error: string } {
  const text = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 400) || undefined;
  const known = [...org.ask, ...org.handled, ...org.todo].find((a) => a.id === input.action); const prev = standing(log).get(input.action);
  const base = (seat: SeatKey, title: string, value: number, stage: Stage): Decision => ({ id: `d-${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now.toISOString(), day: now.toISOString().slice(0, 10), seat, action: input.action, title, what: input.what, stage, value: Math.round(value),
    ...(text(input.reason) ? { reason: text(input.reason) } : {}), ...(text(input.note) ? { note: text(input.note) } : {}), ...(input.what === 'done' ? { worked: input.worked ?? null } : {}), ...(text(input.by) ? { by: text(input.by) } : {}) });
  if (input.what === 'undone') { if (!prev) return { error: 'There is nothing to undo for this suggestion.' }; return { decision: base(prev.seat, prev.title, prev.value, prev.stage) }; }
  if (input.what === 'done') {
    const from = known ?? (prev && { seat: prev.seat, title: prev.title, value: prev.value, stage: prev.stage });
    if (!from) return { error: 'That suggestion is no longer on the list.' }; return { decision: base(from.seat, from.title, from.value, from.stage) };
  }
  if (!known) return { error: 'That suggestion is no longer on the list. Refresh to see the current one.' };
  if (known.status === 'ask' && !ANSWERS[known.stage].includes(input.what)) return { error: `At the "${STAGES.find((s) => s.key === known.stage)!.name}" stage the answers are: ${ANSWERS[known.stage].map((w) => SAID[w]).join(', ')}.` };
  if (input.what === 'adjusted' && !text(input.note)) return { error: 'Say what you changed, so the agent learns it.' };
  if ((input.what === 'skipped' || input.what === 'unused') && known.status !== 'handled' && !text(input.reason)) return { error: 'Say why not, in a few words. The agent hears it next time.' };
  return { decision: base(known.seat, known.title, known.value, known.stage) };
}
