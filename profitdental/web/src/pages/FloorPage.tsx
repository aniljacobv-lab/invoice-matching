import { useEffect, useState, type ReactNode } from 'react';
import type { Ctx } from '../App';
import { api, money, shortDate, type Floor, type RoomView, type SupplyLine, type SupplierLine, type MachineLine, type WeekDemand, type RoomKind, type SupplyIn, type MachineIn } from '../lib/api';
import { Card, Pill, SampleNote, Spinner, ErrorNote, PageHeader, Modal, Stat, useLoad } from '../components/ui';

/* Two steps of one blue: what is on the book, and what is still expected to book. Checked with the
   palette validator against a white card; the lighter step is faint on white, so every chart here
   also has its numbers a hover away and a table view. */
const BOOKED = '#1b5fb8', EXPECTED = '#84b9f3';
type Chair = 'doctor' | 'hygiene' | 'assistant';
const CHAIR: Record<Chair, { name: string; who: string }> = { doctor: { name: 'Dentist’s chairs', who: 'the dentists' }, hygiene: { name: 'Hygiene chairs', who: 'the hygienists' }, assistant: { name: 'Spare room', who: 'the spare room' } };
const SUPPLY = { out: { tone: 'red', icon: '⛔', label: 'None left' }, now: { tone: 'red', icon: '⛔', label: 'Order today' }, soon: { tone: 'amber', icon: '⚠️', label: 'Order soon' }, ok: { tone: 'green', icon: '✓', label: 'Enough' }, idle: { tone: 'gray', icon: '·', label: 'Not in use' }, made: { tone: 'blue', icon: '🧪', label: 'Made to order' } } as const;
const MACHINE = { down: { tone: 'red', icon: '⛔', label: 'Not working' }, overdue: { tone: 'amber', icon: '⚠️', label: 'Service overdue' }, due: { tone: 'amber', icon: '⚠️', label: 'Service due' }, ok: { tone: 'green', icon: '✓', label: 'In service' } } as const;
const hrs = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('en-US')} hour${Math.round(n * 10) / 10 === 1 ? '' : 's'}`;
const count = (n: number, w: string, many = w + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? w : many}`;
const units = (q: number, u: string) => `${(Math.round(q * 10) / 10).toLocaleString('en-US')} ${q === 1 ? u : /(s|x|ch|sh)$/.test(u) ? u + 'es' : /[^aeiou]y$/.test(u) ? u.slice(0, -1) + 'ies' : u + 's'}`;
const num = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US');
type Act = (fn: () => Promise<Floor>) => void;

function Legend({ staffed = false }: { staffed?: boolean }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
    <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: BOOKED }} />Booked now</span>
    <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: EXPECTED }} />Still expected to book</span>
    {staffed && <span className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 bg-slate-700" />Staffed hours</span>}
  </div>;
}

