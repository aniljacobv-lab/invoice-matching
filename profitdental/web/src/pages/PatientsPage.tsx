import { useState } from 'react';
import type { Ctx } from '../App';
import { api, money, type Opportunity, type Trends } from '../lib/api';
import { Card, Stat, Pill, SampleNote, Spinner, ErrorNote, PageHeader, CopyButton, useLoad } from '../components/ui';

const EFFORT = { low: 'Quick to do', medium: 'Some effort', high: 'Takes planning' } as const;

const monthName = (m: string, long = false) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', long ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'short', timeZone: 'UTC' });
/** production month by month: one series, so one colour and no legend; the numbers are a hover away and in a table */
function TrendChart({ t }: { t: Trends }) {
  const [table, setTable] = useState(false); const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...t.months.map((m) => m.production)); const step = max > 80000 ? 20000 : max > 40000 ? 10000 : max > 8000 ? 5000 : 1000; const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).filter((_, i, a) => a.length <= 5 || i % 2 === 0); const peak = t.months.findIndex((m) => m.production === max); const H = 180;
  return (
    <Card className="mt-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="h-section">Production by month</h2><p className="muted">Last 12 months, from your treatment history. The last bar is this month so far. {t.source === 'bigquery' ? <>Counted in <strong>BigQuery</strong>{t.check && (t.check.agrees ? <> · matches the app's own count ({money(t.check.app)})</> : <> · <span className="text-rose-700">differs from the app's own count ({money(t.check.bigquery)} against {money(t.check.app)})</span></>)}.</> : <>Counted in the app.</>} {t.note}</p></div>
        <button className="btn btn-ghost btn-sm" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show the chart' : 'Show as a table'}</button>
      </div>
      {table ? (
        <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Month</th><th className="pb-2 text-right font-semibold">Production</th><th className="pb-2 text-right font-semibold">Visits</th><th className="pb-2 text-right font-semibold">Patients seen</th><th className="pb-2 text-right font-semibold">New patients</th></tr></thead>
          <tbody>{t.months.map((m) => <tr key={m.month} className="border-t border-stone-100"><td className="py-1.5">{monthName(m.month, true)}</td><td className="text-right tabular-nums">{money(m.production)}</td><td className="text-right tabular-nums">{m.visits}</td><td className="text-right tabular-nums">{m.patients}</td><td className="text-right tabular-nums">{m.newPatients}</td></tr>)}</tbody></table>
      ) : (
        <div className="mt-4 flex gap-2" role="img" aria-label={`Production by month. Highest ${money(max)} in ${monthName(t.months[peak]?.month ?? t.months[0]!.month, true)}.`}>
          <div className="relative w-12 shrink-0 text-right text-xs tabular-nums text-slate-400" style={{ height: H }}>{ticks.map((v) => <span key={v} className="absolute right-0 -translate-y-1/2" style={{ top: H - (v / top) * H }}>{v >= 1000 ? `$${v / 1000}k` : `$${v}`}</span>)}</div>
          <div className="min-w-0 flex-1">
            <div className="relative border-b border-stone-300" style={{ height: H }}>
              {ticks.filter((v) => v > 0).map((v) => <div key={v} className="absolute inset-x-0 border-t border-stone-100" style={{ top: H - (v / top) * H }} />)}
              <div className="absolute inset-0 flex items-end gap-[2px]" onMouseLeave={() => setAt(null)}>
                {t.months.map((m, i) => (
                  <button key={m.month} type="button" className="group relative flex h-full flex-1 items-end justify-center focus:outline-none" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} aria-label={`${monthName(m.month, true)}: ${money(m.production)}, ${m.visits} visits, ${m.newPatients} new patients`}>
                    <span className={`w-full max-w-[44px] rounded-t ${at === i ? 'bg-brand-800' : 'bg-brand-600'} group-focus-visible:ring-2 group-focus-visible:ring-brand-200`} style={{ height: Math.max(m.production > 0 ? 2 : 0, (m.production / top) * H) }} />
                    {(i === peak || i === t.months.length - 1) && at === null && <span className="pointer-events-none absolute text-xs font-semibold tabular-nums text-slate-700" style={{ bottom: (m.production / top) * H + 4 }}>{money(m.production)}</span>}
                    {at === i && <span className={`pointer-events-none absolute z-10 w-44 rounded-lg border border-stone-200 bg-white p-2 text-left text-xs text-slate-700 shadow-pop ${i > t.months.length / 2 ? 'right-0' : 'left-0'}`} style={{ bottom: Math.min(H - 84, (m.production / top) * H + 6) }}>
                      <span className="block font-bold text-slate-900">{monthName(m.month, true)}</span><span className="block tabular-nums">Production {money(m.production)}</span><span className="block tabular-nums">{m.visits} visits · {m.patients} patients</span><span className="block tabular-nums">{m.newPatients} new patients</span></span>}
                  </button>))}
              </div>
            </div>
            <div className="mt-1 flex gap-[2px] text-center text-xs text-slate-500">{t.months.map((m, i) => <span key={m.month} className="flex-1">{monthName(m.month)}{i === t.months.length - 1 && <span className="block text-[10px] leading-tight text-slate-400">so far</span>}</span>)}</div>
          </div>
        </div>
      )}
    </Card>
  );
}

