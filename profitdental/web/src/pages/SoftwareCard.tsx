import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, ApiError, type Pms, type PmsImport } from '../lib/api';
import { Card, Pill, ErrorNote, Spinner, useLoad } from '../components/ui';

const FILES = [{ key: 'patients', label: 'Patient list', required: true }, { key: 'visits', label: 'Completed treatment' }, { key: 'plans', label: 'Treatment plans' }, { key: 'appointments', label: 'Future appointments' }] as const;
const OTHER = { key: 'other', name: 'Another system', ways: ['exports'], plain: 'Any practice software can export these four lists as CSV. ProfitDental reads the usual column names and tells you which it recognised.', steps: ['Export the patient list, completed procedures, treatment plans and future appointments as CSV.', 'Choose them below.'], limits: 'The exports are as fresh as the last time you chose them.' } as const;
const VIA = { api: 'its API', bridge: 'the office bridge', exports: 'report exports' } as const;
const FIELD: Record<string, string> = { patient_id: 'patient number', name: 'name', first_name: 'first name', last_name: 'last name', date_of_birth: 'date of birth', phone: 'phone', email: 'email', insurance: 'insurance', benefit_max: 'yearly maximum', benefit_remaining: 'benefits remaining', member_plan: 'membership plan', do_not_contact: 'do not contact', status: 'status', date: 'date', code: 'procedure code', fee: 'fee', proposed_on: 'date planned', type: 'reason', hygiene: 'hygiene' };
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const counts = (c: Record<string, number>) => Object.entries(c).map(([k, n]) => `${n.toLocaleString('en-US')} ${k}`).join(', ');

