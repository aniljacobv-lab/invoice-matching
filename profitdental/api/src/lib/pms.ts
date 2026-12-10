// Connections to the practice's own software, so the patient book does not have to be typed or
// exported by hand each time.
//
//   Open Dental      its own REST API (api.opendental.com, or the Local API on the office network)
//   Dentrix          no web API exists for an office-installed Dentrix: its report exports are read,
//                    by upload or sent by the bridge that runs on an office computer (src/bridge.ts)
//   Dentrix Ascend   its report exports (Power Reporting, CSV). Its API is for signed partners only
//                    and is not published, so nothing here calls it
//
// All of them end as the same PatientBook the CSV importer makes. Nothing in this file has been run
// against a real Open Dental, Dentrix or Dentrix Ascend system: the tests use stand-ins built from
// the vendors' published field names.
import type { PatientBook, Patient, Visit, PlanItem, Appointment, ISODate } from '../types.js';
import { parseCsv, toISO, importBook, type ImportResult } from './importer.js';

export type PmsKey = 'opendental' | 'dentrix' | 'ascend' | 'other';
export type PmsVia = 'api' | 'bridge' | 'exports';
export interface PmsSystem { key: PmsKey; name: string; ways: PmsVia[]; plain: string; steps: string[]; limits: string }
export const PMS_SYSTEMS: PmsSystem[] = [
  { key: 'opendental', name: 'Open Dental', ways: ['api', 'bridge', 'exports'], plain: 'Read straight from Open Dental’s own API: patients, completed work, planned treatment and the schedule.',
    steps: ['In Open Dental, turn on the API (Setup, Advanced Setup, API) and make a customer key for ProfitDental.', 'Give the server the developer key and that customer key (OPENDENTAL_DEVELOPER_KEY, OPENDENTAL_CUSTOMER_KEY).', 'If Open Dental only answers inside the office (the Local API), run the ProfitDental bridge on an office computer instead.'],
    limits: 'Open Dental has no supply or equipment list in its API, and no "benefits remaining" figure: those two come from you.' },
  { key: 'dentrix', name: 'Dentrix (installed in the office)', ways: ['bridge', 'exports'], plain: 'Dentrix in the office has no web API. ProfitDental reads its report exports, sent by the bridge on an office computer or chosen here by hand.',
    steps: ['Export four lists from Dentrix as CSV: patients, completed procedures, unscheduled treatment plans and the appointment list.', 'Choose them below, or save them in one folder and let the bridge send them on a schedule.', 'Direct database access is offered only through Henry Schein One’s Dentrix Developer Program, under a signed agreement.'],
    limits: 'Column names differ between Dentrix versions. ProfitDental shows which columns it recognised so you can check before relying on it.' },
  { key: 'ascend', name: 'Dentrix Ascend', ways: ['exports'], plain: 'Dentrix Ascend is in the cloud. ProfitDental reads the CSV exports from its Power Reporting.',
    steps: ['In Dentrix Ascend, open Power Reporting and export as CSV: the patient list, production detail, the unscheduled treatment report and the scheduled appointments.', 'Choose them below.', 'A live connection needs the Dentrix Ascend API, which Henry Schein One gives only to approved partners; ProfitDental does not have it.'],
    limits: 'Until that partner access exists, the exports are as fresh as the last time you chose them.' },
];
export class PmsError extends Error { constructor(message: string, readonly status = 502) { super(message); } }