/** one chair, twelve weeks: booked and still expected, against the hours it is staffed for */
function ChairWeeks({ chair, weeks, top, step }: { chair: Chair; weeks: WeekDemand[]; top: number; step: number }) {
  const [at, setAt] = useState<number | null>(null); const H = 170; const cap = weeks[0]!.chairs[chair].capacity; const y = (v: number) => (v / top) * H;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step); const over = weeks.filter((w) => w.chairs[chair].expected > cap);
  return (
    <div>
      <h3 className="text-base font-bold text-slate-900">{CHAIR[chair].name}</h3>
      <p className="muted">Staffed for {hrs(cap)} a week.</p>
      <div className="mt-3 flex gap-2" role="img" aria-label={`${CHAIR[chair].name}, hours a week for twelve weeks. ${over.length ? `Expected to run over the staffed hours in ${count(over.length, 'week')}.` : 'No week is expected to run over the staffed hours.'}`}>
        <div className="relative w-7 shrink-0 text-right text-xs tabular-nums text-slate-400" style={{ height: H }}>{ticks.map((v) => <span key={v} className="absolute right-0 -translate-y-1/2" style={{ top: H - y(v) }}>{v}</span>)}</div>
        <div className="min-w-0 flex-1">
          <div className="relative border-b border-stone-300" style={{ height: H }}>
            {ticks.filter((v) => v > 0).map((v) => <div key={v} className="absolute inset-x-0 border-t border-stone-100" style={{ top: H - y(v) }} />)}
            <div className="absolute inset-0 flex items-end" onMouseLeave={() => setAt(null)}>
              {weeks.map((w, i) => { const c = w.chairs[chair]; const more = Math.max(0, c.expected - c.booked); const isOver = c.expected > cap; const hb = y(c.booked), hm = Math.max(0, y(more) - (hb > 0 && more > 0 ? 2 : 0));
                return (
                  <button key={w.week} type="button" className="group relative flex h-full flex-1 flex-col items-center justify-end focus:outline-none" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}
                    aria-label={`Week of ${shortDate(w.start)}: ${num(c.booked)} hours booked, ${num(c.expected)} expected in all, ${num(cap)} staffed${isOver ? `, about ${num(c.expected - cap)} over` : ''}`}>
                    {isOver && <span aria-hidden className="mb-0.5 text-[11px] leading-none">⚠️</span>}
                    {more > 0 && <span className="w-full max-w-[22px] rounded-t group-focus-visible:ring-2 group-focus-visible:ring-sky-300" style={{ height: Math.max(2, hm), background: EXPECTED, opacity: at === null || at === i ? 1 : 0.55 }} />}
                    {c.booked > 0 && <span className={`w-full max-w-[22px] ${more > 0 ? 'mt-[2px]' : 'rounded-t'}`} style={{ height: Math.max(2, hb), background: BOOKED, opacity: at === null || at === i ? 1 : 0.55 }} />}
                    {at === i && <span className={`pointer-events-none absolute z-10 w-48 rounded-lg border border-stone-200 bg-white p-2 text-left text-xs text-slate-700 shadow-pop ${i > weeks.length / 2 ? 'right-0' : 'left-0'}`} style={{ bottom: Math.min(H - 96, y(c.expected) + 8) }}>
                      <span className="block font-bold text-slate-900">Week of {shortDate(w.start)}</span>
                      <span className="block tabular-nums">Booked now: {hrs(c.booked)}</span>
                      <span className="block tabular-nums">Expected in all: {hrs(c.expected)}</span>
                      <span className="block tabular-nums text-slate-500">Likely between {num(c.low)} and {num(c.high)}</span>
                      <span className="block tabular-nums">Staffed: {hrs(cap)}</span>
                      {isOver && <span className="mt-0.5 block font-semibold text-amber-800">⚠️ About {hrs(c.expected - cap)} over</span>}</span>}
                  </button>); })}
            </div>
            {cap > 0 && <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-slate-700" style={{ top: H - y(cap) }} />}
          </div>
          <div className="mt-1 flex text-center text-xs text-slate-500">{weeks.map((w, i) => <span key={w.week} className="flex-1 whitespace-nowrap">{i % 3 === 0 ? shortDate(w.start) : ''}</span>)}</div>
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-600">{over.length ? <><span aria-hidden>⚠️</span> <strong className="text-slate-900">Over the staffed hours</strong> the week{over.length === 1 ? '' : 's'} of {over.map((w) => shortDate(w.start)).join(', ')}. Add a day, or move the patients who can wait.</> : cap > 0 ? <><span aria-hidden>✓</span> Every week fits in the staffed hours.</> : 'Not staffed.'}</p>
    </div>
  );
}

function Forecast({ f }: { f: Floor }) {
  const [table, setTable] = useState(false); const d = f.demand; const chairs = (['hygiene', 'doctor', 'assistant'] as Chair[]).filter((c) => d.weeks[0]!.chairs[c].capacity > 0);
  const max = Math.max(1, ...chairs.flatMap((c) => d.weeks.map((w) => Math.max(w.chairs[c].expected, w.chairs[c].capacity)))); const step = max > 160 ? 80 : max > 80 ? 40 : max > 40 ? 20 : 10; const top = Math.ceil((max * 1.08) / step) * step;
  const checked = chairs.filter((c) => d.accuracy[c].offPct !== null);
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="h-section">Chair hours, the next twelve weeks</h2><p className="muted max-w-2xl">What is already on your schedule, and what your own history says will still be booked by the time each week arrives.</p></div>
        <button className="btn btn-ghost btn-sm" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show the charts' : 'Show as a table'}</button>
      </div>
      {table ? (
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Week of</th>{chairs.map((c) => <th key={c} className="pb-2 text-right font-semibold">{CHAIR[c].name}<span className="block text-xs font-normal">booked / expected / staffed</span></th>)}<th className="pb-2 text-right font-semibold">Visits</th></tr></thead>
          <tbody>{d.weeks.map((w) => <tr key={w.week} className="border-t border-stone-100"><td className="py-1.5">{shortDate(w.start)}</td>{chairs.map((c) => { const x = w.chairs[c]; return <td key={c} className="text-right tabular-nums">{num(x.booked)} / <strong>{num(x.expected)}</strong> / {num(x.capacity)}{x.expected > x.capacity && <span className="ml-1 text-amber-800">⚠️ over</span>}</td>; })}<td className="text-right tabular-nums">{w.visits}</td></tr>)}</tbody></table></div>
      ) : <>
        <div className="mt-3"><Legend staffed /></div>
        <div className={`mt-4 grid gap-x-8 gap-y-8 ${chairs.length > 1 ? 'lg:grid-cols-2' : ''}`}>{chairs.map((c) => <ChairWeeks key={c} chair={c} weeks={d.weeks} top={top} step={step} />)}</div>
      </>}
      <div className="mt-4 rounded-xl bg-stone-50 px-4 py-3 text-sm text-slate-600">
        {checked.length > 0 ? <><strong className="text-slate-900">How close is it?</strong> Run on the last eight weeks, where the answer is known, this forecast was off by about {checked.map((c) => `${d.accuracy[c].offPct}% a week for ${CHAIR[c].who}`).join(' and ')}. </> : <><strong className="text-slate-900">Not yet checked.</strong> There is too little history to test the forecast against. </>}
        {d.season ? 'It uses two years of your own seasons.' : `It has ${count(d.historyWeeks, 'week')} of history; with two years it will also follow your seasons.`}
        <details className="mt-1"><summary className="cursor-pointer font-semibold text-brand-700">How it is worked out</summary><ul className="mt-2 list-disc space-y-1 pl-5">{d.method.map((m, i) => <li key={i}>{m}</li>)}</ul></details>
      </div>
    </Card>
  );
}

