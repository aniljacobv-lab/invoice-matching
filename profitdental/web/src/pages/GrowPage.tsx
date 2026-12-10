import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, shortDate, type Playbook, type Partner, type LocalEvent } from '../lib/api';
import { Card, Pill, Spinner, ErrorNote, PageHeader, Modal, CopyButton, AiButton, useLoad } from '../components/ui';

const EFFORT = { low: 'Easy', medium: 'Some work', high: 'A project' } as const;
const STATUSES: { key: LocalEvent['status']; label: string }[] = [{ key: 'watching', label: 'Thinking about it' }, { key: 'attending', label: 'Going' }, { key: 'sponsoring', label: 'Sponsoring' }, { key: 'hosting', label: 'Hosting' }, { key: 'skip', label: 'Not this one' }];

function PlaybookCard({ p, ctx }: { p: Playbook; ctx: Ctx }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const make = async () => { if (!p.make) return; setBusy(true); setErr(''); try { const r = await api.generate({ kind: p.make.kind, topicKey: p.make.topicKey, ...(p.make.format ? { format: p.make.format } : {}) }); ctx.go('create', r.piece.id); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-2"><h3 className="text-base font-bold text-slate-900">{p.name}</h3><span className="shrink-0 text-sm font-bold text-slate-400" title="Relative cost">{p.cost}</span></div>
      <p className="mt-1 flex-1 text-sm text-slate-600">{p.plain}</p>
      <div className="mt-3 flex flex-wrap gap-2"><Pill tone={p.effort === 'low' ? 'green' : p.effort === 'medium' ? 'amber' : 'gray'}>{EFFORT[p.effort]}</Pill><Pill>{p.speed}</Pill></div>
      <p className="mt-2 text-sm text-slate-500"><strong>Best for:</strong> {p.bestFor}</p>
      {open && <div className="mt-3 rounded-xl bg-stone-50 p-3 text-sm"><ol className="list-decimal space-y-1 pl-5 text-slate-700">{p.steps.map((s) => <li key={s}>{s}</li>)}</ol><p className="mt-2 text-slate-600"><strong>How you know it worked:</strong> {p.measure}</p></div>}
      {err && <ErrorNote error={err} />}
      <div className="mt-4 flex flex-wrap gap-2"><button className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the steps' : 'Show the steps'}</button>{p.make && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void make()}>{busy ? 'Making…' : p.make.label}</button>}</div>
    </Card>
  );
}

function Letter({ partner, onClose }: { partner: Partner; onClose: () => void }) {
  const [to, setTo] = useState(''); const [letter, setLetter] = useState(''); const [err, setErr] = useState('');
  const write = async () => { setErr(''); try { setLetter((await api.letter(partner.key, to)).letter); } catch (e) { setErr((e as Error).message); } };
  return (
    <Modal title={`Introduce yourself: ${partner.who}`} onClose={onClose}>
      <label className="mb-3 block"><span className="label">Who is it going to? <span className="font-normal text-slate-400">a name, or the business</span></span><div className="flex gap-2"><input className="input" placeholder="e.g. Dr. Alvarez" value={to} onChange={(e) => setTo(e.target.value)} /><button className="btn btn-primary" onClick={() => void write()}>Write the letter</button></div></label>
      {err && <ErrorNote error={err} />}
      {letter && <><textarea className="input min-h-[320px] font-sans" value={letter} onChange={(e) => setLetter(e.target.value)} aria-label="Letter" /><div className="mt-3 flex justify-end"><CopyButton text={letter} label="Copy the letter" className="btn btn-primary" /></div></>}
    </Modal>
  );
}

function AddEvent({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [e, setE] = useState({ name: '', start: '', end: '', where: '', kind: 'community', url: '' }); const [err, setErr] = useState('');
  const save = async () => { try { await api.addEvent({ ...e, end: e.end || e.start }); onSaved(); } catch (x) { setErr((x as Error).message); } };
  return (
    <Modal title="Add an event" onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2"><span className="label">Event name</span><input className="input" value={e.name} onChange={(x) => setE({ ...e, name: x.target.value })} /></label>
        <label><span className="label">Starts</span><input type="date" className="input" value={e.start} onChange={(x) => setE({ ...e, start: x.target.value })} /></label>
        <label><span className="label">Ends <span className="font-normal text-slate-400">optional</span></span><input type="date" className="input" value={e.end} onChange={(x) => setE({ ...e, end: x.target.value })} /></label>
        <label className="sm:col-span-2"><span className="label">Where</span><input className="input" value={e.where} onChange={(x) => setE({ ...e, where: x.target.value })} /></label>
        <label className="sm:col-span-2"><span className="label">Link <span className="font-normal text-slate-400">optional</span></span><input className="input" placeholder="https://" value={e.url} onChange={(x) => setE({ ...e, url: x.target.value })} /></label>
      </div>
      {err && <ErrorNote error={err} />}
      <div className="mt-5 flex justify-end gap-2"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => void save()}>Add event</button></div>
    </Modal>
  );
}

function EventRow({ e, ctx, onChange }: { e: LocalEvent; ctx: Ctx; onChange: () => void }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const plan = async () => { setBusy(true); setMsg(''); try { const r = await api.planEvent(e.id); setMsg(r.pieces.length ? `${r.pieces.length} drafts are waiting in Create.` : 'The posts for this event are already in Create.'); onChange(); } catch (x) { setMsg((x as Error).message); } finally { setBusy(false); } };
  return (
    <li className={`py-4 ${e.status === 'skip' ? 'opacity-50' : ''}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-16 shrink-0 rounded-xl bg-brand-50 py-2 text-center"><div className="text-xs font-bold uppercase text-brand-700">{new Date(e.start + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</div><div className="text-2xl font-bold leading-none text-brand-900">{Number(e.start.slice(8, 10))}</div></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-slate-900">{e.name}</h3><Pill tone={e.source === 'ai-research' ? 'blue' : e.source === 'you' ? 'teal' : 'gray'}>{e.source === 'ai-research' ? 'AI web research' : e.source === 'you' ? 'Added by you' : 'Sample'}</Pill></div>
          <div className="text-sm text-slate-500">{e.where}{e.end !== e.start ? ` · until ${shortDate(e.end)}` : ''}{e.url && <> · <a className="underline" href={e.url} target="_blank" rel="noreferrer">details</a></>}</div>
          {e.why && <p className="mt-1 text-sm text-slate-700">{e.why}</p>}
          {e.idea && <p className="mt-1 text-sm text-slate-600"><strong>Idea:</strong> {e.idea}</p>}
          {msg && <p className="mt-1 text-sm text-brand-800">{msg} {msg.includes('Create') && <a className="underline" href="#/create">Open Create</a>}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          <select className="input !min-h-[34px] !w-auto !py-0 text-sm" aria-label={`Your plan for ${e.name}`} value={e.status} onChange={async (x) => { await api.eventStatus(e.id, x.target.value as LocalEvent['status']); onChange(); }}>{STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
          {e.status !== 'skip' && e.status !== 'watching' && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void plan()}>{busy ? 'Drafting…' : e.postIds.length ? 'Posts drafted ✓' : 'Draft the posts'}</button>}
        </div>
      </div>
    </li>
  );
}

export default function GrowPage({ ctx }: { ctx: Ctx }) {
  const { data, error, reload } = useLoad(api.grow);
  const tab: 'ideas' | 'events' | 'partners' = ctx.param === 'events' || ctx.param === 'partners' ? ctx.param : 'ideas';   // the tab is in the address, so a link can open one
  const [letter, setLetter] = useState<Partner | null>(null); const [adding, setAdding] = useState(false); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  useEffect(() => { setLetter(null); setAdding(false); }, [ctx.param]);   // a window opened on one tab does not follow you to the next
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const find = async () => { setBusy(true); setNote(''); try { const r = await api.researchEvents(); setNote(r.found ? `Found ${r.found} events near ${ctx.practice.city}.` : 'No new events found this time.'); reload(); } catch (e) { setNote((e as Error).message); } finally { setBusy(false); } };
  const TABS = [{ key: 'ideas', label: 'Reach more people', n: data.playbooks.length }, { key: 'events', label: 'Local events', n: data.events.filter((e) => e.status !== 'skip').length }, { key: 'partners', label: 'Team up', n: data.partners.length }] as const;
  return (
    <div>
      <PageHeader title="Grow" sub="Proven ways to reach a whole neighbourhood, events worth showing up at, and other practices and businesses worth teaming up with." />
      <div className="mb-5 flex flex-wrap gap-2" role="tablist">{TABS.map((t) => <a key={t.key} role="tab" aria-selected={tab === t.key} href={`#/grow/${t.key}`} className={`btn ${tab === t.key ? 'btn-primary' : 'btn-ghost'}`}>{t.label} <span className="opacity-70">{t.n}</span></a>)}</div>

      {tab === 'ideas' && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.playbooks.map((p) => <PlaybookCard key={p.key} p={p} ctx={ctx} />)}</div>}

      {tab === 'events' && <Card>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="h-section">Coming up near {ctx.practice.city}</h2><div className="flex flex-wrap gap-2"><AiButton available={ctx.status.ai.available} reason={ctx.status.ai.reason} busy={busy} onClick={() => void find()}>{busy ? 'Searching… about a minute' : 'Find events near me'}</AiButton><button className="btn btn-primary" onClick={() => setAdding(true)}>+ Add an event</button></div></div>
        {note && <p className="mt-2 text-sm text-brand-800">{note}</p>}
        {data.events.some((e) => e.source === 'sample') && <p className="muted mt-2">Events marked Sample are examples. Add the real ones from your town's calendar, school district and chamber of commerce.</p>}
        <ul className="mt-2 divide-y divide-stone-100">{data.events.map((e) => <EventRow key={e.id} e={e} ctx={ctx} onChange={reload} />)}</ul>
        {data.events.length === 0 && <p className="muted py-6 text-center">No upcoming events yet.</p>}
      </Card>}

      {tab === 'partners' && <div className="grid gap-4 md:grid-cols-2">{data.partners.map((p) => (
        <Card key={p.key}><div className="flex items-start justify-between gap-2"><h3 className="text-base font-bold text-slate-900">{p.who}</h3><Pill tone={p.fit === 'strong' ? 'green' : 'gray'}>{p.fit === 'strong' ? 'Strong fit' : 'Good fit'}</Pill></div>
          <p className="mt-1 text-sm text-slate-600">{p.why}</p>{p.near && <p className="mt-1 text-sm text-slate-500">Near you: {p.near}</p>}
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div className="rounded-lg bg-stone-50 p-2"><dt className="font-semibold text-slate-500">You give</dt><dd>{p.give}</dd></div><div className="rounded-lg bg-stone-50 p-2"><dt className="font-semibold text-slate-500">You get</dt><dd>{p.get}</dd></div></dl>
          <p className="mt-3 text-sm"><strong>First step:</strong> {p.firstStep}</p>
          <button className="btn btn-primary btn-sm mt-3" onClick={() => setLetter(p)}>Write the introduction</button></Card>))}</div>}

      {letter && <Letter partner={letter} onClose={() => setLetter(null)} />}
      {adding && <AddEvent onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </div>
  );
}