/* ── report exports: any column names the vendors use, mapped to the ones the importer reads ── */
type List = 'patients' | 'visits' | 'plans' | 'appointments';
const ID = ['patient_id', 'id', 'pat_id', 'patid', 'patnum', 'pat_num', 'patient_number', 'patient_no', 'patient_num', 'chart', 'chart_number', 'chart_no', 'chart_id', 'account', 'account_number'];
const NAME = ['patient_name', 'name', 'patient', 'full_name', 'patient_full_name'];
const ALIASES: Record<List, Record<string, string[]>> = {
  patients: { patient_id: ID, name: NAME, first_name: ['first_name', 'first', 'fname', 'given_name', 'patient_first_name'], last_name: ['last_name', 'last', 'lname', 'surname', 'family_name', 'patient_last_name'],
    date_of_birth: ['date_of_birth', 'dob', 'birth_date', 'birthdate', 'birthday', 'birth'], phone: ['phone', 'mobile', 'mobile_phone', 'cell', 'cell_phone', 'wireless_phone', 'wirelessphone', 'home_phone', 'hmphone', 'phone_number', 'primary_phone'],
    email: ['email', 'e_mail', 'email_address'], insurance: ['insurance', 'primary_insurance', 'carrier', 'insurance_carrier', 'primary_insurance_carrier', 'primary_carrier', 'prim_ins', 'insurance_plan', 'primary_insurance_plan'],
    benefit_max: ['benefit_max', 'annual_max', 'annual_maximum', 'max_benefit', 'maximum_benefit'], benefit_remaining: ['benefit_remaining', 'remaining_benefit', 'benefits_remaining', 'remaining', 'ins_remaining', 'insurance_remaining'],
    member_plan: ['member_plan', 'membership', 'membership_plan', 'in_house_plan'], do_not_contact: ['do_not_contact', 'no_contact', 'opt_out'], status: ['status', 'patient_status', 'patstatus'] },
  visits: { patient_id: ID, name: NAME, date: ['date', 'proc_date', 'procdate', 'procedure_date', 'service_date', 'date_of_service', 'completed_date', 'date_completed', 'transaction_date', 'entry_date'],
    code: ['code', 'proc_code', 'proccode', 'procedure_code', 'ada_code', 'cdt_code', 'cdt', 'procedure'], fee: ['fee', 'amount', 'charge', 'charges', 'production', 'procfee', 'gross_production'] },
  plans: { patient_id: ID, name: NAME, code: ['code', 'proc_code', 'proccode', 'procedure_code', 'ada_code', 'cdt_code', 'cdt', 'procedure'], fee: ['fee', 'amount', 'charge', 'estimate', 'procfee', 'total'],
    proposed_on: ['proposed_on', 'date', 'plan_date', 'tx_plan_date', 'treatment_plan_date', 'date_planned', 'entry_date', 'datetp', 'proc_date', 'diagnosed', 'date_diagnosed'], status: ['status', 'plan_status', 'tx_status', 'procstatus'] },
  appointments: { patient_id: ID, name: NAME, date: ['date', 'appt_date', 'appointment_date', 'scheduled_date', 'aptdatetime', 'start', 'start_time', 'appointment_time', 'date_time', 'appointment'],
    type: ['type', 'appt_type', 'appointment_type', 'reason', 'appt_reason', 'description', 'procedures', 'procdescript', 'visit_type'], hygiene: ['is_hygiene', 'ishygiene', 'hygiene'] },
};
const NEEDS: Record<List, string[][]> = { patients: [['patient_id', 'name'], ['first_name', 'name'], ['date_of_birth']], visits: [['patient_id', 'name'], ['date'], ['code']], plans: [['patient_id', 'name'], ['code'], ['proposed_on']], appointments: [['patient_id', 'name'], ['date']] };
const WORDS: Record<string, string> = { patient_id: 'a patient number', name: 'the patient’s name', first_name: 'a first name', date_of_birth: 'a date of birth', date: 'a date', code: 'a procedure code', proposed_on: 'a date' };
const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const day = (v: string) => { const s = v.trim(); return toISO(s) ?? toISO(s.split(/[ T]/)[0] ?? '') ?? ''; };
const personKey = (first: string, last: string) => `${last}|${first}`.toLowerCase().replace(/[^a-z|]/g, '');
/** "Lopez, Maria T" or "Maria Lopez" */
const splitName = (v: string) => { const s = v.trim(); if (s.includes(',')) { const [last, rest = ''] = s.split(','); return { first: rest.trim().split(/\s+/)[0] ?? '', last: last!.trim() }; } const parts = s.split(/\s+/); return { first: parts[0] ?? '', last: parts.slice(1).join(' ') }; };
const planStatus = (v: string) => (/sched|appoint|accept/i.test(v) ? 'scheduled' : /complet|^c$|done/i.test(v) ? 'completed' : /declin|reject|refus/i.test(v) ? 'declined' : 'proposed');
const adaCode = (v: string) => { const c = v.trim().toUpperCase().split(/[\s-]/)[0] ?? ''; return /^\d{4}$/.test(c) ? 'D' + c : c; };