/** the kinds of work the next four weeks hold: booked and still expected, the total at the end of the bar */
function WorkAhead({ f }: { f: Floor }) {
  const [table, setTable] = useState(false); const [at, setAt] = useState<string | null>(null); const four = f.demand.weeks.slice(0, 4);
  const rows = f.work.map((w) => ({ key: w.key, name: w.name, booked: four.reduce((t, x) => t + (x.items[w.key]?.booked ?? 0), 0), expected: four.reduce((t, x) => t + (x.items[w.key]?.expected ?? 0), 0), twelve: f.demand.weeks.reduce((t, x) => t + (x.items[w.key]?.expected ?? 0), 0) }))
    .filter((r) => r.expected >= 0.5).sort((a, b) => b.expected - a.expected); const max = Math.max(1, ...rows.map((r) => r.expected));
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="h-section">The work coming in the next four weeks</h2><p className="muted max-w-2xl">How many of each to expect. This is what the supply and lab figures below are built on.</p></div>
        <button className="btn btn-ghost btn-sm" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show the chart' : 'Show as a table'}</button>
      </div>
      {rows.length === 0 ? <p className="muted mt-3">There is no treatment history yet to forecast from.</p> : table ? (
        <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="pb-2 font-semibold">Kind of work</th><th className="pb-2 text-right font-semibold">Booked</th><th className="pb-2 text-right font-semibold">Expected, 4 weeks</th><th className="pb-2 text-right font-semibold">Expected, 12 weeks</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key} className="border-t border-stone-100"><td className="py-1.5">{r.name}</td><td className="text-right tabular-nums">{Math.round(r.booked)}</td><td className="text-right tabular-nums font-semibold">{Math.round(r.expected)}</td><td className="text-right tabular-nums">{Math.round(r.twelve)}</td></tr>)}</tbody></table>
      ) : <>
        <div className="mt-3"><Legend /></div>
        <ul className="mt-3 space-y-2" onMouseLeave={() => setAt(null)}>{rows.map((r) => { const more = Math.max(0, r.expected - r.booked);
          return <li key={r.key} tabIndex={0} className="relative grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 sm:grid-cols-[13rem_minmax(0,1fr)]" onMouseEnter={() => setAt(r.key)} onFocus={() => setAt(r.key)} onBlur={() => setAt(null)} aria-label={`${r.name}: ${Math.round(r.booked)} booked, ${Math.round(r.expected)} expected in four weeks`}>
            <span className="truncate text-sm font-semibold text-slate-800">{r.name}</span>
            <span className="flex items-center gap-2">
              <span className="flex h-3 items-stretch" style={{ width: `${Math.max(1.5, (r.expected / max) * 86)}%` }}>
                {r.booked > 0 && <span style={{ flex: r.booked, background: BOOKED }} className={more > 0 ? '' : 'rounded-r'} />}
                {more > 0 && <span style={{ flex: more, background: EXPECTED }} className={`rounded-r ${r.booked > 0 ? 'ml-[2px]' : ''}`} />}
              </span>
              <span className="text-sm font-bold tabular-nums text-slate-900">{Math.round(r.expected)}</span>
            </span>
            {at === r.key && <span className="pointer-events-none absolute left-[9rem] top-full z-10 mt-1 w-52 rounded-lg border border-stone-200 bg-white p-2 text-xs text-slate-700 shadow-pop sm:left-[13rem]"><span className="block font-bold text-slate-900">{r.name}</span><span className="block tabular-nums">Booked now: {Math.round(r.booked)}</span><span className="block tabular-nums">Expected in four weeks: {Math.round(r.expected)}</span><span className="block tabular-nums">Expected in twelve weeks: {Math.round(r.twelve)}</span></span>}
          </li>; })}</ul>
      </>}
    </Card>
  );
}

