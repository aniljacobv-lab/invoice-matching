import { useState } from 'react';
import type { Ctx } from '../App';
import { api, type Practice } from '../lib/api';
import { Card, Pill, ErrorNote, PageHeader } from '../components/ui';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet');
const FILES = [{ key: 'patients', label: 'Patient list', required: true }, { key: 'visits', label: 'Completed treatment' }, { key: 'plans', label: 'Treatment plans' }, { key: 'appointments', label: 'Future appointments' }] as const;

function Profile({ ctx }: { ctx: Ctx }) {
  const [p, setP] = useState<Practice>(ctx.practice); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const set = <K extends keyof Practice>(k: K, v: Practice[K]) => { setP({ ...p, [k]: v }); setMsg(''); };
  const toggle = (k: 'services' | 'features', v: string) => set(k, p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v]);
  const save = async () => { setBusy(true); setErr(''); try { const { sample: _s, ...rest } = p; await api.savePractice(rest); await ctx.refresh(); setMsg('Saved ✓'); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const text = (k: 'name' | 'doctor' | 'city' | 'state' | 'phone' | 'website' | 'bookingUrl' | 'tagline' | 'newPatientOffer', label: string, wide = false, hint = '') => <label className={wide ? 'sm:col-span-2' : ''}><span className="label">{label}{hint && <span className="ml-2 font-normal text-slate-400">{hint}</span>}</span><input className="input" value={p[k]} onChange={(e) => set(k, e.target.value)} /></label>;
  const count = (k: 'dentists' | 'hygienists' | 'operatories' | 'nextNewPatientSlotDays' | 'reviewCount', label: string) => <label><span className="label">{label}</span><input type="number" min={0} className="input" value={p[k]} onChange={(e) => set(k, Math.max(0, Math.round(Number(e.target.value) || 0)))} /></label>;
  return (
    <Card className="mb-6">
      <h2 className="h-section mb-1">Your practice</h2><p className="muted mb-4">Everything the app writes and recommends is built on this. It takes about five minutes.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {text('name', 'Practice name')}{text('doctor', 'Lead dentist')}{text('city', 'Town or city')}{text('state', 'State')}{text('phone', 'Phone')}{text('website', 'Website')}
        {text('bookingUrl', 'Online booking link', true)}{text('tagline', 'One line that says who you are', true)}{text('newPatientOffer', 'New-patient offer', true, 'leave empty for none')}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {count('dentists', 'Dentists')}{count('hygienists', 'Hygienists')}{count('operatories', 'Treatment rooms')}{count('nextNewPatientSlotDays', 'Days until a new patient can be seen')}
        <label><span className="label">Google rating</span><input type="number" step="0.1" min={0} max={5} className="input" value={p.rating} onChange={(e) => set('rating', Math.min(5, Math.max(0, Number(e.target.value) || 0)))} /></label>
        {count('reviewCount', 'Google reviews')}
        <label><span className="label">Cost of living in your area</span><select className="input" value={p.costOfLiving} onChange={(e) => set('costOfLiving', e.target.value as Practice['costOfLiving'])}><option value="lower">Lower than average</option><option value="average">About average</option><option value="higher">Higher than average</option></select></label>
        <div className="flex gap-3"><label><span className="label">Main colour</span><input type="color" className="h-10 w-16 rounded-lg border border-stone-300" value={p.brandColor} onChange={(e) => set('brandColor', e.target.value)} /></label><label><span className="label">Accent</span><input type="color" className="h-10 w-16 rounded-lg border border-stone-300" value={p.accentColor} onChange={(e) => set('accentColor', e.target.value)} /></label></div>
      </div>
      <div className="label mt-5">Services you offer</div>
      <div className="flex flex-wrap gap-2">{ctx.catalog.services.map((s) => <button key={s.key} type="button" aria-pressed={p.services.includes(s.key)} className={`btn btn-sm ${p.services.includes(s.key) ? 'btn-primary' : 'btn-ghost'}`} onClick={() => toggle('services', s.key)}>{s.name}</button>)}</div>
      <div className="label mt-4">Conveniences you offer</div>
      <div className="flex flex-wrap gap-2">{ctx.catalog.features.map((f) => <button key={f.key} type="button" aria-pressed={p.features.includes(f.key)} title={f.plain} className={`btn btn-sm ${p.features.includes(f.key) ? 'btn-primary' : 'btn-ghost'}`} onClick={() => toggle('features', f.key)}>{f.name}</button>)}</div>
      {err && <ErrorNote error={err} />}
      <div className="mt-5 flex items-center gap-3"><button className="btn btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save my practice'}</button>{msg && <span className="text-sm font-semibold text-emerald-700">{msg}</span>}</div>
    </Card>
  );
}

function Import({ ctx }: { ctx: Ctx }) {
  const [files, setFiles] = useState<Record<string, string>>({}); const [names, setNames] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState<{ counts: Record<string, number>; skipped: Record<string, number> } | null>(null);
  const pick = async (key: string, f: File | undefined) => { if (!f) return; setFiles({ ...files, [key]: await f.text() }); setNames({ ...names, [key]: f.name }); setDone(null); };
  const go = async () => { setBusy(true); setErr(''); try { setDone(await api.importPatients(files)); await ctx.refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center gap-2"><h2 className="h-section">Your patients</h2>{ctx.status.sampleBook ? <Pill tone="amber">Using sample patients</Pill> : <Pill tone="green">Using your own list</Pill>}</div>
      <p className="muted mb-4">Export four reports from your practice software (Dentrix, Eaglesoft, Open Dental and others all export CSV) and choose them here. Only the patient list is required; the others make the recommendations sharper.</p>
      <div className="grid gap-3 sm:grid-cols-2">{FILES.map((f) => (
        <label key={f.key} className="block rounded-xl border border-stone-200 p-3"><span className="label">{f.label}{'required' in f ? '' : <span className="ml-2 font-normal text-slate-400">optional</span>}</span>
          <input type="file" accept=".csv,text/csv" className="block w-full text-sm" onChange={(e) => void pick(f.key, e.target.files?.[0])} />
          <span className="mt-1 block text-xs text-slate-500">{names[f.key] ? `Chosen: ${names[f.key]}` : `Columns: ${ctx.catalog.importColumns[f.key]}`}</span></label>))}</div>
      {err && <ErrorNote error={err} />}
      {done && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Read {Object.entries(done.counts).map(([k, n]) => `${n.toLocaleString('en-US')} ${k}`).join(', ')}.{Object.values(done.skipped).some((n) => n > 0) && ` Skipped rows that could not be read: ${Object.entries(done.skipped).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ')}.`} <a className="font-semibold underline" href="#/patients">See who to contact →</a></p>}
      <div className="mt-4 flex flex-wrap items-center gap-3"><button className="btn btn-primary" disabled={busy || !files.patients} onClick={() => void go()}>{busy ? 'Reading…' : 'Bring in my patients'}</button>
        <span className="text-sm text-slate-500">🔒 Patient names and history are kept in {ctx.status.storage.kind === 'spanner' ? 'your Spanner database' : 'a file on this server'} and are never sent to an AI model.</span></div>
    </Card>
  );
}

function Row({ name, ok, label, children }: { name: string; ok: boolean; label: string; children: React.ReactNode }) {
  return <li className="flex flex-wrap items-start gap-3 py-3"><span className="w-44 shrink-0 font-semibold text-slate-900">{name}</span><Pill tone={ok ? 'green' : 'gray'}>{label}</Pill><span className="min-w-0 flex-1 basis-64 text-sm text-slate-600">{children}</span></li>;
}

function Connections({ ctx }: { ctx: Ctx }) {
  const { ai, channels, storage, warehouse, ledger, signIn, connector } = ctx.status; const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const sync = async () => { setBusy(true); setErr(''); try { await api.syncWarehouse(); await ctx.refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <Card className="mb-6">
      <h2 className="h-section mb-1">Connections</h2><p className="muted mb-2">Each of these is switched on by whoever set up this server, with the settings named below. The app works without any of them.</p>
      {err && <ErrorNote error={err} />}
      <ul className="divide-y divide-stone-100">
        <Row name="Database (Spanner)" ok={storage.kind === 'spanner' && storage.connected} label={storage.kind === 'spanner' ? (storage.connected ? 'Connected' : 'Last save failed') : storage.configured ? 'Not ready' : 'Not set up'}>
          {storage.kind === 'spanner' ? <>Your practice is kept in Google Cloud Spanner: <code className="text-xs">{storage.where}</code>. Last saved {when(storage.lastSavedAt)}.{storage.lastError && <span className="block text-rose-700">{storage.lastError}</span>}</>
            : storage.configured ? <>Spanner is set up but not ready: {storage.reason} Until then your practice is kept in a file on this server.</>
            : <>Your practice is kept in a file on this server. For Google Cloud Spanner set <code className="text-xs">SPANNER_INSTANCE</code> and <code className="text-xs">PROFITDENTAL_SPANNER_DATABASE</code>, then run <code className="text-xs">npm run spanner:apply</code>.</>}
        </Row>
        <Row name="Reporting (BigQuery)" ok={warehouse.connected} label={warehouse.connected ? 'Connected' : warehouse.configured ? (warehouse.syncing ? 'Loading' : 'Not reachable') : 'Not set up'}>
          {warehouse.configured ? <>A copy for reporting, with nothing that names a patient, is kept in BigQuery: <code className="text-xs">{warehouse.where}</code>. Last loaded {when(warehouse.lastSyncAt)}{warehouse.tables.length > 0 && <> · {warehouse.tables.map((t) => `${t.name.replace(/^pd_[^_]+_/, '')} ${t.rows.toLocaleString('en-US')}`).join(', ')}</>}.
            {warehouse.lastError && <span className="block text-rose-700">{warehouse.lastError}</span>} <button className="ml-1 font-semibold text-brand-700 underline" disabled={busy} onClick={() => void sync()}>{busy ? 'Loading…' : 'Load it again now'}</button></>
            : <>Off. Set <code className="text-xs">PROFITDENTAL_BQ_DATASET</code> to keep a reporting copy in Google BigQuery (no patient names, phone numbers or emails go there).</>}
        </Row>
        <Row name="Sign-in" ok={signIn.mode === 'firebase' && !signIn.reason} label={signIn.mode === 'firebase' ? (signIn.reason ? 'Needs attention' : 'On') : signIn.mode === 'locked' ? 'Locked' : 'Off'}>
          {signIn.mode === 'firebase' ? <>Only Google accounts on the practice's list get in, and every request is checked on the server.{signIn.reason && <span className="block text-rose-700">{signIn.reason}</span>} The list is <code className="text-xs">PROFITDENTAL_ALLOWED_EMAILS</code>.</>
            : <>Anyone who can reach this address can open the app. That is fine on your own computer. Before it goes on the internet, set <code className="text-xs">PROFITDENTAL_AUTH=firebase</code>, <code className="text-xs">FIREBASE_PROJECT_ID</code>, <code className="text-xs">FIREBASE_WEB_API_KEY</code> and <code className="text-xs">PROFITDENTAL_ALLOWED_EMAILS</code>.</>}
        </Row>
        <Row name="AI writing & research" ok={ai.available} label={ai.available ? 'On' : 'Off'}>{ai.available ? <>On. The first model below answers; if it cannot, the next one does, and the app says which one answered. Every model is given totals and counts about your practice, never a patient's name or record.{ai.last && <span className="block text-slate-500">Last answer: {ai.last.name} ({ai.last.model}){ai.last.fallback && <>, after {ai.last.passed.map((x) => x.provider).join(' and ')} could not</>}.</span>}</> : <>{ai.reason} Until then, drafts come from the built-in library and the research buttons are greyed out.</>}</Row>
        {ai.providers.map((m) => <Row key={m.key} name={`· ${m.name}`} ok={m.connected && !m.resting} label={m.connected ? (m.resting ? 'Resting' : m.order === 1 ? 'First choice' : `Choice ${m.order}`) : 'Not connected'}>
          {m.maker}.{m.connected && m.model && <> Model <code className="text-xs">{m.model}</code>.</>} {m.note} {m.connected && !m.searches && 'Used for writing and questions; it does not do the live web research here.'}</Row>)}
        <Row name="Agents' ledger (Centauri)" ok={ledger.connected} label={ledger.connected ? 'Connected' : ledger.configured ? 'Not reachable' : 'Not set up'}>
          {ledger.configured ? <>Every answer you give an agent is also written to your Centauri database at <code className="text-xs">{ledger.where}</code>, with when it was decided and when it was recorded{ledger.events != null && <> ({ledger.events.toLocaleString('en-US')} facts there in all)</>}. Totals only, never a patient. Last written {when(ledger.lastWriteAt)}.{ledger.lastError && <span className="block text-rose-700">{ledger.lastError}</span>}</>
            : <>Off. Set <code className="text-xs">CENTAURI_URL</code> and <code className="text-xs">CENTAURI_TOKEN</code> to keep the agents' record in your Centauri database as well. The record is kept here either way.</>}
        </Row>
        <Row name="Connector for Claude" ok={connector} label={connector ? 'On' : 'Off'}>
          {connector ? <>Claude and other assistants can read your agents' suggestions, the plan and the record at <code className="text-xs">{window.location.origin}/mcp</code>, with the token set on the server. Read-only, totals only.</>
            : <>Off. Set <code className="text-xs">PROFITDENTAL_MCP_TOKEN</code> to let Claude and other assistants read your agents' suggestions and the plan (read-only, totals only, never a patient).</>}
        </Row>
        {channels.filter((c) => c.mode === 'direct').map((c) => <Row key={c.key} name={c.label} ok={c.connected} label={c.connected ? 'Posts for you' : 'Copy and paste'}>{c.note}</Row>)}
        <Row name="Other channels" ok={false} label="Copy and paste">{channels.filter((c) => c.mode === 'manual').map((c) => c.label).join(', ')}: the app writes the post for each one's length and style, you paste it in.</Row>
      </ul>
    </Card>
  );
}

export default function SettingsPage({ ctx }: { ctx: Ctx }) {
  const [err, setErr] = useState('');
  const reset = async () => { if (!window.confirm('Go back to the sample practice? Your practice details, pieces, competitors, events and imported patients will be erased. This cannot be undone.')) return; try { await api.reset(); await ctx.refresh(); ctx.go('today'); } catch (e) { setErr((e as Error).message); } };
  return (
    <div>
      <PageHeader title="Settings" sub="Tell the app about your practice, bring in your patients, and see what is connected." />
      <Profile key={ctx.practice.name + ctx.practice.sample} ctx={ctx} />
      <Import ctx={ctx} />
      <Connections ctx={ctx} />
      <Card><h2 className="h-section mb-1">Start over</h2><p className="muted mb-3">Erase everything and return to the sample practice.</p>{err && <ErrorNote error={err} />}<button className="btn btn-ghost !border-rose-300 !text-rose-700" onClick={() => void reset()}>Reset to the sample practice</button></Card>
    </div>
  );
}