export interface ReadColumns { found: Record<string, string>; missing: string[]; rows: number; titleLines: number }
/** find the header row (a report export often starts with a title and a date), and say which of its columns mean what */
function readTable(list: List, text: string): { rows: Record<string, string>[]; cols: ReadColumns } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/); const al = ALIASES[list]; const all = new Set(Object.values(al).flat()); let at = 0, best = 0, delim = ',';
  for (let i = 0; i < Math.min(15, lines.length); i++) for (const d of [',', '\t', ';']) { const hits = lines[i]!.split(d).map((h) => norm(h.replace(/^"|"$/g, ''))).filter((h) => all.has(h)).length; if (hits > best) { best = hits; at = i; delim = d; } }
  const raw = best ? parseCsv(lines.slice(at).join('\n'), delim) : []; const head = raw[0] ? Object.keys(raw[0]) : best ? lines[at]!.split(delim).map((h) => norm(h.replace(/^"|"$/g, ''))) : [];
  const found: Record<string, string> = {}; for (const [field, names] of Object.entries(al)) { const h = names.find((x) => head.includes(x)); if (h) found[field] = h; }
  const missing = NEEDS[list].filter((any) => !any.some((f) => found[f])).map((any) => any.map((f) => WORDS[f] ?? f).join(' or '));
  return { rows: raw.map((r) => Object.fromEntries(Object.entries(found).map(([field, h]) => [field, r[h] ?? '']))), cols: { found, missing, rows: raw.length, titleLines: at } };
}
export interface ExportResult extends ImportResult { columns: Partial<Record<List, ReadColumns>>; matchedByName: number; notes: string[] }
/** the four lists as the practice's software exports them, whatever it calls the columns */
export function fromExports(files: { patients: string; visits?: string; plans?: string; appointments?: string }): ExportResult {
  const columns: Partial<Record<List, ReadColumns>> = {}; const notes: string[] = []; let matchedByName = 0;
  const p = readTable('patients', files.patients); columns.patients = p.cols;
  const byName = new Map<string, string | null>(); const out: string[] = ['patient_id,first_name,last_name,date_of_birth,phone,email,insurance,benefit_max,benefit_remaining,member_plan,do_not_contact']; let inactive = 0;
  for (const r of p.rows) {
    if (r.status && /inactive|archiv|deceas|non.?patient|prospect/i.test(r.status)) { inactive++; continue; }
    const n = r.first_name ? { first: r.first_name, last: r.last_name ?? '' } : splitName(r.name ?? ''); const id = r.patient_id || (n.first ? personKey(n.first, n.last) : '');
    const k = personKey(n.first, n.last); byName.set(k, byName.has(k) ? null : id);
    out.push([id, n.first, n.last, day(r.date_of_birth ?? ''), r.phone ?? '', r.email ?? '', r.insurance ?? '', r.benefit_max ?? '', r.benefit_remaining ?? '', r.member_plan ?? '', r.do_not_contact ?? ''].map(cell).join(','));
  }
  if (inactive) notes.push(`${inactive.toLocaleString('en-US')} inactive or archived patients were left out.`);
  if (!p.cols.found.patient_id && p.rows.length) notes.push('The patient list has no patient number, so patients are matched by name. Two patients with the same name cannot be told apart.');
  /* the other lists name the patient by number, or failing that by name */
  const who = (r: Record<string, string>) => { if (r.patient_id) return r.patient_id; const n = splitName(r.name ?? ''); const id = byName.get(personKey(n.first, n.last)); if (id) matchedByName++; return id ?? ''; };
  const other = (list: Exclude<List, 'patients'>, head: string, row: (r: Record<string, string>, id: string) => string[]) => {
    const text = files[list]; if (!text?.trim()) return undefined; const t = readTable(list, text); columns[list] = t.cols; return [head, ...t.rows.map((r) => row(r, who(r)).map(cell).join(','))].join('\n');
  };
  const visits = other('visits', 'patient_id,date,code,fee', (r, id) => [id, day(r.date ?? ''), adaCode(r.code ?? ''), r.fee ?? '']);
  const plans = other('plans', 'patient_id,code,fee,proposed_on,status', (r, id) => [id, adaCode(r.code ?? ''), r.fee ?? '', day(r.proposed_on ?? ''), planStatus(r.status ?? '')]);
  const appointments = other('appointments', 'patient_id,date,type', (r, id) => [id, day(r.date ?? ''), /^(y|yes|true|1)$/i.test(r.hygiene ?? '') ? 'Hygiene' : r.type || 'visit']);
  for (const [list, c] of Object.entries(columns)) if (c.missing.length) notes.push(`The ${list} file has no column for ${c.missing.join(', or for ')}, so its rows could not be read.`);
  const r = importBook({ patients: out.join('\n'), ...(visits ? { visits } : {}), ...(plans ? { plans } : {}), ...(appointments ? { appointments } : {}) });
  return { ...r, columns, matchedByName, notes };
}