/** a room on the map: what it is, how full its chairs are, and whether anything in it needs a hand */
function RoomTile({ r, on, pick }: { r: RoomView; on: boolean; pick: () => void }) {
  const st = r.worst === 'bad' ? { tone: 'red', text: `⛔ ${r.attention} to act on` } as const : r.worst === 'warn' ? { tone: 'amber', text: `⚠️ ${r.attention} to watch` } as const : { tone: 'green', text: '✓ All good' } as const;
  return (
    <button type="button" onClick={pick} aria-pressed={on} className={`card flex min-h-[9.5rem] flex-col p-4 text-left transition hover:border-brand-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-200 ${on ? 'border-brand-600 ring-2 ring-brand-200' : ''} ${r.kind === 'doctor' || r.kind === 'hygiene' ? 'sm:col-span-2' : ''}`}>
      <div className="flex w-full items-start justify-between gap-2">
        <div className="flex items-center gap-2"><span aria-hidden className="text-2xl">{r.icon}</span><div><div className="font-bold leading-tight text-slate-900">{r.name}</div>{r.chair && <div className="text-xs text-slate-500">{count(r.count, 'room')}</div>}</div></div>
        <Pill tone={st.tone}>{st.text}</Pill>
      </div>
      {r.chair && <div className="mt-3 w-full">
        <div className="flex gap-1.5" aria-hidden>{Array.from({ length: r.count }, (_, i) => <span key={i} className="flex h-7 flex-1 items-center justify-center rounded-md border border-stone-300 bg-stone-50 text-sm">💺</span>)}</div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200" role="img" aria-label={`${r.chair.pct}% booked for the next four weeks`}><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, r.chair.pct)}%` }} /></div>
        <div className="mt-1 text-xs tabular-nums text-slate-600">{r.chair.pct}% booked · {hrs(r.chair.open)} open in four weeks</div>
      </div>}
      {!r.chair && <p className="mt-2 text-sm text-slate-600">{r.facts[0]}</p>}
      <div className="mt-auto pt-2 text-xs text-slate-500">{[r.machines.length ? count(r.machines.length, 'machine') : '', r.supplies.length ? count(r.supplies.length, 'supply', 'supplies') : ''].filter(Boolean).join(' · ') || 'Nothing kept here yet'}</div>
    </button>
  );
}

function SupplyRow({ l, act, edit, busy }: { l: SupplyLine; act: Act; edit: () => void; busy: boolean }) {
  const st = SUPPLY[l.state]; const span = 84; const cover = l.daysOfCover === null ? span : Math.min(span, l.daysOfCover); const wantsOrder = l.state === 'out' || l.state === 'now' || l.state === 'soon';
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-2 py-3 lg:grid-cols-[minmax(0,1fr)_14rem_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-900">{l.name}</span><Pill tone={st.tone}><span aria-hidden>{st.icon}</span>{l.state === 'soon' && l.orderBy ? `Order by ${shortDate(l.orderBy)}` : st.label}</Pill></div>
        <div className="text-sm text-slate-600">{l.madeToOrder ? <>{l.supplier} · {money(l.packCost)} each</> : <>{units(l.onHand, l.unit)} on the shelf · keep at least {num(l.par)} · about {num(l.perWeek)} used a week · {l.supplier}</>}</div>
        <div className="text-sm text-slate-600">{l.why}{l.onOrder && <> <strong className="text-slate-800">{num(l.onOrder.qty)} on order, due {shortDate(l.onOrder.due)}.</strong></>}</div>
      </div>
      {!l.madeToOrder && l.state !== 'idle' ? <div title={`Lasts about ${l.daysOfCover === null ? 'twelve weeks or more' : count(l.daysOfCover, 'day')}; a delivery takes ${count(l.leadDays, 'day')}`}>
        <div className="relative h-2 rounded-r bg-stone-200" role="img" aria-label={`Shelf lasts ${l.daysOfCover === null ? 'twelve weeks or more' : count(l.daysOfCover, 'day')}. A delivery takes ${count(l.leadDays, 'day')}.`}>
          <div className="h-full rounded-r" style={{ width: `${(cover / span) * 100}%`, background: BOOKED }} />
          <div aria-hidden className="absolute -top-1 h-4 w-0.5 bg-slate-700" style={{ left: `${Math.min(100, (l.leadDays / span) * 100)}%` }} />
        </div>
        <div className="mt-1 text-xs tabular-nums text-slate-600">{l.daysOfCover === null ? 'Lasts 12 weeks or more' : `Lasts about ${count(l.daysOfCover, 'day')}`}</div>
      </div> : <div className="text-xs text-slate-500">{l.madeToOrder ? `About ${money(l.spend4)} in the next four weeks` : ''}</div>}
      <div className="flex flex-wrap gap-2 lg:justify-end">
        {l.onOrder ? <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.supplyReceived(l.id))}>It arrived</button>
          : wantsOrder && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.supplyOrdered(l.id, l.orderPacks))} title={`Records ${count(l.orderPacks, 'pack')} as ordered. It does not place the order.`}>Ordered {count(l.orderPacks, 'pack')} ({money(l.orderCost)})</button>}
        <button className="btn btn-ghost btn-sm" onClick={edit}>Edit</button>
      </div>
    </li>
  );
}