/** where the patient book comes from: Open Dental's API, the office bridge, or report exports chosen here */
export default function SoftwareCard({ ctx }: { ctx: Ctx }) {
  const { data: p, error, setData } = useLoad<Pms>(() => api.pms());
  const [sys, setSys] = useState<string | null>(null); const [files, setFiles] = useState<Record<string, string>>({}); const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState<PmsImport | null>(null); const [unread, setUnread] = useState<string[]>([]);
  const running = !!p?.openDental.running;
  /* a read from Open Dental runs on the server: ask how it is going until it ends, then load the app's figures again */
  useEffect(() => { if (!running) return; const t = setInterval(() => { void api.pms().then((np) => { setData(np); if (!np.openDental.running) void ctx.refresh(); }).catch(() => {}); }, 2000); return () => clearInterval(t); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Card className="mb-6"><ErrorNote error={error} /></Card>;
  if (!p) return <Card className="mb-6"><Spinner /></Card>;
  const systems = [...p.systems, OTHER]; const chosen = systems.find((s) => s.key === (sys ?? p.connection?.system ?? 'opendental')) ?? systems[0]!; const od = p.openDental;
  const pick = async (key: string, f: File | undefined) => { if (!f) return; setFiles({ ...files, [key]: await f.text() }); setNames({ ...names, [key]: f.name }); setDone(null); setUnread([]); };
  const bring = async () => { setBusy(true); setErr(''); setUnread([]); try { const r = await api.pmsExports(chosen.key, files); setDone(r); setData(r); await ctx.refresh(); } catch (e) { setErr((e as Error).message); if (e instanceof ApiError && Array.isArray(e.body.notes)) setUnread(e.body.notes as string[]); } finally { setBusy(false); } };
  const read = async () => { setErr(''); try { setData(await api.syncOpenDental()); } catch (e) { setErr((e as Error).message); } };
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center gap-2"><h2 className="h-section">Your practice software</h2>
        {p.connection ? <Pill tone="green">✓ {systems.find((s) => s.key === p.connection!.system)?.name ?? 'Your software'} · read {when(p.connection.at)}</Pill> : p.sampleBook ? <Pill tone="amber">Using sample patients</Pill> : <Pill tone="green">Using your own list</Pill>}</div>
      <p className="muted mb-4">Connect the system your office already runs, so the patient lists, the Profit plan and the Practice map work from your own schedule and history.{p.connection && <> Last read through {VIA[p.connection.via]}: {counts(p.connection.counts)}.</>}</p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Practice software">{systems.map((s) => <button key={s.key} role="tab" aria-selected={chosen.key === s.key} className={`btn btn-sm ${chosen.key === s.key ? 'btn-primary' : 'btn-ghost'}`} onClick={() => { setSys(s.key); setDone(null); setErr(''); setUnread([]); }}>{s.name}</button>)}</div>

      <p className="text-sm text-slate-700">{chosen.plain}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">{chosen.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <p className="mt-2 text-sm text-slate-500">{chosen.limits}</p>

      {chosen.key === 'opendental' && <div className="mt-4 rounded-xl border border-stone-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">Open Dental’s API {od.configured ? <Pill tone="green">✓ Keys are set</Pill> : <Pill tone="gray">Not connected</Pill>}</div>
            <div className="text-sm text-slate-600">{od.configured ? <>Reading from <span className="break-all">{od.where}</span>{od.everyHours > 0 && <>, again every {od.everyHours} hours</>}.</> : <>Set <code>OPENDENTAL_DEVELOPER_KEY</code> and <code>OPENDENTAL_CUSTOMER_KEY</code> on the server, then come back here.</>}</div></div>
          <button className="btn btn-primary" disabled={!od.configured || running} onClick={() => void read()}>{running ? 'Reading…' : 'Read from Open Dental now'}</button>
        </div>
        {running && <p className="mt-2 flex items-center gap-2 text-sm text-slate-600"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />{od.progress}. The first read can take several minutes: Open Dental limits how fast it may be asked.</p>}
        {!running && od.error && <ErrorNote error={`The last read did not finish: ${od.error}`} />}
        {!running && !od.error && od.finishedAt && <p className="mt-2 text-sm text-emerald-800">{od.progress}, {when(od.finishedAt)}.</p>}
      </div>}

      {chosen.ways.includes('bridge' as never) && <div className="mt-3 rounded-xl border border-stone-200 p-4">
        <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">The office bridge {p.bridge.configured ? <Pill tone="green">✓ Switched on</Pill> : <Pill tone="gray">Off</Pill>}</div>
        <p className="text-sm text-slate-600">A small program for one office computer. It {chosen.key === 'opendental' ? 'reads Open Dental’s Local API on your network' : 'picks up the exports you save in one folder'} and sends them here on a schedule, so nobody has to choose files by hand. {p.bridge.configured ? 'This server accepts it.' : <>To switch it on, set <code>PROFITDENTAL_BRIDGE_TOKEN</code> on the server and give the same value to the bridge. The steps are in DEPLOY.md.</>}</p>
      </div>}

      <h3 className="mt-5 text-sm font-bold text-slate-700">{chosen.key === 'opendental' ? 'Or choose export files by hand' : 'Choose the export files'}</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">{FILES.map((f) => (
        <label key={f.key} className="block rounded-xl border border-stone-200 p-3"><span className="label">{f.label}{'required' in f ? '' : <span className="ml-2 font-normal text-slate-400">optional</span>}</span>
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="block w-full text-sm" onChange={(e) => void pick(f.key, e.target.files?.[0])} />
          <span className="mt-1 block text-xs text-slate-500">{names[f.key] ? `Chosen: ${names[f.key]}` : `Usual columns: ${ctx.catalog.importColumns[f.key]}`}</span></label>))}</div>
      {err && <ErrorNote error={err} />}
      {unread.length > 0 && <ul className="mb-2 list-disc pl-5 text-sm text-rose-800">{unread.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {done && <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
        <p><strong>Read {counts(done.counts)}.</strong>{Object.values(done.skipped).some((n) => n > 0) && ` Rows that could not be used: ${Object.entries(done.skipped).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ')}.`}{done.matchedByName > 0 && ` ${done.matchedByName.toLocaleString('en-US')} rows were matched to a patient by name.`} <a className="font-semibold underline" href="#/patients">See who to contact →</a></p>
        <p className="mt-2 font-semibold">Check that these columns are the right ones:</p>
        <ul className="list-disc pl-5">{Object.entries(done.columns).map(([list, c]) => <li key={list}><strong>{FILES.find((f) => f.key === list)?.label ?? list}:</strong> {Object.entries(c!.found).map(([field, h]) => `${FIELD[field] ?? field} from “${h.replace(/_/g, ' ')}”`).join(', ') || 'nothing recognised'}{c!.titleLines > 0 && ` (skipped ${c!.titleLines} title line${c!.titleLines === 1 ? '' : 's'})`}</li>)}</ul>
        {done.notes.length > 0 && <ul className="mt-2 list-disc pl-5">{done.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      </div>}
      <div className="mt-4 flex flex-wrap items-center gap-3"><button className="btn btn-primary" disabled={busy || !files.patients} onClick={() => void bring()}>{busy ? 'Reading…' : 'Bring in these files'}</button>
        <span className="text-sm text-slate-500">🔒 Patient names and history are kept in {ctx.status.storage.kind === 'spanner' ? 'your Spanner database' : 'a file on this server'} and are never sent to an AI model.</span></div>
      {p.connection && p.connection.notes.length > 0 && !done && <ul className="mt-3 list-disc pl-5 text-sm text-slate-500">{p.connection.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{p.tried}</p>
    </Card>
  );
}