/* ── Open Dental's REST API ────────────────────────────────────────────────── */
export const OPENDENTAL_REMOTE = 'https://api.opendental.com/api/v1', OPENDENTAL_LOCAL = 'http://localhost:30222/api/v1';
export interface OpenDentalConfig { baseUrl: string; developerKey: string; customerKey: string; local: boolean; /** wait between requests: Open Dental limits the remote API to one a second, or one every five on the free tier */ paceMs: number; historyMonths: number }
export function openDentalFromEnv(env: NodeJS.ProcessEnv = process.env, fallbackUrl = OPENDENTAL_REMOTE): OpenDentalConfig | null {
  const developerKey = (env.OPENDENTAL_DEVELOPER_KEY || '').trim(), customerKey = (env.OPENDENTAL_CUSTOMER_KEY || '').trim(); if (!developerKey || !customerKey) return null;
  const baseUrl = (env.OPENDENTAL_API_URL || fallbackUrl).trim().replace(/\/+$/, ''); const local = !/api\.opendental\.com/i.test(baseUrl);
  const pace = Number(env.OPENDENTAL_PACE_MS); const months = Number(env.OPENDENTAL_HISTORY_MONTHS);
  return { baseUrl, developerKey, customerKey, local, paceMs: Number.isFinite(pace) && env.OPENDENTAL_PACE_MS ? Math.max(0, pace) : local ? 0 : 1100, historyMonths: Number.isFinite(months) && months >= 1 ? Math.min(120, Math.round(months)) : 24 };
}
type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const odDate = (v: unknown): ISODate | null => { const d = toISO(str(v)); return d && d > '1900-01-01' ? d : null; };
const odTrue = (v: unknown) => /^true$/i.test(str(v)) || v === true || v === 1;
export interface PullResult { book: PatientBook; counts: Record<string, number>; skipped: Record<string, number>; notes: string[]; requests: number }
export interface PullOptions { fetchFn?: typeof fetch; onProgress?: (line: string) => void; sleep?: (ms: number) => Promise<void>; maxPages?: number }
/** one full read: patients, two years of completed work, planned treatment and the schedule ahead */
export async function openDentalPull(cfg: OpenDentalConfig, today: ISODate, { fetchFn = fetch, onProgress = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxPages = 3000 }: PullOptions = {}): Promise<PullResult> {
  const limit = cfg.local ? 1000 : 100; let requests = 0; const notes: string[] = [];
  const get = async (path: string, query: Record<string, string>): Promise<Row[]> => {
    if (requests++ > 0 && cfg.paceMs > 0) await sleep(cfg.paceMs);
    const url = `${cfg.baseUrl}${path}?${new URLSearchParams(query)}`; let res: Response;
    try { res = await fetchFn(url, { headers: { Authorization: `ODFHIR ${cfg.developerKey}/${cfg.customerKey}`, Accept: 'application/json' } }); } catch (e) { throw new PmsError(`Open Dental could not be reached at ${cfg.baseUrl} (${e instanceof Error ? e.message : e}).`); }
    if (res.status === 401 || res.status === 403) throw new PmsError('Open Dental did not accept the keys. Check the developer key, the customer key, and that the API is switched on for this office.', 401);
    if (!res.ok) throw new PmsError(`Open Dental answered ${res.status} for ${path}: ${(await res.text().catch(() => '')).slice(0, 200)}`, res.status === 400 ? 400 : 502);
    const body = (await res.json().catch(() => null)) as unknown; if (!Array.isArray(body)) throw new PmsError(`Open Dental answered ${path} with something that is not a list.`); return body as Row[];
  };
  /* Open Dental pages with Offset and Limit: keep asking until a page comes back short */
  const all = async (path: string, query: Record<string, string>, what: string): Promise<Row[]> => {
    const out: Row[] = []; for (let page = 0; page < maxPages; page++) { const rows = await get(path, { ...query, Offset: String(page * limit), Limit: String(limit) }); out.push(...rows); onProgress(`${what}: ${out.length.toLocaleString('en-US')} read`); if (rows.length < limit) return out; }
    notes.push(`${what}: stopped after ${maxPages} pages; there may be more.`); return out;
  };
  const since = new Date(Date.parse(today + 'T00:00:00Z') - cfg.historyMonths * 30.44 * 864e5).toISOString().slice(0, 10); const ahead = new Date(Date.parse(today + 'T00:00:00Z') + 365 * 864e5).toISOString().slice(0, 10);
  const skipped = { patients: 0, visits: 0, plans: 0, appointments: 0 };

  const patients: Patient[] = []; let notActive = 0;
  for (const r of await all('/patients', {}, 'Patients')) {
    if (str(r.PatStatus) && str(r.PatStatus) !== 'Patient') { notActive++; continue; }
    const id = str(r.PatNum), dob = odDate(r.Birthdate); if (!id || !str(r.FName) || !dob) { skipped.patients++; continue; }
    patients.push({ id, firstName: str(r.FName), lastName: str(r.LName), dob, phone: str(r.WirelessPhone) || str(r.HmPhone) || str(r.WkPhone), email: str(r.Email), insurance: null, memberPlan: false });
  }
  if (notActive) notes.push(`${notActive.toLocaleString('en-US')} patients who are not active in Open Dental were left out.`);
  const known = new Map(patients.map((p) => [p.id, p]));

  /* who is insured: the list of patient plans, if this office's API lets it be read whole */
  try { const insured = new Set((await all('/patplans', {}, 'Insurance')).map((r) => str(r.PatNum))); for (const p of patients) if (insured.has(p.id)) p.insurance = 'Insured'; }
  catch (e) { if (e instanceof PmsError && e.status === 401) throw e; notes.push('Insurance could not be read from Open Dental, so no patient is marked as insured.'); }
  notes.push('Open Dental does not give benefits remaining through its API, so the "benefits about to expire" list stays empty unless you import that column.');

  /* completed work, by patient and day. DateTStamp keeps the read to what changed in the window; the date is checked again here. */
  const completed = await all('/procedurelogs', { ProcStatus: 'C', DateTStamp: `${since} 00:00:00` }, 'Completed procedures').catch(async (e) => { if (!(e instanceof PmsError) || e.status !== 400) throw e; return all('/procedurelogs', { ProcStatus: 'C' }, 'Completed procedures'); });
  const byVisit = new Map<string, Visit>();
  for (const r of completed) {
    const id = str(r.PatNum), date = odDate(r.ProcDate), code = str(r.procCode ?? r.ProcCode).toUpperCase(); if (!date || date < since) continue; if (!known.has(id) || !code) { skipped.visits++; continue; }
    const k = id + '|' + date; const v = byVisit.get(k) ?? { patientId: id, date, codes: [] }; v.codes.push({ code, fee: Number(str(r.ProcFee)) || 0 }); byVisit.set(k, v);
  }
  /* the schedule ahead */
  const appointments: Appointment[] = []; const booked = new Set<string>();
  for (const r of await all('/appointments', { dateStart: today, dateEnd: ahead }, 'Appointments')) {
    if (str(r.AptStatus) && str(r.AptStatus) !== 'Scheduled') continue; const id = str(r.PatNum), date = odDate(r.AptDateTime); if (!known.has(id) || !date || date < today) { skipped.appointments++; continue; }
    booked.add(str(r.AptNum)); appointments.push({ patientId: id, date, type: odTrue(r.IsHygiene) || /\b(pro|prophy|perio ?mt|recall|clean)/i.test(str(r.ProcDescript)) ? 'Hygiene' : 'Treatment' });
  }
  /* treatment planned and not yet done: scheduled if it sits on a booked appointment */
  const plans: PlanItem[] = [];
  for (const r of await all('/procedurelogs', { ProcStatus: 'TP' }, 'Planned treatment')) {
    const id = str(r.PatNum), code = str(r.procCode ?? r.ProcCode).toUpperCase(); if (!known.has(id) || !code) { skipped.plans++; continue; }
    plans.push({ id: 'od' + (str(r.ProcNum) || plans.length + 1), patientId: id, code, fee: Number(str(r.ProcFee)) || 0, proposedOn: odDate(r.DateTP) ?? odDate(r.ProcDate) ?? today, status: booked.has(str(r.AptNum)) && str(r.AptNum) !== '0' ? 'scheduled' : 'proposed' });
  }
  const visits = [...byVisit.values()];
  return { book: { patients, visits, plans, appointments }, counts: { patients: patients.length, visits: visits.length, plans: plans.length, appointments: appointments.length }, skipped, notes, requests };
}

