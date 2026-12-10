import { useState } from 'react';
import type { Ctx, PageKey } from '../App';
import { api, money, shortDate, type Agents, type Action, type What, type Stage, type Kpi, type SeatKey, type AgentAnswer, type Answered, type PanelVoice, type LedgerEvent } from '../lib/api';
import { Card, Stat, Pill, SampleNote, Spinner, ErrorNote, PageHeader, Modal, AiButton, useLoad } from '../components/ui';

const SAID: Record<What, string> = { approved: 'Approved', adjusted: 'Approved with a change', skipped: 'Not now', done: 'Done', undone: 'Undone', shadow: 'Noted', used: 'Used', unused: 'Not used' };
const WHY_NOT = ['Not this month', 'Already doing it', 'Not right for us', 'Costs too much', 'No time'];

/** one suggestion, with its reasons and the answers its stage allows */
function Ask({ a, org, n, busy, onAnswer, go }: { a: Action; org: Agents; n: number; busy: boolean; onAnswer: (what: What, extra?: { reason?: string; note?: string }) => void; go: Ctx['go'] }) {
  const [mode, setMode] = useState<'' | 'no' | 'change'>(''); const [text, setText] = useState('');
  const seat = org.seats.find((s) => s.key === a.seat)!; const answers = org.answers[a.stage]; const no: What = answers.includes('unused') ? 'unused' : 'skipped';
  const [page, ...param] = a.link.split('/');
  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-800" aria-label={`Number ${n}`}>{n}</span>
        <div className="min-w-0 flex-1 basis-64">
          <div className="mb-1 flex flex-wrap items-center gap-2"><Pill tone="teal"><span aria-hidden>{seat.icon}</span> {seat.title}</Pill>{a.aligned && <Pill tone="green">Your priority</Pill>}{a.conflicts.length > 0 && <Pill tone="amber">Agents disagree</Pill>}</div>
          <h3 className="text-lg font-bold leading-snug text-slate-900">{a.title}</h3>
          <p className="mt-1 text-[15px] text-slate-600">{a.why}</p>
        </div>
        {a.value > 0 && <div className="text-right"><div className="text-2xl font-bold tabular-nums text-brand-700">{money(a.value)}</div><div className="text-xs text-slate-500">likely worth</div></div>}
      </div>
      <dl className="mt-3 space-y-1 text-sm text-slate-600">
        <div><dt className="inline font-semibold text-slate-700">Why it is number {n}: </dt><dd className="inline">{a.reason}.</dd></div>
        <div><dt className="sr-only">Why you are asked</dt><dd>{a.guardrailWhy}</dd></div>
        {a.conflicts.map((c) => <div key={c.with} className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><dt className="inline font-semibold">Disagrees with “{c.title}”: </dt><dd className="inline">{c.note}</dd></div>)}
        {a.precedents.map((p, i) => <div key={i}><dt className="inline font-semibold text-slate-700">{shortDate(p.day)}: </dt><dd className="inline">{p.said}</dd></div>)}
      </dl>
      {mode === '' ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {answers.includes('approved') && <button className="btn btn-primary" disabled={busy} onClick={() => onAnswer('approved')}>Approve</button>}
          {answers.includes('used') && <button className="btn btn-primary" disabled={busy} onClick={() => onAnswer('used')}>I used it</button>}
          {answers.includes('shadow') && <button className="btn btn-primary" disabled={busy} onClick={() => onAnswer('shadow')}>Noted</button>}
          {answers.includes('adjusted') && <button className="btn btn-ghost" disabled={busy} onClick={() => { setMode('change'); setText(''); }}>Approve with a change</button>}
          <button className="btn btn-ghost" disabled={busy} onClick={() => { setMode('no'); setText(''); }}>{no === 'unused' ? 'Not used' : 'Not now'}</button>
          <button className="ml-auto text-sm font-semibold text-brand-700 underline" onClick={() => go(page as PageKey, param.join('/'))}>See the detail →</button>
        </div>
      ) : (
        <div className="mt-4 rounded-xl bg-stone-50 p-3">
          <label className="label" htmlFor={`t-${a.id}`}>{mode === 'no' ? 'Why not? The agent hears it next time.' : 'What did you change? The agent learns it.'}</label>
          {mode === 'no' && <div className="mb-2 flex flex-wrap gap-2">{WHY_NOT.map((w) => <button key={w} type="button" className={`btn btn-sm ${text === w ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setText(w)}>{w}</button>)}</div>}
          <input id={`t-${a.id}`} className="input" value={text} maxLength={300} placeholder={mode === 'no' ? 'Or say it in your own words' : 'For example: half the list this week, the rest next month'} onChange={(e) => setText(e.target.value)} />
          <div className="mt-3 flex gap-2"><button className="btn btn-primary btn-sm" disabled={busy || !text.trim()} onClick={() => onAnswer(mode === 'no' ? no : 'adjusted', mode === 'no' ? { reason: text } : { note: text })}>Save my answer</button><button className="btn btn-ghost btn-sm" onClick={() => setMode('')}>Back</button></div>
        </div>
      )}
    </li>
  );
}

/** a question to the agents: one answer, or every connected model side by side */
function AskAgents({ ctx }: { ctx: Ctx }) {
  const ai = ctx.status.ai; const [q, setQ] = useState(''); const [busy, setBusy] = useState<'' | 'one' | 'all'>(''); const [err, setErr] = useState('');
  const [one, setOne] = useState<{ answer: AgentAnswer; by: Answered | null } | null>(null); const [panel, setPanel] = useState<{ voices: PanelVoice[]; best: string | null } | null>(null);
  const connected = ai.providers.filter((p) => p.connected);
  const run = async (all: boolean) => { setBusy(all ? 'all' : 'one'); setErr(''); setOne(null); setPanel(null); try { if (all) setPanel(await api.askPanel(q)); else setOne(await api.ask(q)); await ctx.refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); } };
  const Answer = ({ a }: { a: AgentAnswer }) => <><p className="text-[15px] leading-relaxed text-slate-800">{a.answer}</p><p className="mt-2 text-sm"><strong className="text-slate-800">First step:</strong> <span className="text-slate-600">{a.firstStep}</span></p><p className="mt-1 text-sm"><strong className="text-slate-800">Watch out:</strong> <span className="text-slate-600">{a.watchOut}</span></p></>;
  return (
    <Card className="mb-6">
      <h2 className="h-section mb-1">Ask your agents</h2>
      <p className="muted mb-3">A question in your own words, answered from the figures on this page. The model sees totals and counts, never a patient.</p>
      <label className="sr-only" htmlFor="ask-q">Your question</label>
      <textarea id="ask-q" className="input min-h-[72px]" maxLength={600} placeholder="For example: should I add a hygiene day, or fill the chairs I have first?" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <AiButton available={ai.available && q.trim().length >= 3} reason={ai.available ? 'Type a question first' : ai.reason} busy={busy === 'one'} onClick={() => void run(false)}>Ask</AiButton>
        {connected.length > 1 && <AiButton available={ai.available && q.trim().length >= 3} reason="Type a question first" busy={busy === 'all'} onClick={() => void run(true)}>Ask all {connected.length} models and compare</AiButton>}
        {!ai.available && <span className="text-sm text-slate-500">No AI model is connected yet. <a className="font-semibold underline" href="#/settings">See how in Settings</a></span>}
      </div>
      {err && <ErrorNote error={err} />}
      {one && <div className="mt-4 rounded-xl border border-stone-200 p-4"><Answer a={one.answer} />
        {one.by && <p className="mt-3 text-xs text-slate-500">Answered by {one.by.name} ({one.by.model}).{one.by.passed.length > 0 && <> Passed over first: {one.by.passed.map((p) => `${p.provider} (${p.why})`).join('; ')}.</>}</p>}</div>}
      {panel && <div className="mt-4 grid gap-3 lg:grid-cols-2">{panel.voices.map((v) => (
        <div key={v.provider} className={`rounded-xl border p-4 ${panel.best === v.provider ? 'border-brand-600 bg-brand-50' : 'border-stone-200'}`}>
          <div className="mb-2 flex flex-wrap items-center gap-2"><strong className="text-slate-900">{v.name}</strong>{v.model && <code className="text-xs text-slate-500">{v.model}</code>}{panel.best === v.provider && <Pill tone="teal">Fullest answer</Pill>}<span className="ml-auto text-xs tabular-nums text-slate-400">{(v.ms / 1000).toFixed(1)} s</span></div>
          {v.answer ? <Answer a={v.answer} /> : <p className="text-sm text-rose-700">{v.error}</p>}
        </div>))}</div>}
    </Card>
  );
}

/** what Centauri holds about one suggestion: each answer, when it was given */
function Ledger({ action, title, onClose }: { action: string; title: string; onClose: () => void }) {
  const { data, error } = useLoad(() => api.agentLedger(action), [action]);
  const when = (t: LedgerEvent['effective_time']) => (t == null ? '' : new Date(typeof t === 'number' ? t : t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }));
  return (
    <Modal title="In the Centauri ledger" onClose={onClose}>
      <p className="mb-3 font-semibold text-slate-900">{title}</p>
      {error && <ErrorNote error={error} />}{!data && !error && <Spinner />}
      {data && (data.events.length === 0 ? <p className="muted">Centauri holds nothing about this suggestion yet.</p> : <>
        <p className="muted mb-2">Subject <code className="text-xs">{data.subject}</code></p>
        <ol className="space-y-2">{data.events.map((e, i) => { const v = (e.value ?? {}) as { what?: What; reason?: string | null; note?: string | null; by?: string | null; worked?: boolean | null };
          return <li key={e.id ?? i} className="rounded-lg border border-stone-200 px-3 py-2 text-sm"><strong className="text-slate-900">{v.what ? SAID[v.what] : 'Recorded'}</strong>{v.worked != null && <> · {v.worked ? 'it worked' : 'it did not work'}</>} <span className="text-slate-500">· {when(e.effective_time)}</span>{(v.reason || v.note) && <span className="block text-slate-600">{v.reason || v.note}</span>}{v.by && <span className="block text-xs text-slate-400">{v.by}</span>}</li>; })}</ol></>)}
    </Modal>
  );
}

export default function AgentsPage({ ctx }: { ctx: Ctx }) {
  const { data: org, error, setData } = useLoad(api.agents);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [more, setMore] = useState(false); const [ledgerFor, setLedgerFor] = useState<{ action: string; title: string } | null>(null);
  if (error) return <ErrorNote error={error} />;
  if (!org) return <Spinner />;
  const answer = async (action: string, what: What, extra: { reason?: string; note?: string; worked?: boolean | null } = {}) => { setBusy(action); setErr(''); try { setData(await api.decide({ action, what, ...extra })); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); } };
  const settings = async (s: Parameters<typeof api.agentSettings>[0]) => { setErr(''); try { setData(await api.agentSettings(s)); } catch (e) { setErr((e as Error).message); } };
  const togglePriority = (k: Kpi) => void settings({ priorities: org.settings.priorities.includes(k) ? org.settings.priorities.filter((x) => x !== k) : [...org.settings.priorities, k] });
  const shown = more ? org.ask : org.ask.slice(0, 5); const list = [...org.todo, ...org.handled]; const ledgerOn = ctx.status.ledger.configured;
  const seatName = (k: SeatKey) => org.seats.find((s) => s.key === k)?.title ?? k;

  return (
    <div>
      <PageHeader title="Your agents" sub="Eight agents watch the practice and get the work ready. They ask; you decide. Every answer is kept, and each agent learns from it." />
      {org.sample && <SampleNote>These suggestions are worked out from the <strong>sample practice</strong>. Your answers here are real and are kept, so you can try it. <a className="font-semibold underline" href="#/settings">Bring in your own patients →</a></SampleNote>}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Waiting for you" value={String(org.ask.length)} hint="suggestions to answer" />
        <Stat label="Likely worth" value={money(org.worth)} hint="if all of them are taken" />
        <Stat label="On your list" value={String(list.length)} hint="approved, not yet done" />
        <Stat label="Agents disagree" value={String(org.conflicts.length)} hint={org.conflicts.length ? 'decide those together' : 'nothing pulling two ways'} />
      </div>
      {err && <ErrorNote error={err} />}

      <h2 className="h-section mb-3">Decisions for you</h2>
      {org.ask.length === 0 ? <Card className="mb-6"><p className="text-slate-600">Nothing is waiting. The agents will ask again when something changes.</p></Card> : <>
        <ol className="mb-3 space-y-4">{shown.map((a, i) => <Ask key={a.id} a={a} org={org} n={i + 1} busy={busy === a.id} go={ctx.go} onAnswer={(what, extra) => void answer(a.id, what, extra)} />)}</ol>
        {org.ask.length > 5 && <button className="btn btn-ghost mb-6" onClick={() => setMore(!more)}>{more ? 'Show only the top five' : `Show all ${org.ask.length}`}</button>}</>}

      {list.length > 0 && <Card className="mb-6">
        <h2 className="h-section mb-1">On your list</h2><p className="muted mb-2">What you approved, and what an agent took on because you let it. Say how it went and the agent learns.</p>
        <ul className="divide-y divide-stone-100">{list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1 basis-64"><div className="font-semibold text-slate-900">{a.title}</div><div className="text-sm text-slate-500">{seatName(a.seat)}{a.status === 'handled' ? ' · taken on for you, inside your limits' : a.since ? ` · approved ${shortDate(a.since)}` : ''}{a.value > 0 && ` · about ${money(a.value)}`}</div></div>
            <button className="btn btn-primary btn-sm" disabled={busy === a.id} onClick={() => void answer(a.id, 'done', { worked: true })}>Done, it worked</button>
            <button className="btn btn-ghost btn-sm" disabled={busy === a.id} onClick={() => void answer(a.id, 'done', { worked: false })}>Done, it did not</button>
            {a.status === 'handled' ? <button className="btn btn-ghost btn-sm" disabled={busy === a.id} onClick={() => void answer(a.id, 'skipped')}>Take it off</button> : <button className="btn btn-ghost btn-sm" disabled={busy === a.id} onClick={() => void answer(a.id, 'undone')}>Undo</button>}
          </li>))}</ul>
      </Card>}

      <AskAgents ctx={ctx} />

      <h2 className="h-section mb-1">The eight agents</h2>
      <p className="muted mb-3">Choose how much each one does on its own. Hiring and anything two agents disagree about always come back to you.</p>
      <div className="mb-6 grid gap-4 md:grid-cols-2">{org.seats.map((s) => (
        <Card key={s.key}>
          <div className="flex items-start gap-3"><span className="text-2xl" aria-hidden>{s.icon}</span>
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-slate-900">{s.title}</h3>{s.open > 0 && <Pill tone="teal">{s.open} waiting</Pill>}</div><p className="mt-1 text-sm text-slate-600">{s.watches}</p></div></div>
          {s.key === 'chief' ? <p className="mt-3 text-sm text-slate-500">{s.top ? <>Top of the list: <strong className="text-slate-700">{s.top}</strong></> : 'Nothing waiting.'}</p> : <>
            <label className="label mt-3" htmlFor={`stage-${s.key}`}>How much it does on its own</label>
            <select id={`stage-${s.key}`} className="input" value={s.stage} onChange={(e) => void settings({ stages: { [s.key]: e.target.value as Stage } })}>{org.stages.map((st) => <option key={st.key} value={st.key}>{st.name}</option>)}</select>
            <p className="mt-1 text-xs text-slate-500">{org.stages.find((st) => st.key === s.stage)!.plain}</p>
            <p className="mt-2 text-sm text-slate-600">{s.learned.note}</p></>}
        </Card>))}</div>

      <Card className="mb-6">
        <h2 className="h-section mb-1">What matters most right now</h2><p className="muted mb-3">Pick what you care about this quarter. Suggestions that serve it move up the list.</p>
        <div className="flex flex-wrap gap-2">{org.kpis.map((k) => <button key={k.key} type="button" aria-pressed={org.settings.priorities.includes(k.key)} title={k.plain} className={`btn btn-sm ${org.settings.priorities.includes(k.key) ? 'btn-primary' : 'btn-ghost'}`} onClick={() => togglePriority(k.key)}>{k.name}</button>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label><span className="label">Dollar limit for “Exceptions only”</span><input type="number" min={0} step={100} className="input" defaultValue={org.settings.limit} onBlur={(e) => { const v = Math.max(0, Math.round(Number(e.target.value) || 0)); if (v !== org.settings.limit) void settings({ limit: v }); }} /><span className="mt-1 block text-xs text-slate-500">Above this, you are always asked.</span></label>
          <label><span className="label">Lowest confidence an agent may act on (0 to 100)</span><input type="number" min={0} max={100} className="input" defaultValue={org.settings.floor} onBlur={(e) => { const v = Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))); if (v !== org.settings.floor) void settings({ floor: v }); }} /><span className="mt-1 block text-xs text-slate-500">Below this, you are always asked.</span></label>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center gap-2"><h2 className="h-section">The record</h2><Pill tone="gray">{org.recorded} kept</Pill>{ledgerOn && <Pill tone={ctx.status.ledger.connected ? 'green' : 'amber'}>{ctx.status.ledger.connected ? 'Also in Centauri' : 'Centauri not reachable'}</Pill>}</div>
        <p className="muted mb-2">Every answer you give, newest first. Nothing is erased: an undo is kept as an undo.</p>
        {org.record.length === 0 ? <p className="text-sm text-slate-600">No answers yet. Answer a suggestion above and it appears here.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-stone-200 text-slate-500"><th scope="col" className="py-2 pr-3 font-semibold">When</th><th scope="col" className="py-2 pr-3 font-semibold">Agent</th><th scope="col" className="py-2 pr-3 font-semibold">Suggestion</th><th scope="col" className="py-2 pr-3 font-semibold">Your answer</th>{ledgerOn && <th scope="col" className="py-2 font-semibold"><span className="sr-only">Ledger</span></th>}</tr></thead>
            <tbody>{org.record.map((d) => (
              <tr key={d.id} className="border-b border-stone-100 align-top">
                <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-500">{shortDate(d.day)}</td><td className="whitespace-nowrap py-2 pr-3 text-slate-600">{seatName(d.seat)}</td><td className="py-2 pr-3 text-slate-900">{d.title}</td>
                <td className="py-2 pr-3"><Pill tone={d.what === 'skipped' || d.what === 'unused' ? 'gray' : d.what === 'done' ? (d.worked === false ? 'amber' : 'green') : 'teal'}>{SAID[d.what]}{d.what === 'done' && d.worked != null ? (d.worked ? ', it worked' : ', it did not') : ''}</Pill>{(d.reason || d.note) && <span className="mt-1 block text-slate-600">{d.reason || d.note}</span>}{d.by && <span className="block text-xs text-slate-400">{d.by}</span>}</td>
                {ledgerOn && <td className="py-2"><button className="text-sm font-semibold text-brand-700 underline" onClick={() => setLedgerFor({ action: d.action, title: d.title })}>History</button></td>}
              </tr>))}</tbody>
          </table></div>)}
      </Card>
      {ledgerFor && <Ledger action={ledgerFor.action} title={ledgerFor.title} onClose={() => setLedgerFor(null)} />}
    </div>
  );
}