function Group({ o, open, onToggle, onChange }: { o: Opportunity; open: boolean; onToggle: () => void; onChange: () => void }) {
  const [mine, setMine] = useState<Record<string, boolean>>({});   // a tick shows at once; the server catches up behind it
  const is = (t: { patientId: string; contacted: boolean }) => mine[t.patientId] ?? t.contacted;
  const done = o.targets.filter(is).length;
  const tick = async (patientId: string, v: boolean) => { setMine((m) => ({ ...m, [patientId]: v })); try { await api.contacted(o.key, patientId, v); onChange(); } catch { setMine((m) => { const { [patientId]: _x, ...rest } = m; return rest; }); } };
  return (
    <Card className="!p-0">
      <button className="flex w-full flex-wrap items-center gap-4 p-5 text-left" onClick={onToggle} aria-expanded={open}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-bold text-slate-900">{o.title}</h3><Pill tone={o.effort === 'low' ? 'green' : o.effort === 'medium' ? 'amber' : 'gray'}>{EFFORT[o.effort]}</Pill></div>
          <p className="mt-1 text-[15px] text-slate-600">{o.plain}</p>
        </div>
        <div className="text-right"><div className="text-2xl font-bold tabular-nums text-brand-700">{money(o.expected)}</div><div className="text-xs text-slate-500">{o.patients} patients · {open ? 'hide' : 'show'}</div></div>
      </button>
      {open && (
        <div className="border-t border-stone-200 p-5">
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900"><strong>What to do:</strong> {o.action}</div>
            <div className="rounded-xl bg-stone-50 p-3 text-sm text-slate-600"><strong>How we got {money(o.expected)}:</strong> {money(o.potential)} of possible treatment. {o.assumption}</div>
          </div>
          <div className="mb-2 text-sm text-slate-500">{o.targets.length < o.patients ? `The ${o.targets.length} highest-value patients of ${o.patients}.` : `All ${o.patients} patients.`} {done > 0 && `${done} contacted so far.`}</div>
          <ul className="divide-y divide-stone-100">
            {o.targets.map((t) => (
              <li key={t.patientId} className={`py-3 ${is(t) ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input type="checkbox" className="h-5 w-5 accent-teal-700" checked={is(t)} onChange={(e) => void tick(t.patientId, e.target.checked)} aria-label={`Mark ${t.name} as contacted`} />
                    <span className="min-w-0"><span className="font-semibold text-slate-900">{t.name}</span><span className="block text-sm text-slate-500">{t.reason}</span></span>
                  </label>
                  <span className="text-sm font-semibold tabular-nums text-slate-700">{money(t.value)}</span>
                  <CopyButton text={t.message} label={`Copy ${t.channel}`} />
                </div>
                <details className="ml-8 mt-1 text-sm text-slate-600"><summary className="cursor-pointer text-brand-700">Read the {t.channel}</summary><p className="mt-1 whitespace-pre-wrap rounded-lg bg-stone-50 p-3">{t.message}</p></details>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export default function PatientsPage({ ctx }: { ctx: Ctx }) {
  const { data, error, reload } = useLoad(api.revenue); const trend = useLoad(api.trends);
  const [open, setOpen] = useState(ctx.param);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Spinner />;
  const m = data.metrics;
  return (
    <div>
      <PageHeader title="Who to contact this week" sub="Worked out from your own bookings and treatment history: the patients most likely to say yes, the reason, and a message ready to send." />
      {data.sample && <SampleNote>These are <strong>sample patients</strong>. Bring in your own list under <a className="font-semibold underline" href="#/settings">Settings</a>.</SampleNote>}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Likely extra revenue" value={money(data.totalExpected)} hint="If you follow up on every list below" />
        <Stat label="Revenue per patient" value={money(m.revenuePerPatient)} hint="Last 12 months" />
        <Stat label="Up to date on cleanings" value={m.recallCurrentPct + '%'} />
        <Stat label="New patients" value={String(m.newPatients90)} hint="Last 90 days" />
      </div>
      <div className="space-y-4">{data.opportunities.map((o) => <Group key={o.key} o={o} open={open === o.key} onToggle={() => setOpen(open === o.key ? '' : o.key)} onChange={reload} />)}</div>
      <p className="mt-6 rounded-xl bg-stone-100 p-4 text-sm text-slate-600">🔒 <strong>Patient privacy.</strong> Patient names and history stay on this server and are never sent to an AI model. Messages are written here from templates; you send them through your usual text or email system. Dollar figures are estimates built on the assumptions shown, not promises.</p>
      {trend.data && trend.data.months.length > 0 && <TrendChart t={trend.data} />}
      <Card className="mt-6">
        <h2 className="h-section mb-3">Where your revenue comes from</h2>
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Treatment</th><th className="pb-2 text-right font-semibold">Times done</th><th className="pb-2 text-right font-semibold">Revenue (12 months)</th></tr></thead>
          <tbody>{m.topProcedures.map((p) => <tr key={p.code} className="border-t border-stone-100"><td className="py-2">{p.name}</td><td className="py-2 text-right tabular-nums">{p.count}</td><td className="py-2 text-right font-semibold tabular-nums">{money(p.revenue)}</td></tr>)}</tbody></table>
      </Card>
    </div>
  );
}