/* ── one read at a time, in the background: the first can take many minutes at Open Dental's pace ── */
export interface SyncStatus { configured: boolean; where: string; local: boolean; running: boolean; progress: string; startedAt: string | null; finishedAt: string | null; error: string | null; everyHours: number }
export function createOpenDentalSync(cfg: OpenDentalConfig | null, apply: (r: PullResult) => void | Promise<void>, { fetchFn, everyHours = 0, today = () => new Date().toISOString().slice(0, 10), log = { error: (..._a: unknown[]) => {} } }: { fetchFn?: typeof fetch; everyHours?: number; today?: () => ISODate; log?: { error: (...a: unknown[]) => void } } = {}) {
  let running: Promise<void> | null = null; const s = { progress: '', startedAt: null as string | null, finishedAt: null as string | null, error: null as string | null };
  const start = () => {
    if (!cfg || running) return false; s.startedAt = new Date().toISOString(); s.error = null; s.progress = 'Starting';
    running = openDentalPull(cfg, today(), { ...(fetchFn ? { fetchFn } : {}), onProgress: (line) => { s.progress = line; } }).then(async (r) => { if (!r.book.patients.length) throw new PmsError('Open Dental returned no active patients, so nothing was changed.'); await apply(r); s.progress = `Read ${Object.entries(r.counts).map(([k, n]) => `${n.toLocaleString('en-US')} ${k}`).join(', ')}`; })
      .catch((e) => { s.error = e instanceof Error ? e.message : String(e); log.error('open dental sync:', s.error); }).finally(() => { s.finishedAt = new Date().toISOString(); running = null; });
    return true;
  };
  const timer = cfg && everyHours > 0 ? setInterval(start, everyHours * 3600_000) : null; timer?.unref();
  return { start, done: () => running ?? Promise.resolve(), stop: () => { if (timer) clearInterval(timer); },
    status: (): SyncStatus => ({ configured: !!cfg, where: cfg ? cfg.baseUrl : '', local: !!cfg?.local, running: !!running, ...s, everyHours: cfg ? everyHours : 0 }) };
}
export type OpenDentalSync = ReturnType<typeof createOpenDentalSync>;
