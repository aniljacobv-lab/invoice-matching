// What to make next, worked out with no AI: the month's pillar gaps, what patients nearby are
// looking for, the biggest revenue opportunity in the book, and the events coming up.
import type { Practice, Piece, Kind, Opportunity, LocalEvent, ISODate } from '../types.js';
import type { StrategyView } from './content.js';
import type { DemandView } from './market.js';
import { TOPICS, topicsForMonth, type Topic } from './topics.js';
import { fill } from './templates.js';

export interface Idea { title: string; why: string; kind: Kind; topicKey: string; pillar: string; angle?: string; scheduledFor?: ISODate; eventId?: string }
const OPP_TOPIC: Record<string, { topic: string; kind: Kind }> = { benefits: { topic: 'benefits-expiring', kind: 'social' }, membership: { topic: 'membership', kind: 'print' }, whitening: { topic: 'whitening', kind: 'social' },
  implant: { topic: 'implants', kind: 'video' }, nightguard: { topic: 'night-guard', kind: 'social' }, sealants: { topic: 'kids-first-visit', kind: 'social' }, recall: { topic: 'gum-health', kind: 'newsletter' }, lapsed: { topic: 'new-patient', kind: 'newsletter' } };

export function suggestIdeas(practice: Practice, pieces: Piece[], view: StrategyView, demand: DemandView, opps: Opportunity[], events: LocalEvent[], today: ISODate): Idea[] {
  const month = Number(today.slice(5, 7)); const used = new Set(pieces.filter((p) => (p.createdAt || '').slice(0, 7) === today.slice(0, 7)).map((p) => p.topic));
  const out: Idea[] = []; const seen = new Set<string>();
  const add = (t: Topic | undefined, kind: Kind, why: string, extra: Partial<Idea> = {}) => { if (!t || used.has(t.key) || seen.has(t.key + kind)) return; seen.add(t.key + kind); out.push({ title: fill(t.title, practice), why, kind, topicKey: t.key, pillar: t.pillar, ...extra }); };
  const top = opps[0];
  if (top && OPP_TOPIC[top.key]) add(TOPICS.find((t) => t.key === OPP_TOPIC[top.key]!.topic), OPP_TOPIC[top.key]!.kind, `Your biggest opportunity right now: ${top.title.toLowerCase()} (${top.patients} patients).`);
  for (const t of TOPICS.filter((x) => x.months?.includes(month)).slice(0, 2)) add(t, 'social', 'In season this month.');
  for (const r of demand.focus) add(TOPICS.find((t) => t.service === r.service), r.ticket >= 1500 ? 'video' : 'social', `Patients nearby are looking for ${r.name.toLowerCase()}${r.trendPct >= 10 ? ', up ' + r.trendPct + '% in a year' : ''}, and you offer it.`);
  for (const g of view.mix.filter((m) => m.gap > 0).sort((a, b) => b.gap - a.gap)) for (const t of topicsForMonth(month).filter((x) => x.pillar === g.key).slice(0, 2)) add(t, t.key === 'meet-team' ? 'video' : 'social', `"${g.name}" is ${g.gap} short of this month's plan.`);
  const next = events.filter((e) => e.status !== 'skip' && e.start >= today).sort((a, b) => a.start.localeCompare(b.start))[0];
  if (next) out.push({ title: `Get ready for ${next.name}`, why: `Coming up on ${next.start}. ${next.idea}`.trim(), kind: 'print', topicKey: 'community-event', pillar: 'community', angle: `${practice.name} at ${next.name}. ${next.idea}`, eventId: next.id });
  add(TOPICS.find((t) => t.key === 'new-patient'), 'print', 'A postcard to the homes around you is the fastest way to reach new neighbours.');
  if (!used.has('newsletter')) out.push({ title: 'This month’s patient newsletter', why: 'One email a month keeps you in mind between visits.', kind: 'newsletter', topicKey: TOPICS.find((t) => t.months?.includes(month))?.key ?? 'gum-health', pillar: 'education' });
  return out.slice(0, 9);
}
