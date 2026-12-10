import type { Ctx } from '../App';
import { api, money, shortDate } from '../lib/api';
import { Card, Stat, Pill, SampleNote, Spinner, ErrorNote, useLoad } from '../components/ui';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };

export default function TodayPage({ ctx }: { ctx: Ctx }) {
  const { data: d, error } = useLoad(api.today);
  if (error) return <ErrorNote error={error} />;
  if (!d) return <Spinner />;
  const m = d.metrics;
  return (
    <div>
      <header className="mb-6">
        <h1 className="h-page">{greeting()}, {ctx.practice.doctor.replace(/,.*$/, '')}</h1>
        <p className="mt-1 text-base text-slate-600">{new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })} · here is where to spend your attention.</p>
      </header>
      {ctx.status.samplePractice && <SampleNote>You are looking at a <strong>sample practice</strong> with made-up patients and neighbours, so you can see how everything works. <a className="font-semibold underline" href="#/settings">Add your own practice →</a></SampleNote>}

      <section className="mb-6 overflow-hidden rounded-2xl bg-brand-700 text-white shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <div className="text-sm font-semibold uppercase tracking-wide text-brand-100">Waiting in your patient list</div>
            <div className="mt-1 font-display text-5xl font-bold tabular-nums">{money(d.totalExpected)}</div>
            <p className="mt-2 max-w-xl text-brand-50">That is what following up with the right patients is likely to bring in, based on your own booking and treatment history.</p>
          </div>
          <button className="btn bg-white text-brand-800 hover:bg-brand-50" onClick={() => ctx.go('patients')}>See who to contact →</button>
        </div>
      </section>

      <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><div className="text-sm font-bold uppercase tracking-wide text-brand-700">🧭 Your profit plan</div>
            <p className="mt-1 text-lg font-semibold leading-snug text-slate-900">{d.plan.headline}</p></div>
          <button className="btn btn-primary btn-sm" onClick={() => ctx.go('plan')}>Open the plan →</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {d.plan.chairs.map((c) => <div key={c.provider} className="min-w-[180px] flex-1"><div className="flex justify-between text-sm"><span className="font-semibold text-slate-700">{c.label}</span><span className="tabular-nums text-slate-500">{c.pct}% booked</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-200" role="img" aria-label={`${c.label}: ${c.pct}% booked, ${c.open} hours open`}><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, c.pct)}%` }} /></div></div>)}
        </div>
        {d.plan.moves[0] && <p className="mt-3 text-sm text-slate-600"><strong className="text-slate-800">First:</strong> {d.plan.moves[0].title}.</p>}
      </Card>

      {(d.floor.orderNow > 0 || d.floor.machines > 0) && <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><div className="text-sm font-bold uppercase tracking-wide text-brand-700">🗺️ Your rooms and shelf{d.floor.sample && <span className="ml-2 font-normal normal-case tracking-normal text-slate-500">sample shelf</span>}</div>
            <p className="mt-1 text-lg font-semibold leading-snug text-slate-900">{d.floor.headline.charAt(0).toUpperCase() + d.floor.headline.slice(1)}</p></div>
          <button className="btn btn-primary btn-sm" onClick={() => ctx.go('floor')}>Open the map →</button>
        </div>
      </Card>}

      {d.agents.waiting > 0 && <Card className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><div className="text-sm font-bold uppercase tracking-wide text-brand-700">🏛️ Your agents</div>
            <p className="mt-1 text-lg font-semibold leading-snug text-slate-900">{d.agents.waiting} decision{d.agents.waiting === 1 ? '' : 's'} waiting for you, worth about {money(d.agents.worth)}.{d.agents.conflicts > 0 && ` Two agents disagree on ${d.agents.conflicts === 1 ? 'one' : d.agents.conflicts}.`}</p></div>
          <button className="btn btn-primary btn-sm" onClick={() => ctx.go('agents')}>Decide now →</button>
        </div>
        <ol className="mt-3 space-y-1 text-sm text-slate-600">{d.agents.top.map((a, i) => <li key={a.id}><strong className="text-slate-800">{i + 1}. {a.title}</strong>{a.value > 0 && <> · {money(a.value)}</>}</li>)}</ol>
      </Card>}

      <h2 className="h-section mb-3">Three things to do this week</h2>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        {d.moves.map((mv, i) => (
          <Card key={mv.key} className="flex flex-col">
            <div className="mb-2 flex items-center justify-between"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-800">{i + 1}</span><span className="text-xl font-bold tabular-nums text-brand-700">{money(mv.expected)}</span></div>
            <h3 className="text-base font-bold text-slate-900">{mv.title}</h3>
            <p className="mt-1 flex-1 text-sm text-slate-600">{mv.action}</p>
            <button className="btn btn-ghost btn-sm mt-4 self-start" onClick={() => ctx.go('patients', mv.key)}>Show the {mv.patients} patients</button>
          </Card>
        ))}
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="border-amber-200 bg-amber-50 lg:col-span-1">
          <div className="text-sm font-bold uppercase tracking-wide text-amber-700">💡 Today's local marketing tip{d.tip.seasonal ? ' · in season' : ''}</div>
          <p className="mt-2 text-lg leading-snug text-slate-800">{d.tip.text}</p>
        </Card>
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between"><h2 className="h-section">Your marketing this month</h2><button className="btn btn-primary btn-sm" onClick={() => ctx.go('create')}>Make something</button></div>
          <div className="mt-3 grid grid-cols-3 gap-3 text-center">
            {[['Published', d.content.glance.published], ['Being worked on', d.content.glance.inProduction], ['Approved, waiting to post', d.content.waiting]].map(([l, v]) => <div key={String(l)} className="rounded-xl bg-stone-50 p-3"><div className="text-2xl font-bold tabular-nums">{v}</div><div className="text-xs text-slate-500">{l}</div></div>)}
          </div>
          {d.content.dueThisWeek.length > 0 && <div className="mt-3 text-sm text-slate-600"><strong>Due this week:</strong> {d.content.dueThisWeek.map((x) => `${x.title} (${shortDate(x.date)})`).join(' · ')}</div>}
          {d.content.gaps.length > 0 && <div className="mt-2 text-sm text-slate-600"><strong>Still to cover this month:</strong> {d.content.gaps.map((g) => `${g.name} (${g.gap} more)`).join(' · ')}</div>}
        </Card>
      </div>

      <h2 className="h-section mb-3">Your practice at a glance</h2>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active patients" value={m.activePatients.toLocaleString('en-US')} hint="Seen in the last 18 months" />
        <Stat label="Revenue per patient" value={money(m.revenuePerPatient)} hint="Average over the last 12 months" />
        <Stat label="Up to date on cleanings" value={m.recallCurrentPct + '%'} hint={m.recallCurrentPct >= 80 ? 'Healthy' : 'Aim for 80% or more'} />
        <Stat label="Treatment accepted" value={m.acceptancePct + '%'} hint={m.acceptancePct >= 65 ? 'Healthy' : 'Aim for 65% or more'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <div className="mb-1 flex items-center justify-between"><h3 className="font-bold">Nearby practices</h3><a className="text-sm font-semibold text-brand-700 underline" href="#/competitors">Compare</a></div>
          {d.market.finding ? <><p className="text-sm font-semibold text-slate-800">{d.market.finding.title}</p><p className="mt-1 text-sm text-slate-600">{d.market.finding.action}</p></> : <p className="muted">Add the practices near you to see how you compare.</p>}
        </Card>
        <Card>
          <div className="mb-1 flex items-center justify-between"><h3 className="font-bold">What patients want</h3><a className="text-sm font-semibold text-brand-700 underline" href="#/demand">See all</a></div>
          {d.market.focus && <p className="text-sm text-slate-700"><Pill tone="green">Promote</Pill> <strong>{d.market.focus.name}</strong>: {d.market.focus.why}</p>}
          {d.market.toAdd && <p className="mt-2 text-sm text-slate-700"><Pill tone="amber">Consider adding</Pill> <strong>{d.market.toAdd.name}</strong>: {d.market.toAdd.why}</p>}
        </Card>
        <Card>
          <div className="mb-1 flex items-center justify-between"><h3 className="font-bold">Your team</h3><a className="text-sm font-semibold text-brand-700 underline" href="#/team">Hiring & pay</a></div>
          <p className="text-sm text-slate-700"><Pill tone={d.hiring.verdict === 'hire now' ? 'red' : d.hiring.verdict === 'plan for it' ? 'amber' : 'gray'}>{d.hiring.verdict === 'hire now' ? 'Hire now' : d.hiring.verdict === 'plan for it' ? 'Plan for it' : 'Not yet'}</Pill> <strong>{d.hiring.title}</strong></p>
          <p className="mt-1 text-sm text-slate-600">{d.hiring.headline}</p>
        </Card>
      </div>
      {d.events.length > 0 && <Card className="mt-4"><div className="mb-1 flex items-center justify-between"><h3 className="font-bold">Coming up nearby</h3><a className="text-sm font-semibold text-brand-700 underline" href="#/grow/events">All events</a></div>
        <ul className="space-y-1 text-sm text-slate-700">{d.events.map((e) => <li key={e.id}><strong>{shortDate(e.start)}</strong> · {e.name}{e.where ? `, ${e.where}` : ''}. <span className="text-slate-500">{e.idea}</span></li>)}</ul></Card>}
    </div>
  );
}
