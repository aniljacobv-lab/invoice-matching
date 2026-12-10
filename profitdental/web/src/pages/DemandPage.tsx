import { useState } from 'react';
import type { Ctx } from '../App';
import { api, money, type DemandView } from '../lib/api';
import { Card, Pill, SampleNote, Spinner, ErrorNote, PageHeader, AiButton, useLoad } from '../components/ui';

const VERDICT = { promote: { tone: 'green', label: 'Promote now' }, add: { tone: 'amber', label: 'Consider adding' }, keep: { tone: 'gray', label: 'Keep steady' }, watch: { tone: 'gray', label: 'Watch' } } as const;
type Row = DemandView['rows'][number];

function Focus({ r, onMake }: { r: Row; onMake?: () => void }) {
  return <Card><div className="flex items-start justify-between gap-2"><h3 className="text-lg font-bold text-slate-900">{r.name}</h3><Pill tone={VERDICT[r.verdict].tone}>{VERDICT[r.verdict].label}</Pill></div>
    <p className="mt-1 text-[15px] text-slate-600">{r.why}</p>
    <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm"><div className="rounded-lg bg-stone-50 p-2"><dt className="text-slate-500">Interest</dt><dd className="text-lg font-bold tabular-nums">{r.interest}<span className="text-xs font-normal text-slate-400">/100</span></dd></div>
      <div className="rounded-lg bg-stone-50 p-2"><dt className="text-slate-500">This year</dt><dd className={`text-lg font-bold tabular-nums ${r.trendPct > 0 ? 'text-emerald-700' : r.trendPct < 0 ? 'text-rose-700' : ''}`}>{r.trendPct > 0 ? '▲' : r.trendPct < 0 ? '▼' : ''} {Math.abs(r.trendPct)}%</dd></div>
      <div className="rounded-lg bg-stone-50 p-2"><dt className="text-slate-500">Typical fee</dt><dd className="text-lg font-bold tabular-nums">{money(r.ticket)}</dd></div></dl>
    {onMake && <button className="btn btn-ghost btn-sm mt-3" onClick={onMake}>Make a post about it</button>}</Card>;
}

export default function DemandPage({ ctx }: { ctx: Ctx }) {
  const { data, error, setData } = useLoad(api.demand); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const research = async () => { setBusy(true); setErr(''); try { setData(await api.researchDemand()); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const sample = data.rows.some((r) => r.source === 'sample'); const maxShare = Math.max(1, ...data.yourMix.map((m) => m.share));
  return (
    <div>
      <PageHeader title="What patients want" sub={`What people around ${ctx.practice.city} are looking for, set against what you offer and what the practices near you offer.`}
        right={<AiButton available={ctx.status.ai.available} reason={ctx.status.ai.reason} busy={busy} onClick={() => void research()}>{busy ? 'Researching… about a minute' : 'Research my area'}</AiButton>} />
      {sample && <SampleNote>The interest figures are <strong>sample numbers</strong>, there to show how this page works. {ctx.status.ai.available ? 'Press "Research my area" to replace them with live web research for your town.' : 'Connect AI in Settings to replace them with live web research for your town.'}</SampleNote>}
      {err && <ErrorNote error={err} />}
      {data.focus.length > 0 && <><h2 className="h-section mb-3">Put your marketing here</h2><div className="mb-6 grid gap-4 md:grid-cols-3">{data.focus.map((r) => <Focus key={r.service} r={r} onMake={() => ctx.go('create')} />)}</div></>}
      {data.toAdd.length > 0 && <><h2 className="h-section mb-3">Services worth adding</h2><div className="mb-6 grid gap-4 md:grid-cols-3">{data.toAdd.map((r) => <Focus key={r.service} r={r} />)}</div></>}
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card><h2 className="h-section mb-1">Conveniences patients choose a dentist for</h2><p className="muted mb-3">Often what tips the decision, more than the dentistry.</p>
          <ul className="divide-y divide-stone-100">{data.features.map((f) => <li key={f.key} className="flex items-center gap-3 py-2"><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${f.you ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-100 text-slate-400'}`} aria-label={f.you ? 'You offer this' : 'You do not offer this'}>{f.you ? '✓' : '–'}</span><span className="min-w-0 flex-1"><span className="font-semibold">{f.name}</span><span className="block text-sm text-slate-500">{f.plain}</span></span><span className="text-sm text-slate-500">{f.rivals} nearby</span></li>)}</ul></Card>
        <Card><h2 className="h-section mb-1">Where your revenue comes from today</h2><p className="muted mb-3">From your own treatment history, last 12 months.</p>
          <ul className="space-y-2">{data.yourMix.map((m) => <li key={m.name}><div className="flex justify-between text-sm"><span>{m.name}</span><span className="tabular-nums text-slate-500">{m.share}%</span></div><div className="mt-1 h-2 rounded-full bg-stone-100"><div className="h-full rounded-full bg-brand-600" style={{ width: `${(m.share / maxShare) * 100}%` }} /></div></li>)}</ul></Card>
      </div>
      <Card className="overflow-x-auto"><h2 className="h-section mb-3">Every service</h2>
        <table className="w-full min-w-[620px] text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Service</th><th className="pb-2 text-right font-semibold">Interest</th><th className="pb-2 text-right font-semibold">This year</th><th className="pb-2 text-center font-semibold">You</th><th className="pb-2 text-right font-semibold">Nearby offering it</th><th className="pb-2 font-semibold"></th></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.service} className="border-t border-stone-100"><td className="py-2 font-semibold">{r.name}</td><td className="text-right tabular-nums">{r.interest}</td><td className={`text-right tabular-nums ${r.trendPct > 0 ? 'text-emerald-700' : r.trendPct < 0 ? 'text-rose-700' : ''}`}>{r.trendPct > 0 ? '+' : ''}{r.trendPct}%</td><td className="text-center">{r.youOffer ? '✓' : <span className="text-slate-300">–</span>}</td><td className="text-right tabular-nums">{r.rivalsOffering} of {r.rivals}</td><td className="pl-3 text-right"><Pill tone={VERDICT[r.verdict].tone}>{VERDICT[r.verdict].label}</Pill></td></tr>)}</tbody></table>
        <p className="muted mt-3">Source: {data.source}. Interest is an index from 0 to 100, not a count of people.</p>
        {data.sources.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer text-brand-700">Sources ({data.sources.length})</summary><ul className="mt-1 list-disc pl-5 text-slate-600">{data.sources.map((s) => <li key={s.url}><a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul></details>}
      </Card>
    </div>
  );
}
