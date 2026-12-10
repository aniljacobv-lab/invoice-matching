import { useState } from 'react';
import type { Ctx, PageKey } from '../App';
import { api, money, type Plan, type ChairPlan, type ItemEconomics, type Signal, type Staffing } from '../lib/api';
import { Card, Pill, SampleNote, Spinner, ErrorNote, PageHeader, Modal, useLoad } from '../components/ui';

const hours = (n: number) => `${n.toLocaleString('en-US')} hour${n === 1 ? '' : 's'}`;
const STATE = { open: { tone: 'teal', label: 'Room to fill' }, tight: { tone: 'amber', label: 'Nearly full' }, full: { tone: 'amber', label: 'Full' } } as const;
const TONE = { do: { icon: '✅', label: 'Do' }, hire: { icon: '🧑‍⚕️', label: 'Add time' }, stop: { icon: '✋', label: 'Hold' } } as const;
const SIGNAL = { push: { tone: 'green', label: 'Promote', head: 'Promote to new people' }, steady: { tone: 'gray', label: 'Keep steady', head: 'Keep visible, do not spend on it' }, hold: { tone: 'amber', label: 'Hold', head: 'Hold: there is no room' } } as const;
const VERDICT = { add: { tone: 'teal', label: 'Add time' }, soon: { tone: 'amber', label: 'Getting tight' }, 'fill first': { tone: 'gray', label: 'Fill first' } } as const;

