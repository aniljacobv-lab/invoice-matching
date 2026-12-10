// Competitor and patient-demand intelligence: what the practices around you offer, where you
// stand out, where you are exposed, and which services local patients want that few offer.
// Pure scoring over the competitor list and the demand signals; ai.ts refreshes both from the web.
import type { Practice, Competitor, DemandSignal, RevenueMetrics } from '../types.js';
import { SERVICES, FEATURES, serviceByKey, serviceName, featureName, CODES } from './services.js';

export interface Finding { title: string; detail: string; severity: 'HIGH' | 'MED' | 'LOW'; action: string }
export interface CompetitorAnalysis {
  standing: { ratingRank: number; reviewRank: number; of: number; avgRating: number; avgReviews: number; reviewsToNextRank: number | null };
  edges: { key: string; name: string; kind: 'service' | 'feature'; rivals: number }[];
  gaps: { key: string; name: string; kind: 'service' | 'feature'; rivals: number; rivalNames: string[] }[];
  findings: Finding[];
  angles: string[];
  matrix: { key: string; name: string; kind: 'service' | 'feature'; you: boolean; rivals: Record<string, boolean> }[];
}

export function analyseCompetitors(practice: Practice, competitors: Competitor[]): CompetitorAnalysis {
  const n = competitors.length;
  const count = (kind: 'service' | 'feature', key: string) => competitors.filter((c) => (kind === 'service' ? c.services : c.features).includes(key));
  const rows = [...SERVICES.map((s) => ({ key: s.key, name: s.name, kind: 'service' as const, you: practice.services.includes(s.key) })), ...FEATURES.map((f) => ({ key: f.key, name: f.name, kind: 'feature' as const, you: practice.features.includes(f.key) }))];
  const matrix = rows.map((r) => ({ ...r, rivals: Object.fromEntries(competitors.map((c) => [c.id, (r.kind === 'service' ? c.services : c.features).includes(r.key)])) }));
  const edges = rows.filter((r) => r.you && count(r.kind, r.key).length <= Math.max(1, Math.floor(n * 0.25))).map((r) => ({ key: r.key, name: r.name, kind: r.kind, rivals: count(r.kind, r.key).length })).sort((a, b) => a.rivals - b.rivals);
  const gaps = rows.filter((r) => !r.you && count(r.kind, r.key).length >= Math.max(2, Math.ceil(n * 0.4))).map((r) => ({ key: r.key, name: r.name, kind: r.kind, rivals: count(r.kind, r.key).length, rivalNames: count(r.kind, r.key).map((c) => c.name) })).sort((a, b) => b.rivals - a.rivals);

  const all = [{ rating: practice.rating, reviews: practice.reviewCount, you: true }, ...competitors.map((c) => ({ rating: c.rating, reviews: c.reviewCount, you: false }))];
  const ratingRank = [...all].sort((a, b) => b.rating - a.rating).findIndex((x) => x.you) + 1;
  const byReviews = [...all].sort((a, b) => b.reviews - a.reviews); const reviewRank = byReviews.findIndex((x) => x.you) + 1;
  const avgRating = n ? competitors.reduce((s, c) => s + c.rating, 0) / n : 0, avgReviews = n ? Math.round(competitors.reduce((s, c) => s + c.reviewCount, 0) / n) : 0;
  const next = reviewRank > 1 ? byReviews[reviewRank - 2]!.reviews - practice.reviewCount + 1 : null;

  const findings: Finding[] = [];
  if (n && practice.reviewCount < avgReviews) findings.push({ title: `You have ${practice.reviewCount} reviews. Nearby practices average ${avgReviews}.`, severity: 'HIGH', detail: 'Patients choosing a new dentist read reviews before anything else, and the number of reviews matters almost as much as the score.', action: `Ask every happy patient at checkout this month. ${next ? next + ' more reviews moves you up one place locally.' : ''}`.trim() });
  if (n && practice.rating >= avgRating) findings.push({ title: `Your ${practice.rating.toFixed(1)}-star rating is at or above the local average of ${avgRating.toFixed(1)}.`, severity: 'LOW', detail: 'Your patients like you. The task is to get more of them to say so in public.', action: 'Put the rating on your website header, your Google profile posts and your print pieces.' });
  for (const g of gaps.slice(0, 3)) findings.push({ title: `${g.rivals} of ${n} nearby practices offer ${g.name.toLowerCase()} and you do not.`, severity: g.rivals >= n * 0.6 ? 'HIGH' : 'MED', detail: `${g.rivalNames.slice(0, 3).join(', ')} ${g.kind === 'feature' ? 'make this easy for patients' : 'promote this'}. Patients comparing practices will notice the difference.`, action: g.kind === 'feature' ? `Add ${g.name.toLowerCase()}. It is usually a setting in your practice software, not a new investment.` : `Decide: offer ${g.name.toLowerCase()}, or name a referral partner and say so on your website.` });
  const quiet = competitors.filter((c) => c.postsPerWeek === 0).length; const loud = competitors.filter((c) => c.postsPerWeek >= 4);
  if (loud.length) findings.push({ title: `${loud.length} nearby practice${loud.length === 1 ? '' : 's'} post four or more times a week.`, severity: 'MED', detail: `${loud.map((c) => c.name).join(', ')}. ${quiet ? quiet + ' post nothing at all, so a steady presence still stands out.' : ''}`.trim(), action: 'Three good posts a week, every week, beats seven rushed ones. Use the planner to keep the rhythm.' });
  const offers = competitors.filter((c) => c.newPatientOffer);
  if (offers.length && !practice.newPatientOffer) findings.push({ title: `${offers.length} of ${n} nearby practices advertise a new-patient offer and you do not.`, severity: 'MED', detail: offers.slice(0, 3).map((c) => `${c.name}: "${c.newPatientOffer}"`).join(' '), action: 'You do not need to be the cheapest. A clear, simple welcome offer removes the reason to call somewhere else first.' });

  const angles: string[] = [];
  for (const e of edges.slice(0, 3)) angles.push(e.rivals === 0 ? `The only practice nearby with ${e.name.toLowerCase()}.` : `One of very few local practices with ${e.name.toLowerCase()}.`);
  if (competitors.some((c) => /chain/i.test(c.name) || /different dentist/i.test(c.positioning))) angles.push(`The same dentist every visit: ${practice.doctor} knows you and your history.`);
  if (practice.dentists === 1) angles.push('A practice small enough that the whole team knows your name.');
  if (practice.rating >= 4.6) angles.push(`Rated ${practice.rating.toFixed(1)} stars by ${practice.reviewCount} of your neighbours.`);
  return { standing: { ratingRank, reviewRank, of: n + 1, avgRating: Math.round(avgRating * 10) / 10, avgReviews, reviewsToNextRank: next }, edges, gaps, findings, angles, matrix };
}