function MachineRow({ m, act, edit, busy, today }: { m: MachineLine; act: Act; edit: () => void; busy: boolean; today: string }) {
  const st = MACHINE[m.state];
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-2 py-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-slate-900">{m.name}</span><Pill tone={st.tone}><span aria-hidden>{st.icon}</span>{st.label}</Pill></div>
        <div className="text-sm text-slate-600">{m.why}{m.note && <> <em>{m.note}</em></>}</div>
        {m.state === 'ok' && m.procedures4 > 0 && <div className="text-sm text-slate-500">{count(m.procedures4, 'visit')} in the next four weeks use it (about {money(m.production4)}).</div>}
      </div>
      <div className="flex flex-wrap gap-2 lg:justify-end">
        {m.state === 'down' ? <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.saveMachine(m.id, { status: 'working' }))}>Working again</button> : <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(() => api.saveMachine(m.id, { status: 'down' }))}>Not working</button>}
        {m.serviceEveryMonths > 0 && m.state !== 'down' && <button className={`btn btn-sm ${m.state === 'ok' ? 'btn-ghost' : 'btn-primary'}`} disabled={busy} onClick={() => act(() => api.saveMachine(m.id, { lastService: today }))}>Serviced today</button>}
        <button className="btn btn-ghost btn-sm" onClick={edit}>Edit</button>
      </div>
    </li>
  );
}

function Suppliers({ list, act, busy }: { list: SupplierLine[]; act: Act; busy: boolean }) {
  const max = Math.max(1, ...list.map((s) => s.spend12)); const month = (m: string) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return (
    <Card className="mb-6">
      <h2 className="h-section">Your suppliers, the next twelve weeks</h2><p className="muted max-w-2xl">What each is likely to cost for the work that is coming, and what to order from each today. One colour: every bar is dollars over twelve weeks.</p>
      {list.length === 0 ? <p className="muted mt-3">No suppliers yet. Add a supply and name who it comes from.</p> : <ul className="mt-3 divide-y divide-stone-100">{list.map((s) => (
        <li key={s.name} className="py-4">
          <div className="grid grid-cols-1 items-center gap-x-4 gap-y-1 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <div><div className="font-semibold text-slate-900">{s.name}</div><div className="text-xs text-slate-500">{count(s.items, 'item')} · delivers in about {count(s.leadDays, 'day')}</div></div>
            <div className="flex items-center gap-2" title={`${s.name}: about ${money(s.spend12)} over twelve weeks, ${money(s.spend4)} in the next four`}><span className="h-3 rounded-r" style={{ width: `${Math.max(1, (s.spend12 / max) * 82)}%`, background: BOOKED }} /><span className="text-sm font-bold tabular-nums text-slate-900">{money(s.spend12)}</span></div>
          </div>
          <div className="mt-1 text-sm tabular-nums text-slate-600">{s.monthly.map((m) => `${month(m.month)} ${money(m.spend)}`).join(' · ')}</div>
          {s.orderNow.length > 0 ? <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <span><span aria-hidden>⛔</span> <strong>Order today, about {money(s.orderNowCost)}:</strong> {s.orderNow.map((o) => `${o.name} (${count(o.packs, 'pack')})`).join(', ')}.</span>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(() => api.supplierOrdered(s.name))} title="Records the order as placed, with everything from this supplier that falls due in the next two weeks. It does not place the order.">I placed this order</button>
          </div> : s.nextOrderBy && <div className="mt-1 text-sm text-slate-600">Next order by <strong className="text-slate-800">{shortDate(s.nextOrderBy)}</strong>.</div>}
        </li>))}</ul>}
    </Card>
  );
}

const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}</label>;
const n = (s: string) => (s.trim() === '' || Number.isNaN(Number(s)) ? 0 : Number(s));