/** booked against open time for one chair: a meter, with the numbers written beside it */
function ChairCard({ c, go }: { c: ChairPlan; go: (link: string) => void }) {
  const st = STATE[c.state]; const [all, setAll] = useState(false); const lines = all ? c.lines : c.lines.slice(0, 4);
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-base font-bold text-slate-900">{c.label}</h3><p className="muted">{c.staffed}</p></div>
        <Pill tone={st.tone}>{st.label}</Pill>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div><span className="text-3xl font-bold tabular-nums text-slate-900">{c.open.toLocaleString('en-US')}</span> <span className="text-sm text-slate-600">hours open of {c.capacity.toLocaleString('en-US')}</span></div>
        <div className="text-sm tabular-nums text-slate-500">{c.pct}% booked</div>
      </div>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-stone-200" role="img" aria-label={`${c.pct}% booked: ${c.booked} of ${c.capacity} hours`}><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, c.pct)}%` }} /></div>

      {c.lines.length > 0 ? <>
        <h4 className="mt-5 text-sm font-bold text-slate-700">Fill it with this, best hour first</h4>
        <ul className="mt-1 divide-y divide-stone-100">
          {lines.map((l) => (
            <li key={l.key} className="grid grid-cols-1 items-start gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900">{l.name} {l.status === 'partly' && <Pill tone="amber">Only {l.fitHours} of {l.hours} hours fit</Pill>}{l.status === 'no room' && <Pill tone="amber">No room</Pill>}</div>
                <div className="text-sm text-slate-600">{l.patients.toLocaleString('en-US')} patient{l.patients === 1 ? '' : 's'} {l.source}. About {Math.round(l.rate * 100)} in 100 say yes: {hours(l.hours)} of work.</div>
              </div>
              <div className="flex flex-col items-start gap-1 sm:items-end sm:text-right"><div className="font-bold tabular-nums text-slate-900">{money(l.perHour)}<span className="text-xs font-normal text-slate-500"> per chair-hour</span></div><div className="text-sm tabular-nums text-slate-600">{money(l.fitProfit)} in the time you have</div>
                <button className="btn btn-ghost btn-sm mt-1" onClick={() => go(l.link)}>See the patients</button></div>
            </li>
          ))}
        </ul>
        {c.lines.length > 4 && <button className="mt-1 text-sm font-semibold text-brand-700 underline" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${c.lines.length}`}</button>}
      </> : <p className="muted mt-4">No one on your patient lists is waiting for this chair.</p>}

      {c.unmetHours > 0 && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><strong>Not enough time.</strong> Patients likely to say yes need {hours(c.unmetHours)} more than this chair has. About {money(c.waitingProfit)} waits until there is room.</div>}
      {c.outside.length > 0 && <div className="mt-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-slate-700">
        <strong className="text-brand-800">{hours(c.leftoverHours)} would still be open</strong> after every waiting patient is seated. That is the only time worth paying to fill from outside:
        <ul className="mt-1 list-disc space-y-1 pl-5">{c.outside.map((o) => <li key={o.service}><strong>{o.name}.</strong> {o.why}</li>)}</ul>
        <button className="btn btn-primary btn-sm mt-3" onClick={() => go('create')}>Make something to promote it</button>
      </div>}
    </Card>
  );
}

/** what an hour in the chair leaves, by kind of work: one measure, one colour, the number at the end of every bar */
function Economics({ items, onEdit }: { items: ItemEconomics[]; onEdit: () => void }) {
  const max = Math.max(1, ...items.map((i) => i.perHour)); const WHO = { doctor: 'Dentist', hygiene: 'Hygienist', assistant: 'Assistant' } as const;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="h-section">What an hour in the chair leaves</h2><p className="muted max-w-2xl">Your fee, less lab and supplies, less the pay of the team member in the room, for each hour the work holds a chair. The biggest fee is not always the best hour.</p></div>
        <button className="btn btn-ghost btn-sm" onClick={onEdit}>Use my own figures</button>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Work</th><th className="pb-2 font-semibold">Who</th><th className="pb-2 text-right font-semibold">Fee</th><th className="pb-2 text-right font-semibold">Chair time</th><th className="pb-2 pl-4 font-semibold">Left per chair-hour</th><th className="pb-2 text-right font-semibold">Done last year</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.key} className="border-t border-stone-100">
                <td className="py-2 font-semibold text-slate-900">{i.name}{i.edited && <span className="ml-2 text-xs font-normal text-brand-700">your figures</span>}</td>
                <td className="py-2 text-slate-600">{WHO[i.provider]}</td>
                <td className="py-2 text-right tabular-nums text-slate-700" title={i.feeFrom === 'your fees' ? 'The average you charged in the last two years' : 'You have not charged this recently: a typical fee is used'}>{money(i.fee)}{i.feeFrom !== 'your fees' && <span className="text-slate-400">*</span>}</td>
                <td className="py-2 text-right tabular-nums text-slate-700">{i.minutes} min</td>
                <td className="py-2 pl-4"><div className="flex items-center gap-2"><div className="h-4 flex-1 rounded bg-stone-100"><div className="h-full rounded-r bg-brand-600" style={{ width: `${Math.max(2, (i.perHour / max) * 100)}%` }} /></div><span className="w-16 text-right font-bold tabular-nums text-slate-900">{money(i.perHour)}</span></div></td>
                <td className="py-2 text-right tabular-nums text-slate-600">{i.done12.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.some((i) => i.feeFrom !== 'your fees') && <p className="muted mt-2">* A typical fee, because your history has none for this.</p>}
    </Card>
  );
}

function Signals({ signals }: { signals: Signal[] }) {
  return (
    <Card>
      <h2 className="h-section">What to promote, and what to hold</h2>
      <p className="muted">Paying to bring in new people only pays when there is a chair to put them in.</p>
      <div className="mt-3 grid gap-4 lg:grid-cols-3">
        {(['push', 'steady', 'hold'] as const).map((k) => { const list = signals.filter((s) => s.signal === k); return (
          <div key={k} className="rounded-xl bg-stone-50 p-4">
            <div className="mb-2 flex items-center gap-2"><Pill tone={SIGNAL[k].tone}>{SIGNAL[k].label}</Pill><span className="text-sm font-semibold text-slate-700">{SIGNAL[k].head}</span></div>
            {list.length ? <ul className="space-y-2">{list.map((s) => <li key={s.service} className="text-sm"><strong className="text-slate-900">{s.name}</strong> <span className="tabular-nums text-slate-500">· {money(s.perHour)} per chair-hour</span></li>)}</ul> : <p className="muted">Nothing here right now.</p>}
            {list[0] && <p className="mt-3 text-sm text-slate-600">{list[0].why}</p>}
          </div>); })}
      </div>
    </Card>
  );
}

function StaffingCard({ s, go }: { s: Staffing; go: (link: string) => void }) {
  const v = VERDICT[s.verdict];
  return (
    <Card>
      <div className="flex items-center justify-between gap-2"><h3 className="text-base font-bold text-slate-900">{s.title}</h3><Pill tone={v.tone}>{v.label}</Pill></div>
      <p className="mt-2 text-lg font-semibold leading-snug text-slate-900">{s.headline}</p>
      <ul className="mt-2 space-y-1.5 text-sm text-slate-600">{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {s.verdict !== 'fill first' && <button className="btn btn-ghost btn-sm mt-3" onClick={() => go('team')}>Pay and a job post</button>}
    </Card>
  );
}

/** the days each chair is staffed, and the practice's own chair times and costs */
function Figures({ plan, onClose, onSaved }: { plan: Plan; onClose: () => void; onSaved: (p: Plan) => void }) {
  const [sched, setSched] = useState(plan.schedule);
  const [rows, setRows] = useState(() => Object.fromEntries(plan.economics.map((e) => [e.key, { minutes: String(e.minutes), cost: String(Math.round(e.costPct * 100)) }])));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const num = (label: string, key: keyof Plan['schedule'], max: number, step: number) => (
    <label className="block"><span className="label">{label}</span><input className="input" type="number" min={step} max={max} step={step} value={sched[key]} onChange={(e) => setSched({ ...sched, [key]: Number(e.target.value) })} /></label>);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const economics = Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, { minutes: Math.round(Number(r.minutes)), costPct: Number(r.cost) / 100 }]));
      onSaved(await api.savePlanFigures({ schedule: sched, economics }));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Use my own figures" onClose={onClose}>
      <h3 className="font-bold text-slate-900">When your chairs are staffed</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">{num('Days a week, each dentist', 'doctorDays', 7, 0.5)}{num('Days a week, each hygienist', 'hygieneDays', 7, 0.5)}{num('Hours in a working day', 'hoursPerDay', 14, 0.5)}</div>
      <h3 className="mt-5 font-bold text-slate-900">Each kind of work</h3>
      <p className="muted">These start as planning figures, not from your records. Put in your own: how long the chair is held across all the visits it takes, and what lab fees and supplies cost as a share of the fee.</p>
      <div className="mt-2 max-h-[40vh] overflow-y-auto rounded-xl border border-stone-200">
        <table className="w-full text-sm"><thead className="sticky top-0 bg-stone-50 text-left text-slate-500"><tr><th className="px-3 py-2 font-semibold">Work</th><th className="px-3 py-2 font-semibold">Chair minutes</th><th className="px-3 py-2 font-semibold">Lab and supplies, % of fee</th></tr></thead>
          <tbody>{plan.economics.map((e) => { const r = rows[e.key]!; return (
            <tr key={e.key} className="border-t border-stone-100"><td className="px-3 py-1.5 font-semibold text-slate-800">{e.name}</td>
              <td className="px-3 py-1.5"><input className="input !min-h-[34px] w-24" type="number" min={5} max={600} aria-label={`${e.name}: chair minutes`} value={r.minutes} onChange={(ev) => setRows({ ...rows, [e.key]: { ...r, minutes: ev.target.value } })} /></td>
              <td className="px-3 py-1.5"><input className="input !min-h-[34px] w-24" type="number" min={0} max={95} aria-label={`${e.name}: lab and supplies percent`} value={r.cost} onChange={(ev) => setRows({ ...rows, [e.key]: { ...r, cost: ev.target.value } })} /></td></tr>); })}</tbody></table>
      </div>
      {err && <ErrorNote error={err} />}
      <div className="mt-4 flex justify-end gap-2"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save and redo the plan'}</button></div>
    </Modal>
  );
}

export default function PlanPage({ ctx }: { ctx: Ctx }) {
  const { data: p, error, setData } = useLoad(api.plan); const [editing, setEditing] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!p) return <Spinner />;
  const go = (link: string) => { const [page, ...rest] = link.split('/'); ctx.go(page as PageKey, rest.join('/')); };
  return (
    <div>
      <PageHeader title="Profit plan" sub="Where your open chair time and your next dollar should go, worked out from your appointment book, your patients, your local market and local pay." right={<button className="btn btn-ghost" onClick={() => setEditing(true)}>Use my own figures</button>} />
      {p.sample && <SampleNote>This plan is for the <strong>sample practice</strong>. With your own patients and appointments it becomes your plan. <a className="font-semibold underline" href="#/settings">Add your own practice →</a></SampleNote>}
      {!p.scheduleIsYours && <SampleNote>The plan assumes each dentist and hygienist works <strong>{p.schedule.doctorDays} days a week, {p.schedule.hoursPerDay} hours a day</strong>. <button className="font-semibold underline" onClick={() => setEditing(true)}>Set your real days →</button></SampleNote>}

      <section className="mb-6 rounded-2xl bg-brand-700 p-6 text-white shadow-card">
        <div className="text-sm font-semibold uppercase tracking-wide text-brand-100">The next four weeks</div>
        <p className="mt-1 max-w-3xl font-display text-2xl font-bold leading-snug sm:text-3xl">{p.headline}</p>
        <p className="mt-3 max-w-3xl text-brand-50">Filling the open time from your own patient lists is worth about <strong className="tabular-nums text-white">{money(p.fitProfit)}</strong> after lab, supplies and team pay ({money(p.fitProduction)} in fees).</p>
      </section>

      <h2 className="h-section mb-3">Do these first</h2>
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {p.moves.map((m, i) => (
          <Card key={i} className="flex flex-col">
            <div className="mb-2 flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-500"><span aria-hidden className="text-lg">{TONE[m.tone].icon}</span>{TONE[m.tone].label}</span>{m.value > 0 && <span className="text-xl font-bold tabular-nums text-brand-700">{money(m.value)}{m.tone === 'hire' && <span className="text-sm font-semibold text-slate-500"> a month</span>}</span>}</div>
            <h3 className="text-base font-bold text-slate-900">{m.title}</h3>
            <p className="mt-1 flex-1 text-sm text-slate-600">{m.detail}</p>
            <button className="btn btn-ghost btn-sm mt-4 self-start" onClick={() => go(m.link)}>{m.tone === 'do' ? (m.link.startsWith('patients') ? 'See the patients' : 'Make something') : m.tone === 'hire' ? 'Pay and a job post' : 'Review what is planned'}</button>
          </Card>
        ))}
      </div>

      <h2 className="h-section mb-1">Your chairs</h2>
      <p className="muted mb-3">From your appointment book, {new Date(p.today + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })} to {new Date(p.until + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}.</p>
      <div className="mb-6 grid gap-4 xl:grid-cols-2">{p.chairs.map((c) => <ChairCard key={c.provider} c={c} go={go} />)}</div>

      <div className="mb-6"><Signals signals={p.signals} /></div>

      <h2 className="h-section mb-3">Add time, or fill what you have</h2>
      <div className="mb-6 grid gap-4 md:grid-cols-2">{p.staffing.map((s) => <StaffingCard key={s.provider} s={s} go={go} />)}</div>

      <div className="mb-6"><Economics items={p.economics} onEdit={() => setEditing(true)} /></div>

      {p.noChair.length > 0 && <Card className="mb-6"><h2 className="h-section">Income that needs no chair time</h2>
        <ul className="mt-2 space-y-2">{p.noChair.map((n) => <li key={n.link} className="flex flex-wrap items-center justify-between gap-3 text-sm"><span><strong className="text-slate-900">{n.title}</strong> <span className="text-slate-600">· about {money(n.expected)} a year</span></span><button className="btn btn-ghost btn-sm" onClick={() => go(n.link)}>See the patients</button></li>)}</ul></Card>}

      <details className="card p-5"><summary className="cursor-pointer font-bold text-slate-900">How this is worked out</summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-600">{p.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></details>

      {editing && <Figures plan={p} onClose={() => setEditing(false)} onSaved={(np) => { setData(np); setEditing(false); void ctx.refresh(); }} />}
    </div>
  );
}
