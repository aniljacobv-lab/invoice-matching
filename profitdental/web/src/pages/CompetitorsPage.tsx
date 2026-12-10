import { useState } from 'react';
import type { Ctx } from '../App';
import { api, type Competitor } from '../lib/api';
import { Card, Stat, Pill, SampleNote, Spinner, ErrorNote, PageHeader, Modal, AiButton, useLoad } from '../components/ui';

const ordinal = (n: number) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');
const SEV = { HIGH: { tone: 'red', label: 'Act on this' }, MED: { tone: 'amber', label: 'Worth doing' }, LOW: { tone: 'gray', label: 'Good to know' } } as const;

function AddForm({ ctx, onClose, onSaved }: { ctx: Ctx; onClose: () => void; onSaved: () => void }) {
  const [c, setC] = useState({ name: '', website: '', distanceMiles: 1, rating: 4.5, reviewCount: 100, newPatientOffer: '', postsPerWeek: 1, services: [] as string[], features: [] as string[] });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const toggle = (k: 'services' | 'features', v: string) => setC({ ...c, [k]: c[k].includes(v) ? c[k].filter((x) => x !== v) : [...c[k], v] });
  const save = async () => { if (!c.name.trim()) { setErr('Give the practice a name.'); return; } setBusy(true); try { await api.addCompetitor(c); onSaved(); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <Modal title="Add a nearby practice" onClose={onClose}>
      <p className="muted mb-4">Two minutes on their website and Google listing is enough. {ctx.status.ai.available ? 'Or add just the name and website, then press "Research" on their card.' : ''}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2"><span className="label">Practice name</span><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></label>
        <label className="sm:col-span-2"><span className="label">Website</span><input className="input" placeholder="https://" value={c.website} onChange={(e) => setC({ ...c, website: e.target.value })} /></label>
        <label><span className="label">Miles from you</span><input type="number" step="0.1" min="0" className="input" value={c.distanceMiles} onChange={(e) => setC({ ...c, distanceMiles: Number(e.target.value) })} /></label>
        <label><span className="label">Posts per week</span><input type="number" step="0.5" min="0" className="input" value={c.postsPerWeek} onChange={(e) => setC({ ...c, postsPerWeek: Number(e.target.value) })} /></label>
        <label><span className="label">Google rating</span><input type="number" step="0.1" min="1" max="5" className="input" value={c.rating} onChange={(e) => setC({ ...c, rating: Number(e.target.value) })} /></label>
        <label><span className="label">Number of reviews</span><input type="number" min="0" className="input" value={c.reviewCount} onChange={(e) => setC({ ...c, reviewCount: Number(e.target.value) })} /></label>
        <label className="sm:col-span-2"><span className="label">Their new-patient offer</span><input className="input" placeholder="e.g. $79 exam, X-rays and cleaning" value={c.newPatientOffer} onChange={(e) => setC({ ...c, newPatientOffer: e.target.value })} /></label>
      </div>
      <div className="label mt-4">What they offer</div>
      <div className="flex flex-wrap gap-2">{ctx.catalog.services.map((s) => <button key={s.key} type="button" aria-pressed={c.services.includes(s.key)} className={`btn btn-sm ${c.services.includes(s.key) ? 'btn-primary' : 'btn-ghost'}`} onClick={() => toggle('services', s.key)}>{s.name}</button>)}</div>
      <div className="label mt-4">Conveniences</div>
      <div className="flex flex-wrap gap-2">{ctx.catalog.features.map((f) => <button key={f.key} type="button" aria-pressed={c.features.includes(f.key)} className={`btn btn-sm ${c.features.includes(f.key) ? 'btn-primary' : 'btn-ghost'}`} onClick={() => toggle('features', f.key)}>{f.name}</button>)}</div>
      {err && <ErrorNote error={err} />}
      <div className="mt-5 flex justify-end gap-2"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={() => void save()}>Add practice</button></div>
    </Modal>
  );
}

function RivalCard({ c, ctx, onChange }: { c: Competitor; ctx: Ctx; onChange: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const research = async () => { setBusy(true); setErr(''); try { await api.researchCompetitor(c.id); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <Card>
      <div className="flex items-start justify-between gap-2"><div><h3 className="text-base font-bold text-slate-900">{c.name}</h3><div className="text-sm text-slate-500">{c.distanceMiles} mi away{c.website && <> · <a className="underline" href={c.website} target="_blank" rel="noreferrer">website</a></>}</div></div>
        <Pill tone={c.source === 'ai-research' ? 'blue' : c.source === 'you' ? 'teal' : 'gray'}>{c.source === 'ai-research' ? 'AI web research' : c.source === 'you' ? 'Added by you' : 'Sample'}</Pill></div>
      <div className="mt-3 flex gap-6 text-sm"><div><div className="text-xl font-bold tabular-nums">★ {c.rating.toFixed(1)}</div><div className="text-slate-500">{c.reviewCount.toLocaleString('en-US')} reviews</div></div><div><div className="text-xl font-bold tabular-nums">{c.postsPerWeek}</div><div className="text-slate-500">posts a week</div></div></div>
      {c.positioning && <p className="mt-3 text-sm text-slate-700">{c.positioning}</p>}
      {c.newPatientOffer && <p className="mt-2 text-sm"><strong>Their offer:</strong> {c.newPatientOffer}</p>}
      {c.notes && <p className="mt-2 text-sm text-slate-600">{c.notes}</p>}
      {c.sources && c.sources.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer text-brand-700">Where this came from ({c.sources.length})</summary><ul className="mt-1 list-disc pl-5 text-slate-600">{c.sources.map((s) => <li key={s.url}><a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul></details>}
      {err && <ErrorNote error={err} />}
      <div className="mt-4 flex flex-wrap items-center gap-2"><AiButton available={ctx.status.ai.available} reason={ctx.status.ai.reason} busy={busy} onClick={() => void research()}>{busy ? 'Researching…' : c.researchedAt ? 'Research again' : 'Research'}</AiButton>
        <button className="ml-auto text-sm text-rose-600 underline" onClick={async () => { if (window.confirm(`Remove ${c.name}?`)) { await api.removeCompetitor(c.id); onChange(); } }}>Remove</button></div>
    </Card>
  );
}

export default function CompetitorsPage({ ctx }: { ctx: Ctx }) {
  const { data, error, reload } = useLoad(api.competitors); const [adding, setAdding] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const a = data.analysis; const sample = data.competitors.some((c) => c.source === 'sample');
  return (
    <div>
      <PageHeader title="How you compare nearby" sub="What the practices around you offer, where you already win, and what to say in your marketing that they cannot." right={<button className="btn btn-primary" onClick={() => setAdding(true)}>+ Add a practice</button>} />
      {sample && <SampleNote>The practices marked <strong>Sample</strong> are made up. Remove them and add the real ones near you{ctx.status.ai.available ? ', or let AI research each one from its website and public listing' : ''}.</SampleNote>}
      {data.competitors.length === 0 ? <Card><p className="text-slate-600">No nearby practices yet. Add three to five of the ones patients would choose instead of you.</p></Card> : (<>
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Your rating" value={`★ ${ctx.practice.rating.toFixed(1)}`} hint={`${ordinal(a.standing.ratingRank)} of ${a.standing.of} nearby · average ${a.standing.avgRating.toFixed(1)}`} />
          <Stat label="Your reviews" value={ctx.practice.reviewCount.toLocaleString('en-US')} hint={`${ordinal(a.standing.reviewRank)} of ${a.standing.of}${a.standing.reviewsToNextRank ? ` · ${a.standing.reviewsToNextRank} more to move up` : ''}`} />
          <Stat label="Only you offer" value={String(a.edges.length)} hint={a.edges.slice(0, 2).map((e) => e.name).join(', ') || 'Nothing yet'} />
          <Stat label="They offer, you don't" value={String(a.gaps.length)} hint={a.gaps.slice(0, 2).map((e) => e.name).join(', ') || 'Nothing'} />
        </div>
        {a.angles.length > 0 && <Card className="mb-6 border-brand-200 bg-brand-50"><h2 className="h-section mb-2">What to say that they can't</h2><ul className="space-y-2">{a.angles.map((x) => <li key={x} className="flex gap-2 text-[15px] text-slate-800"><span aria-hidden>🎯</span><span>{x}</span></li>)}</ul>
          <button className="btn btn-primary btn-sm mt-4" onClick={() => ctx.go('create')}>Turn one into a post</button></Card>}
        <h2 className="h-section mb-3">What we noticed</h2>
        <div className="mb-6 grid gap-4 md:grid-cols-2">{a.findings.map((f) => <Card key={f.title}><div className="mb-1"><Pill tone={SEV[f.severity].tone}>{SEV[f.severity].label}</Pill></div><h3 className="font-bold text-slate-900">{f.title}</h3><p className="mt-1 text-sm text-slate-600">{f.detail}</p><p className="mt-2 rounded-lg bg-stone-50 p-2 text-sm text-slate-800"><strong>Do this:</strong> {f.action}</p></Card>)}</div>
        <h2 className="h-section mb-3">The practices near you</h2>
        <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.competitors.map((c) => <RivalCard key={c.id} c={c} ctx={ctx} onChange={reload} />)}</div>
        <Card className="overflow-x-auto">
          <h2 className="h-section mb-3">Side by side</h2>
          <table className="w-full min-w-[640px] text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold"></th><th className="pb-2 text-center font-semibold text-brand-800">You</th>{data.competitors.map((c) => <th key={c.id} className="pb-2 text-center font-semibold">{c.name}</th>)}</tr></thead>
            <tbody>{(['service', 'feature'] as const).flatMap((kind) => [<tr key={kind}><td colSpan={2 + data.competitors.length} className="pt-3 text-xs font-bold uppercase tracking-wide text-slate-400">{kind === 'service' ? 'Services' : 'Conveniences'}</td></tr>,
              ...a.matrix.filter((r) => r.kind === kind).map((r) => <tr key={r.key} className="border-t border-stone-100"><td className="py-1.5">{r.name}</td><td className="bg-brand-50 text-center">{r.you ? <span className="font-bold text-brand-700" aria-label="yes">✓</span> : <span className="text-slate-300" aria-label="no">–</span>}</td>{data.competitors.map((c) => <td key={c.id} className="text-center">{r.rivals[c.id] ? <span aria-label="yes">✓</span> : <span className="text-slate-300" aria-label="no">–</span>}</td>)}</tr>)])}</tbody></table>
        </Card>
      </>)}
      {adding && <AddForm ctx={ctx} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </div>
  );
}