function SupplyForm({ f, line, onClose, act }: { f: Floor; line: SupplyLine | null; onClose: () => void; act: Act }) {
  const [v, setV] = useState({ name: line?.name ?? '', where: (line?.where ?? 'steri') as RoomKind, unit: line?.unit ?? 'box', onHand: String(line?.onHand ?? ''), par: String(line?.par ?? ''), packSize: String(line?.packSize ?? 1), packCost: String(line?.packCost ?? ''), supplier: line?.supplier ?? f.supply.suppliers[0]?.name ?? '', leadDays: String(line?.leadDays ?? 5), perVisit: String(line?.perVisit ?? 0), madeToOrder: line?.madeToOrder ?? false });
  const [uses, setUses] = useState<Record<string, string>>(Object.fromEntries(Object.entries(line?.uses ?? {}).map(([k, q]) => [k, String(q)]))); const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const ready = v.name.trim() && v.supplier.trim() && v.unit.trim() && n(v.packSize) >= 1;
  const save = () => { const body: SupplyIn = { name: v.name.trim(), where: v.where, unit: v.unit.trim(), onHand: n(v.onHand), par: n(v.par), packSize: n(v.packSize), packCost: n(v.packCost), supplier: v.supplier.trim(), leadDays: Math.round(n(v.leadDays)), perVisit: n(v.perVisit), madeToOrder: v.madeToOrder, uses: Object.fromEntries(Object.entries(uses).map(([k, q]) => [k, n(q)]).filter(([, q]) => (q as number) > 0)) };
    act(() => (line ? api.saveSupply(line.id, body) : api.addSupply(body))); onClose(); };
  return (
    <Modal title={line ? `Edit ${line.name}` : 'Add a supply'} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input className="input" value={v.name} onChange={set('name')} placeholder="Composite capsules" /></Field>
        <Field label="Kept in"><select className="input" value={v.where} onChange={set('where')}>{f.roomKinds.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
        <Field label="Counted in" hint="One of what you use: a capsule, a pair, a kit."><input className="input" value={v.unit} onChange={set('unit')} /></Field>
        <Field label="Supplier"><input className="input" list="pd-suppliers" value={v.supplier} onChange={set('supplier')} /><datalist id="pd-suppliers">{f.supply.suppliers.map((s) => <option key={s.name} value={s.name} />)}</datalist></Field>
        {!v.madeToOrder && <><Field label="On the shelf now"><input className="input" inputMode="decimal" value={v.onHand} onChange={set('onHand')} /></Field>
          <Field label="Keep at least" hint="Order before the shelf drops under this."><input className="input" inputMode="decimal" value={v.par} onChange={set('par')} /></Field></>}
        <Field label={v.madeToOrder ? 'Counted per case' : 'How many in a pack'}><input className="input" inputMode="numeric" value={v.packSize} onChange={set('packSize')} /></Field>
        <Field label={v.madeToOrder ? 'Cost of each' : 'Cost of a pack'}><input className="input" inputMode="decimal" value={v.packCost} onChange={set('packCost')} /></Field>
        <Field label="Days from ordering to arriving"><input className="input" inputMode="numeric" value={v.leadDays} onChange={set('leadDays')} /></Field>
        <Field label="Used on every visit" hint="Gloves, masks, bibs. Leave at 0 if it depends on the work."><input className="input" inputMode="decimal" value={v.perVisit} onChange={set('perVisit')} /></Field>
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={v.madeToOrder} onChange={(e) => setV({ ...v, madeToOrder: e.target.checked })} />Made for each patient by a lab, so nothing is kept on the shelf</label>
      <h3 className="mt-5 text-sm font-bold text-slate-700">How many are used each time this work is done</h3>
      <div className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">{f.work.map((w) => <label key={w.key} className="flex items-center justify-between gap-3 text-sm text-slate-700"><span className="truncate">{w.name}</span><input className="input !min-h-[34px] w-20 !py-1 text-right" inputMode="decimal" aria-label={`Used per ${w.name}`} value={uses[w.key] ?? ''} placeholder="0" onChange={(e) => setUses({ ...uses, [w.key]: e.target.value })} /></label>)}</div>
      <div className="mt-6 flex flex-wrap justify-between gap-3">
        {line ? <button className="btn btn-ghost text-rose-700" onClick={() => { act(() => api.removeSupply(line.id)); onClose(); }}>Remove it</button> : <span />}
        <div className="flex gap-2"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!ready} onClick={save}>Save</button></div>
      </div>
    </Modal>
  );
}