/* ── what patients are looking for ────────────────────────────────────────── */
export interface DemandRow { service: string; name: string; interest: number; trendPct: number; youOffer: boolean; rivalsOffering: number; rivals: number; ticket: number; score: number; verdict: 'promote' | 'add' | 'keep' | 'watch'; why: string; source: DemandSignal['source'] }
export interface DemandView { rows: DemandRow[]; focus: DemandRow[]; toAdd: DemandRow[]; features: { key: string; name: string; plain: string; you: boolean; rivals: number }[]; yourMix: { name: string; share: number }[]; source: string }

export function analyseDemand(practice: Practice, competitors: Competitor[], signals: DemandSignal[], m: RevenueMetrics): DemandView {
  const n = competitors.length;
  const rows = signals.map((s): DemandRow | null => {
    const svc = serviceByKey(s.service); if (!svc) return null;
    const rivalsOffering = competitors.filter((c) => c.services.includes(s.service)).length; const youOffer = practice.services.includes(s.service);
    const scarcity = n ? 1 - rivalsOffering / (n + 1) : 0.5;
    // interest carries most of the weight; a rising trend, a higher ticket and fewer rivals each lift it
    const score = Math.round(s.interest * (1 + Math.max(-0.2, Math.min(0.4, s.trendPct / 100))) * (0.6 + 0.4 * Math.min(1, Math.log10(svc.typicalFee) / 3.7)) * (0.7 + 0.6 * scarcity));
    const verdict: DemandRow['verdict'] = youOffer ? (score >= 45 ? 'promote' : 'keep') : score >= 40 ? 'add' : 'watch';
    const why = youOffer
      ? `${s.trendPct >= 10 ? 'Interest is up ' + s.trendPct + '% in a year. ' : ''}${rivalsOffering <= 1 ? 'Almost no one nearby offers it, so say it loudly.' : rivalsOffering + ' of ' + n + ' nearby practices offer it, so lead with what makes yours different.'}`
      : `${rivalsOffering} of ${n} nearby practices offer it. ${s.trendPct >= 10 ? 'Interest is up ' + s.trendPct + '% in a year. ' : ''}Each case is worth about $${svc.typicalFee.toLocaleString('en-US')}.`;
    return { service: s.service, name: svc.name, interest: s.interest, trendPct: s.trendPct, youOffer, rivalsOffering, rivals: n, ticket: svc.typicalFee, score, verdict, why, source: s.source };
  }).filter((r): r is DemandRow => !!r).sort((a, b) => b.score - a.score);
  const total = m.topProcedures.reduce((s, p) => s + p.revenue, 0) || 1; const mix = new Map<string, number>();
  for (const p of m.topProcedures) { const k = serviceName(CODES[p.code]?.service ?? 'cleaning'); mix.set(k, (mix.get(k) ?? 0) + p.revenue); }
  return { rows, focus: rows.filter((r) => r.verdict === 'promote').slice(0, 3), toAdd: rows.filter((r) => r.verdict === 'add').slice(0, 3),
    features: FEATURES.map((f) => ({ key: f.key, name: f.name, plain: f.plain, you: practice.features.includes(f.key), rivals: competitors.filter((c) => c.features.includes(f.key)).length })).sort((a, b) => Number(a.you) - Number(b.you) || b.rivals - a.rivals),
    yourMix: [...mix.entries()].map(([name, rev]) => ({ name, share: Math.round((rev / total) * 100) })).sort((a, b) => b.share - a.share),
    source: signals.some((s) => s.source === 'ai-research') ? 'AI web research for your area. Check before acting on it.' : 'Sample market signals. Connect an AI model and run "Research my area" to replace them.' };
}
export { featureName };
