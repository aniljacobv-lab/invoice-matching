import { useState } from 'react';
import type { Ctx } from '../App';
import { api, money } from '../lib/api';
import { Card, Pill, Spinner, ErrorNote, PageHeader, Modal, CopyButton, AiButton, useLoad } from '../components/ui';

type Post = { title: string; body: string; questions: string[]; payNote: string };

export default function TeamPage({ ctx }: { ctx: Ctx }) {
  const { data, error, reload } = useLoad(api.team);
  const [post, setPost] = useState<Post | null>(null); const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const openPost = async (role: string) => { setErr(''); try { setPost(await api.jobPost(role)); } catch (e) { setErr((e as Error).message); } };
  const research = async (role: string) => { setBusy(role); setErr(''); try { await api.researchPay(role); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); } };
  const unit = (n: number, u: 'hour' | 'year') => (u === 'hour' ? `$${n.toFixed(2)}/hr` : money(n));
  return (
    <div>
      <PageHeader title="Team & pay" sub="Whether it is time to hire, what each role should be paid, how to pay an associate, and a job post ready to publish." />
      {err && <ErrorNote error={err} />}
      <h2 className="h-section mb-3">Is it time to hire?</h2>
      <div className="mb-6 grid gap-4 md:grid-cols-3">{data.readiness.map((r) => (
        <Card key={r.role} className="flex flex-col"><div className="mb-2"><Pill tone={r.verdict === 'hire now' ? 'red' : r.verdict === 'plan for it' ? 'amber' : 'gray'}>{r.verdict === 'hire now' ? 'Hire now' : r.verdict === 'plan for it' ? 'Plan for it' : 'Not yet'}</Pill></div>
          <h3 className="text-base font-bold text-slate-900">{r.title}</h3><p className="mt-1 text-sm font-semibold text-slate-700">{r.headline}</p>
          <ul className="mt-2 flex-1 list-disc space-y-1 pl-5 text-sm text-slate-600">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
          <button className="btn btn-ghost btn-sm mt-4 self-start" onClick={() => void openPost(r.role)}>Write the job post</button></Card>))}</div>

      <Card className="mb-6 overflow-x-auto">
        <h2 className="h-section">What to pay</h2><p className="muted mb-3">{data.pay.adjustment}</p>
        <table className="w-full min-w-[680px] text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Role</th><th className="pb-2 text-right font-semibold">Typical (median)</th><th className="pb-2 text-right font-semibold">Planning range</th><th className="pb-2 pl-4 font-semibold">In your area right now</th><th></th></tr></thead>
          <tbody>{data.pay.rows.map((r) => { const local = data.research[r.role]; return (
            <tr key={r.role} className="border-t border-stone-100 align-top"><td className="py-3"><div className="font-semibold text-slate-900">{r.title}</div><div className="max-w-xs text-slate-500">{r.note}</div></td>
              <td className="py-3 text-right tabular-nums">{r.median ? <><div className="font-bold">{money(r.median)}</div>{r.hourly && <div className="text-slate-500">${r.hourly.toFixed(2)}/hr</div>}</> : <span className="text-slate-400">not loaded</span>}</td>
              <td className="py-3 text-right tabular-nums">{r.low && r.high ? `${money(r.low)} – ${money(r.high)}` : <span className="text-slate-400">–</span>}</td>
              <td className="py-3 pl-4">{local ? <div><div className="font-semibold tabular-nums">{local.low != null && local.high != null ? `${unit(local.low, local.unit)} – ${unit(local.high, local.unit)}` : 'No clear range found'} <Pill tone="blue">AI web research</Pill></div><div className="max-w-sm text-slate-600">{local.basis}</div>
                {local.sources.length > 0 && <details className="text-slate-500"><summary className="cursor-pointer text-brand-700">Sources ({local.sources.length})</summary><ul className="list-disc pl-5">{local.sources.map((s) => <li key={s.url}><a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul></details>}</div> : <span className="text-slate-400">Not researched yet</span>}</td>
              <td className="py-3 text-right"><AiButton available={ctx.status.ai.available} reason={ctx.status.ai.reason} busy={busy === r.role} onClick={() => void research(r.role)}>{busy === r.role ? 'Researching…' : 'Research local pay'}</AiButton></td></tr>); })}</tbody></table>
        <p className="muted mt-3">Typical pay: {data.pay.rows.find((r) => r.median)?.source}. The planning range is 15% under to 20% over the adjusted median: a starting point for a conversation, not a quote. Roles marked "not loaded" have no verified national figure here; use local research for those.</p>
      </Card>

      <h2 className="h-section mb-3">Three ways to pay an associate dentist</h2>
      <div className="grid gap-4 md:grid-cols-3">{data.associateModels.map((m) => <Card key={m.name}><h3 className="text-base font-bold text-slate-900">{m.name}</h3><p className="mt-1 text-sm text-slate-700">{m.how}</p><p className="mt-2 text-sm text-emerald-800"><strong>Good:</strong> {m.good}</p><p className="mt-1 text-sm text-amber-800"><strong>Watch:</strong> {m.watch}</p></Card>)}</div>
      <p className="muted mt-4">Pay, classification and contract terms vary by state. Have an attorney who works with dental practices review any associate agreement before you sign it.</p>

      {post && <Modal title={post.title} onClose={() => setPost(null)}>
        <textarea className="input min-h-[320px]" value={post.body} onChange={(e) => setPost({ ...post, body: e.target.value })} aria-label="Job post" />
        <p className="muted mt-2">{post.payNote}</p>
        <div className="mt-3 flex justify-end"><CopyButton text={post.body} label="Copy the job post" className="btn btn-primary" /></div>
        <h3 className="h-section mb-2 mt-5">Five questions to ask at interview</h3><ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">{post.questions.map((q) => <li key={q}>{q}</li>)}</ol>
      </Modal>}
    </div>
  );
}