function MachineForm({ f, line, onClose, act }: { f: Floor; line: MachineLine | null; onClose: () => void; act: Act }) {
  const [v, setV] = useState({ name: line?.name ?? '', room: (line?.room ?? 'doctor') as RoomKind, every: String(line?.serviceEveryMonths ?? 12), last: line?.lastService ?? '', note: line?.note ?? '' }); const [all, setAll] = useState(line?.all ?? true); const [uses, setUses] = useState<string[]>(line && !line.all ? line.uses : []);
  const save = () => { const body: MachineIn = { name: v.name.trim(), room: v.room, serviceEveryMonths: Math.round(n(v.every)), note: v.note.trim(), uses: all ? ['all'] : uses, ...(v.last ? { lastService: v.last } : {}) }; act(() => (line ? api.saveMachine(line.id, body) : api.addMachine(body))); onClose(); };
  return (
    <Modal title={line ? `Edit ${line.name}` : 'Add a machine'} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Intraoral scanner" /></Field>
        <Field label="Room"><select className="input" value={v.room} onChange={(e) => setV({ ...v, room: e.target.value as RoomKind })}>{f.roomKinds.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
        <Field label="Months between services" hint="0 if it has no service schedule."><input className="input" inputMode="numeric" value={v.every} onChange={(e) => setV({ ...v, every: e.target.value })} /></Field>
        <Field label="Last serviced"><input className="input" type="date" value={v.last} onChange={(e) => setV({ ...v, last: e.target.value })} /></Field>
      </div>
      <div className="mt-4"><Field label="Note"><input className="input" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="Service contract, who to call" /></Field></div>
      <h3 className="mt-5 text-sm font-bold text-slate-700">Which work needs it</h3>
      <label className="mt-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Every visit</label>
      {!all && <div className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">{f.work.map((w) => <label key={w.key} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={uses.includes(w.key)} onChange={(e) => setUses(e.target.checked ? [...uses, w.key] : uses.filter((k) => k !== w.key))} />{w.name}</label>)}</div>}
      <div className="mt-6 flex flex-wrap justify-between gap-3">
        {line ? <button className="btn btn-ghost text-rose-700" onClick={() => { act(() => api.removeMachine(line.id)); onClose(); }}>Remove it</button> : <span />}
        <div className="flex gap-2"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!v.name.trim()} onClick={save}>Save</button></div>
      </div>
    </Modal>
  );
}

export default function FloorPage({ ctx }: { ctx: Ctx }) {
  const { data: f, error, setData } = useLoad(() => api.floor());
  const [room, setRoom] = useState<RoomKind | null>(null); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(''); const [all, setAll] = useState(false); const [allMachines, setAllMachines] = useState(false);
  const [supply, setSupply] = useState<SupplyLine | 'new' | null>(null); const [machine, setMachine] = useState<MachineLine | 'new' | null>(null); const [clearing, setClearing] = useState(false);
  useEffect(() => { if (f && ctx.param) document.getElementById(`floor-${ctx.param}`)?.scrollIntoView({ block: 'start' }); /* a link from an agent lands on its section */ }, [!!f, ctx.param]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorNote error={error} />;
  if (!f) return <Spinner />;
  const act: Act = (fn) => { setBusy(true); setFail(''); fn().then((nf) => setData(nf)).catch((e: Error) => setFail(e.message)).finally(() => setBusy(false)); };
  const lines = f.supply.lines; const toOrder = lines.filter((l) => l.state === 'out' || l.state === 'now'); const soon = lines.filter((l) => l.state === 'soon'); const attention = f.machines.filter((m) => m.state !== 'ok');
  const picked = f.rooms.find((r) => r.kind === room) ?? null; const moving = lines.filter((l) => l.state === 'out' || l.state === 'now' || l.state === 'soon' || l.onOrder); const only = !all && moving.length > 0; const shown = only ? moving : lines;
  const machinesShown = allMachines || attention.length === 0 ? f.machines : attention;
  const busiest = (['hygiene', 'doctor', 'assistant'] as Chair[]).flatMap((c) => f.demand.weeks.filter((w) => w.chairs[c].capacity > 0).map((w) => ({ c, w, pct: Math.round((w.chairs[c].expected / w.chairs[c].capacity) * 100) }))).sort((a, b) => b.pct - a.pct)[0];
  return (
    <div>
      <PageHeader title="Practice map" sub="Your rooms, your machines and your shelf, set against the work the next twelve weeks will bring: what to order, from whom, and when a chair will run out of hours."
        right={<div className="flex flex-wrap gap-2"><button className="btn btn-ghost" onClick={() => setMachine('new')}>Add a machine</button><button className="btn btn-primary" onClick={() => setSupply('new')}>Add a supply</button></div>} />
      {f.sample && <SampleNote>The machines, shelf counts and suppliers here are a <strong>made-up sample</strong>, so the page has something to show. Change any count and the list becomes yours, or{' '}
        {clearing ? <><strong>clear all of it?</strong> <button className="font-semibold underline" onClick={() => { setClearing(false); act(() => api.clearFloor()); }}>Yes, start empty</button> · <button className="underline" onClick={() => setClearing(false)}>No, keep it</button></> : <button className="font-semibold underline" onClick={() => setClearing(true)}>start with an empty list →</button>}</SampleNote>}
      {f.sampleBook && <SampleNote>The forecast is built on the <strong>sample practice’s</strong> patients and appointments. <a className="font-semibold underline" href="#/settings">Connect your practice software or import your own →</a></SampleNote>}
      {fail && <ErrorNote error={fail} />}

      <section className="mb-6 rounded-2xl bg-brand-700 p-6 text-white shadow-card">
        <div className="text-sm font-semibold uppercase tracking-wide text-brand-100">The next twelve weeks</div>
        <p className="mt-1 max-w-3xl font-display text-2xl font-bold leading-snug sm:text-3xl">{f.headline.charAt(0).toUpperCase() + f.headline.slice(1)}</p>
      </section>

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="To order today" value={toOrder.length ? money(f.supply.orderNowCost) : 'Nothing'} hint={toOrder.length ? `${count(toOrder.length, 'item')}${soon.length ? `, ${soon.length} more within two weeks` : ''}` : soon.length ? `${count(soon.length, 'item')} within two weeks` : 'The shelf covers the weeks ahead'} />
        <Stat label="Supplies and lab, next 4 weeks" value={money(f.supply.spend4)} hint={`About ${money(f.supply.spend12)} over twelve weeks`} />
        <Stat label="Machines to look at" value={String(attention.length)} hint={attention.length ? attention.slice(0, 2).map((m) => m.name).join(', ') : 'Every machine is in service'} />
        <Stat label="Fullest week ahead" value={busiest ? `${busiest.pct}%` : 'None'} hint={busiest ? `${CHAIR[busiest.c].name}, week of ${shortDate(busiest.w.start)}, of staffed hours` : 'No chair is staffed'} />
      </div>

      <h2 className="h-section mb-1">Your rooms</h2>
      <p className="muted mb-3">Choose a room to see what is in it.</p>
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border-2 border-dashed border-stone-300 bg-stone-100/60 p-3 [grid-auto-flow:dense] sm:grid-cols-2 lg:grid-cols-4">{f.rooms.map((r) => <RoomTile key={r.kind} r={r} on={room === r.kind} pick={() => setRoom(room === r.kind ? null : r.kind)} />)}</div>
      {picked && <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="h-section"><span aria-hidden>{picked.icon}</span> {picked.name}</h2><p className="muted">{picked.plain}</p></div><button className="btn btn-ghost btn-sm" onClick={() => setRoom(null)}>Close</button></div>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">{picked.facts.map((x, i) => <li key={i}>{x}</li>)}</ul>
        {picked.machines.length > 0 && <><h3 className="mt-4 text-sm font-bold text-slate-700">Machines here</h3><ul className="divide-y divide-stone-100">{picked.machines.map((m) => <MachineRow key={m.id} m={m} act={act} busy={busy} today={f.today} edit={() => setMachine(m)} />)}</ul></>}
        {picked.supplies.length > 0 && <><h3 className="mt-4 text-sm font-bold text-slate-700">Kept here</h3><ul className="divide-y divide-stone-100">{picked.supplies.map((l) => <SupplyRow key={l.id} l={l} act={act} busy={busy} edit={() => setSupply(l)} />)}</ul></>}
        {picked.machines.length + picked.supplies.length === 0 && <p className="muted mt-3">Nothing is listed for this room yet.</p>}
      </Card>}
      {!picked && <div className="mb-6" />}

      <Forecast f={f} />
      <WorkAhead f={f} />

      <div id="floor-supplies" className="scroll-mt-4"><Suppliers list={f.supply.suppliers} act={act} busy={busy} /></div>

      <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2 className="h-section">The shelf</h2><p className="muted max-w-2xl">Each bar is how long the shelf lasts at the pace the forecast expects, out of twelve weeks. The dark line marks how long a delivery takes: a bar shorter than the line is already late.</p></div>
          {moving.length > 0 && <div className="flex flex-wrap gap-2"><button className={`btn btn-sm ${only ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={only} onClick={() => setAll(false)}>To order or on its way ({moving.length})</button><button className={`btn btn-sm ${only ? 'btn-ghost' : 'btn-primary'}`} aria-pressed={!only} onClick={() => setAll(true)}>All ({lines.length})</button></div>}
        </div>
        {shown.length === 0 ? <p className="muted mt-3">Nothing on the shelf yet. Add your first supply.</p> : <ul className="mt-2 divide-y divide-stone-100">{shown.map((l) => <SupplyRow key={l.id} l={l} act={act} busy={busy} edit={() => setSupply(l)} />)}</ul>}
        <p className="mt-3 text-xs text-slate-500">“Ordered” and “I placed this order” record that you ordered; ProfitDental does not send orders to a supplier.</p>
      </Card>

      <Card className="mb-6"><div id="floor-machines" className="scroll-mt-4" />
        <h2 className="h-section">Machines</h2><p className="muted max-w-2xl">What is down, what is due a service, and how much of the coming work depends on each.</p>
        {f.machines.length === 0 ? <p className="muted mt-3">No machines listed yet.</p> : <><ul className="mt-2 divide-y divide-stone-100">{machinesShown.map((m) => <MachineRow key={m.id} m={m} act={act} busy={busy} today={f.today} edit={() => setMachine(m)} />)}</ul>
          {attention.length > 0 && attention.length < f.machines.length && <button className="mt-2 text-sm font-semibold text-brand-700 underline" onClick={() => setAllMachines(!allMachines)}>{allMachines ? 'Show only what needs a look' : `Show all ${f.machines.length} machines`}</button>}</>}
      </Card>

      <p className="muted">The Supply agent turns what needs doing here into decisions on <a className="font-semibold text-brand-700 underline" href="#/agents">Your agents</a>.</p>

      {supply && <SupplyForm f={f} line={supply === 'new' ? null : supply} onClose={() => setSupply(null)} act={act} />}
      {machine && <MachineForm f={f} line={machine === 'new' ? null : machine} onClose={() => setMachine(null)} act={act} />}
    </div>
  );
}
