// Create: pick what to make, get a first draft in seconds, then edit, approve and publish it.
import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, shortDate, type PieceC, type Kind, type ChannelKey, type PrintFormat, type Idea } from '../lib/api';
import { Card, Pill, Spinner, ErrorNote, PageHeader, Modal, useLoad } from '../components/ui';
import PieceEditor, { StagePill } from './PieceEditor';

const KINDS: { key: Kind; icon: string; label: string; plain: string }[] = [
  { key: 'social', icon: '📱', label: 'Social post', plain: 'Facebook, Instagram, Google and more, with a picture' },
  { key: 'video', icon: '🎬', label: 'Short video', plain: 'A 15 to 25 second upright video for Reels and TikTok' },
  { key: 'newsletter', icon: '✉️', label: 'Newsletter', plain: 'A monthly email to your patients' },
  { key: 'print', icon: '🖨️', label: 'Print piece', plain: 'Postcard, flyer, door hanger or referral card' },
];
const KIND_ICON: Record<Kind, string> = { social: '📱', video: '🎬', newsletter: '✉️', print: '🖨️' };
type AiIdea = { title: string; angle: string; pillar: string; kind: Kind; why: string };

function NewPiece({ ctx, kind, onClose, onMade }: { ctx: Ctx; kind: Kind; onClose: () => void; onMade: (p: PieceC, note: string) => void }) {
  const [mode, setMode] = useState<'topic' | 'own'>('topic'); const [topicKey, setTopicKey] = useState(ctx.catalog.topics[0]?.key ?? ''); const [title, setTitle] = useState(''); const [angle, setAngle] = useState('');
  const [channels, setChannels] = useState<ChannelKey[]>(['facebook', 'instagram', 'google']); const [format, setFormat] = useState<PrintFormat>('postcard'); const [useAi, setUseAi] = useState(ctx.status.ai.available);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const k = KINDS.find((x) => x.key === kind)!;
  const make = async () => {
    if (mode === 'own' && !title.trim()) { setErr('Tell us in a few words what it is about.'); return; }
    setBusy(true); setErr('');
    try { const r = await api.generate({ kind, ...(mode === 'topic' ? { topicKey } : { title: title.trim(), angle: angle.trim() || undefined }), ...(kind === 'social' ? { channels } : {}), ...(kind === 'print' ? { format } : {}), useAi }); onMade(r.piece, r.note); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Modal title={`New ${k.label.toLowerCase()}`} onClose={onClose}>
      <div className="mb-4 flex gap-2" role="tablist">
        <button role="tab" aria-selected={mode === 'topic'} className={`btn btn-sm ${mode === 'topic' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode('topic')}>Pick a topic</button>
        <button role="tab" aria-selected={mode === 'own'} className={`btn btn-sm ${mode === 'own' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMode('own')}>Use my own words</button>
      </div>
      {mode === 'topic' ? (
        <label className="mb-4 block"><span className="label">What is it about?</span>
          <select className="input" value={topicKey} onChange={(e) => setTopicKey(e.target.value)}>{ctx.catalog.pillars.map((p) => <optgroup key={p.key} label={p.name}>{ctx.catalog.topics.filter((t) => t.pillar === p.key).map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}</optgroup>)}</select></label>
      ) : (<>
        <label className="mb-3 block"><span className="label">What is it about?</span><input className="input" placeholder="e.g. We now open Saturdays" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="mb-4 block"><span className="label">Anything it should say? <span className="font-normal text-slate-400">optional</span></span><textarea className="input min-h-[80px]" placeholder="e.g. Saturdays 8 to 1 from March. Dr. Patel and one hygienist. Book online." value={angle} onChange={(e) => setAngle(e.target.value)} /></label>
      </>)}
      {kind === 'social' && <fieldset className="mb-4"><legend className="label">Where will you post it?</legend><div className="flex flex-wrap gap-2">{ctx.catalog.channels.filter((c) => c.key !== 'youtube' && c.key !== 'tiktok').map((c) => { const on = channels.includes(c.key); return <label key={c.key} className={`btn btn-sm cursor-pointer ${on ? 'btn-primary' : 'btn-ghost'}`}><input type="checkbox" className="sr-only" checked={on} onChange={() => setChannels(on ? channels.filter((x) => x !== c.key) : [...channels, c.key])} />{c.label}</label>; })}</div></fieldset>}
      {kind === 'print' && <fieldset className="mb-4"><legend className="label">What kind?</legend><div className="grid gap-2 sm:grid-cols-2">{ctx.catalog.printFormats.map((f) => <label key={f.key} className={`cursor-pointer rounded-xl border p-3 ${format === f.key ? 'border-brand-600 bg-brand-50' : 'border-stone-200'}`}><input type="radio" name="format" className="sr-only" checked={format === f.key} onChange={() => setFormat(f.key)} /><span className="font-semibold">{f.label}</span> <span className="text-sm text-slate-500">{f.size}</span><span className="block text-sm text-slate-500">{f.use}</span></label>)}</div></fieldset>}
      <label className={`mb-4 flex items-start gap-3 rounded-xl border p-3 ${ctx.status.ai.available ? 'border-stone-200' : 'border-stone-200 bg-stone-50 text-slate-400'}`}>
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-teal-700" disabled={!ctx.status.ai.available} checked={useAi && ctx.status.ai.available} onChange={(e) => setUseAi(e.target.checked)} />
        <span><span className="font-semibold">✨ Write it with AI, in your practice's voice</span><span className="block text-sm">{ctx.status.ai.available ? 'Takes about half a minute. Leave it off for an instant draft from the built-in library.' : `AI is not connected, so the draft comes from the built-in library. ${ctx.status.ai.reason ?? ''}`}</span></span>
      </label>
      {err && <ErrorNote error={err} />}
      <div className="flex justify-end gap-2"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || (kind === 'social' && channels.length === 0)} onClick={() => void make()}>{busy ? (useAi && ctx.status.ai.available ? 'Writing…' : 'Making…') : 'Make the draft'}</button></div>
    </Modal>
  );
}

function PieceCard({ p, onOpen }: { p: PieceC; onOpen: () => void }) {
  const problems = p.checks.filter((c) => c.level === 'block').length;
  return (
    <button onClick={onOpen} className="card w-full p-3 text-left transition hover:border-brand-500 hover:shadow-pop">
      <div className="flex items-start gap-2"><span aria-hidden className="text-lg">{KIND_ICON[p.kind]}</span><span className="min-w-0 flex-1 font-semibold leading-snug text-slate-900">{p.title}</span></div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {p.scheduledFor && <span>📅 {shortDate(p.scheduledFor)}</span>}
        {p.stage === 'posted' && <span>{p.published.length} {p.published.length === 1 ? 'place' : 'places'}</span>}
        {problems > 0 && <Pill tone="red">{problems} to fix</Pill>}
        {p.by === 'ai' && <Pill tone="blue">AI</Pill>}
      </div>
    </button>
  );
}

export default function StudioPage({ ctx }: { ctx: Ctx }) {
  const { data, error, reload } = useLoad(api.content); const ideas = useLoad(api.ideas);
  const [making, setMaking] = useState<Kind | null>(null); const [open, setOpen] = useState<{ piece: PieceC; note?: string } | null>(null);
  const [busyIdea, setBusyIdea] = useState(''); const [err, setErr] = useState(''); const [aiIdeas, setAiIdeas] = useState<AiIdea[] | null>(null); const [aiBusy, setAiBusy] = useState(false);
  useEffect(() => { if (ctx.param && data && !open) { const p = data.pieces.find((x) => x.id === ctx.param); if (p) setOpen({ piece: p }); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ctx.param, data]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const fromIdea = async (i: Idea | AiIdea, key: string) => {
    setBusyIdea(key); setErr('');
    try { const r = await api.generate('topicKey' in i ? { kind: i.kind, topicKey: i.topicKey, pillar: i.pillar, angle: i.angle, scheduledFor: i.scheduledFor, eventId: i.eventId, title: i.title } : { kind: i.kind, title: i.title, angle: i.angle, pillar: i.pillar, useAi: true }); setOpen({ piece: r.piece, note: r.note }); reload(); ideas.reload(); }
    catch (e) { setErr((e as Error).message); } finally { setBusyIdea(''); }
  };
  const moreIdeas = async () => { setAiBusy(true); setErr(''); try { setAiIdeas((await api.aiIdeas()).ideas); } catch (e) { setErr((e as Error).message); } finally { setAiBusy(false); } };
  const cols: { key: string; label: string; hint: string; items: PieceC[] }[] = [
    { key: 'draft', label: 'Drafts', hint: 'Still being written', items: data.pieces.filter((p) => p.stage === 'draft' || p.stage === 'idea') },
    { key: 'ready', label: 'Approved', hint: 'Ready to publish', items: data.pieces.filter((p) => p.stage === 'ready') },
    { key: 'posted', label: 'Published', hint: 'Out in the world', items: data.pieces.filter((p) => p.stage === 'posted') },
  ];
  const s = data.strategy;
  return (
    <div>
      <PageHeader title="Create" sub="Choose what to make. You get a first draft in seconds, you change anything you like, and nothing goes out until you approve it." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {KINDS.map((k) => <button key={k.key} onClick={() => setMaking(k.key)} className="card p-4 text-left transition hover:border-brand-500 hover:shadow-pop"><div className="text-3xl" aria-hidden>{k.icon}</div><div className="mt-2 text-lg font-bold text-slate-900">{k.label}</div><div className="text-sm text-slate-500">{k.plain}</div></button>)}
      </div>
      {err && <ErrorNote error={err} />}

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="h-section">Ideas for you this week</h2>
            <button className="btn btn-ghost btn-sm" disabled={!ctx.status.ai.available || aiBusy} title={ctx.status.ai.available ? '' : ctx.status.ai.reason} onClick={() => void moreIdeas()}>{aiBusy ? 'Thinking…' : '✨ More ideas from AI'}</button></div>
          {!ideas.data ? <Spinner /> : (
            <ul className="divide-y divide-stone-100">
              {[...(aiIdeas ?? []).map((i, n) => ({ i, key: 'ai' + n, ai: true })), ...ideas.data.ideas.map((i, n) => ({ i, key: 'id' + n, ai: false }))].map(({ i, key, ai }) => (
                <li key={key} className="flex flex-wrap items-center gap-3 py-3">
                  <span aria-hidden className="text-xl">{KIND_ICON[i.kind]}</span>
                  <span className="min-w-0 flex-1"><span className="font-semibold text-slate-900">{i.title}</span>{ai && <span className="ml-2"><Pill tone="blue">AI</Pill></span>}<span className="block text-sm text-slate-500">{i.why}</span></span>
                  <button className="btn btn-ghost btn-sm" disabled={!!busyIdea} onClick={() => void fromIdea(i, key)}>{busyIdea === key ? 'Making…' : 'Make this'}</button>
                </li>))}
              {ideas.data.ideas.length === 0 && !aiIdeas?.length && <li className="muted py-3">You are all caught up. Pick something to make above.</li>}
            </ul>)}
        </Card>
        <Card>
          <h2 className="h-section">This month's balance</h2>
          <p className="muted mb-3">A healthy month mixes five kinds of message. About {s.volume} pieces is plenty.</p>
          <ul className="space-y-3">{s.mix.map((m) => (
            <li key={m.key}><div className="flex justify-between text-sm"><span className="font-semibold text-slate-700">{m.name}</span><span className="tabular-nums text-slate-500">{m.count} of {m.target}</span></div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100" role="img" aria-label={`${m.name}: ${m.count} of ${m.target}`}><div className={`h-full rounded-full ${m.count >= m.target ? 'bg-emerald-500' : 'bg-brand-600'}`} style={{ width: `${Math.min(100, (m.count / Math.max(1, m.target)) * 100)}%` }} /></div></li>))}</ul>
        </Card>
      </div>

      <h2 className="h-section mb-3">Your pieces</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        {cols.map((c) => (
          <section key={c.key} className="rounded-2xl bg-stone-100 p-3" aria-label={c.label}>
            <div className="mb-3 flex items-baseline justify-between px-1"><h3 className="font-bold text-slate-800">{c.label} <span className="font-normal text-slate-400">{c.items.length}</span></h3><span className="text-xs text-slate-500">{c.hint}</span></div>
            <div className="space-y-2">{c.items.map((p) => <PieceCard key={p.id} p={p} onOpen={() => setOpen({ piece: p })} />)}{c.items.length === 0 && <p className="px-1 py-4 text-center text-sm text-slate-400">Nothing here yet</p>}</div>
          </section>))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-500"><StagePill stage="draft" /> you are still editing <StagePill stage="ready" /> you signed off <StagePill stage="posted" /> it went out</div>

      {making && <NewPiece ctx={ctx} kind={making} onClose={() => setMaking(null)} onMade={(piece, note) => { setMaking(null); setOpen({ piece, note }); reload(); }} />}
      {open && <PieceEditor key={open.piece.id} ctx={ctx} initial={open.piece} note={open.note} onClose={() => { setOpen(null); reload(); ideas.reload(); if (ctx.param) ctx.go('create'); }} />}
    </div>
  );
}
