// The practice's analytics warehouse on Google BigQuery. The shape is the P360 platform's
// (functions/price-validation/bigquery.js): every call goes through a small adapter over
// Google's client, so the module is tested without one installed; a table is loaded whole or not
// at all; and a question the app answers itself is asked of BigQuery too and the two answers are
// set side by side, "checked a second way".
//
//   createWarehouseFromEnv({ env, orgId, log })   null unless PROFITDENTAL_BQ_DATASET is set. Auth is
//       Application Default Credentials, as for Spanner. BIGQUERY_EMULATOR_HOST points it at an emulator.
//   createWarehouse({ bq, dataset, project, location, orgId })
//     .sync(snapshot)       loads the tables below, each replaced whole; a table whose content has not
//                           changed since it was last loaded is left alone
//     .trends(today, n)     production, visits, patients and new patients by month, from one query
//     .status()             for the Settings screen
//
// WHAT GOES THERE, AND WHAT DOES NOT. The warehouse is for counting, so it is given nothing that
// names a person: no names, no phone numbers, no email addresses, no dates of birth (a birth year
// only), and patient ids are replaced by a one-way key. The patient list itself stays in the
// system of record.
//
//   pd_<org>_visits        a row a procedure: patient_key, visit_date, code, procedure, service, hygiene, fee
//   pd_<org>_patients      a row a patient: patient_key, birth_year, insured, insurer, benefits, member_plan, first and last visit
//   pd_<org>_plans         a row a proposed treatment: patient_key, code, procedure, service, fee, proposed_on, status
//   pd_<org>_appointments  a row a future appointment
//   pd_<org>_content       a row a marketing piece: kind, stage, pillar, dates, where it was published
//   pd_<org>_outreach      a row a patient contacted for an opportunity
import { createHash } from 'node:crypto';
import { Readable, pipeline } from 'node:stream';
import type { PatientBook, Piece, ISODate } from '../types.js';
import { CODES, codeName } from './services.js';
import { monthStart, type TrendMonth } from './revenue.js';

export interface Field { name: string; type: 'STRING' | 'DATE' | 'TIMESTAMP' | 'BOOL' | 'INT64' | 'NUMERIC'; mode?: 'REQUIRED' | 'NULLABLE' }
export interface BqAdapter {
  ensureDataset(dataset: string, o: { location: string }): Promise<void>;
  /** rows and description of a table, or null when there is no such table */
  tableInfo(dataset: string, table: string): Promise<{ rows: number; description: string } | null>;
  /** replaces the table with these rows; resolves with the number loaded */
  load(dataset: string, table: string, o: { fields: Field[]; description: string; location: string }, rows: object[]): Promise<number>;
  query(sql: string, params: Record<string, unknown>, o: { location: string }): Promise<Record<string, unknown>[]>;
}
export interface Snapshot { today: ISODate; book: PatientBook; sample: boolean; pieces: Piece[]; contacted: Record<string, string> }
export interface WarehouseStatus { configured: boolean; connected: boolean; where: string; syncing: boolean; lastSyncAt: string | null; lastError: string | null; tables: { name: string; rows: number }[] }
export interface Warehouse { where: string; sync(s: Snapshot): Promise<WarehouseStatus>; trends(today: ISODate, months?: number): Promise<TrendMonth[]>; status(): WarehouseStatus; synced(): boolean }
interface Log { log(...a: unknown[]): void; error(...a: unknown[]): void }

const S = (name: string): Field => ({ name, type: 'STRING' }), D = (name: string): Field => ({ name, type: 'DATE' }), B = (name: string): Field => ({ name, type: 'BOOL' }), N = (name: string): Field => ({ name, type: 'NUMERIC' }), I = (name: string): Field => ({ name, type: 'INT64' }), T = (name: string): Field => ({ name, type: 'TIMESTAMP' });
export const SCHEMAS: Record<string, { what: string; fields: Field[] }> = {
  visits: { what: 'one row per procedure performed', fields: [S('org_id'), S('patient_key'), D('visit_date'), S('code'), S('procedure'), S('service'), B('hygiene'), N('fee'), B('is_sample')] },
  patients: { what: 'one row per patient, with nothing that names them', fields: [S('org_id'), S('patient_key'), I('birth_year'), B('insured'), S('insurer'), N('benefit_max'), N('benefit_remaining'), B('member_plan'), B('do_not_contact'), D('first_visit'), D('last_visit'), B('is_sample')] },
  plans: { what: 'one row per proposed treatment', fields: [S('org_id'), S('patient_key'), S('code'), S('procedure'), S('service'), N('fee'), D('proposed_on'), S('status'), B('is_sample')] },
  appointments: { what: 'one row per booked appointment', fields: [S('org_id'), S('patient_key'), D('appt_date'), S('type'), B('is_sample')] },
  content: { what: 'one row per marketing piece', fields: [S('org_id'), S('piece_id'), S('kind'), S('stage'), S('pillar'), S('title'), S('written_by'), T('created_at'), D('scheduled_for'), T('posted_at'), I('published_places'), S('channels')] },
  outreach: { what: 'one row per patient contacted for an opportunity', fields: [S('org_id'), S('opportunity'), S('patient_key'), D('contacted_on')] },
};
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const cents = (v: unknown) => (v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
/** the patient's key in the warehouse: one-way, and different for every practice */
export const patientKey = (orgId: string, patientId: string) => createHash('sha256').update(`${orgId}|${patientId}`).digest('hex').slice(0, 20);

/** the practice as the rows of the warehouse's tables: nothing here names a person */
export function warehouseRows(orgId: string, s: Snapshot): Record<string, object[]> {
  const key = (id: string) => patientKey(orgId, id); const sample = s.sample;
  const first = new Map<string, string>(), last = new Map<string, string>();
  for (const v of s.book.visits) { if (!isDate(v.date) || v.date > s.today) continue; const f = first.get(v.patientId); if (!f || v.date < f) first.set(v.patientId, v.date); const l = last.get(v.patientId); if (!l || v.date > l) last.set(v.patientId, v.date); }
  return {
    visits: s.book.visits.filter((v) => isDate(v.date)).flatMap((v) => v.codes.map((c) => ({ org_id: orgId, patient_key: key(v.patientId), visit_date: v.date, code: c.code, procedure: codeName(c.code), service: CODES[c.code]?.service ?? null, hygiene: !!CODES[c.code]?.hygiene, fee: cents(c.fee), is_sample: sample }))),
    patients: s.book.patients.map((p) => ({ org_id: orgId, patient_key: key(p.id), birth_year: isDate(p.dob) ? Number(p.dob.slice(0, 4)) : null, insured: !!p.insurance, insurer: p.insurance ?? null, benefit_max: cents(p.benefitMax), benefit_remaining: cents(p.benefitRemaining), member_plan: !!p.memberPlan, do_not_contact: !!p.doNotContact, first_visit: first.get(p.id) ?? null, last_visit: last.get(p.id) ?? null, is_sample: sample })),
    plans: s.book.plans.map((p) => ({ org_id: orgId, patient_key: key(p.patientId), code: p.code, procedure: codeName(p.code), service: CODES[p.code]?.service ?? null, fee: cents(p.fee), proposed_on: isDate(p.proposedOn) ? p.proposedOn : null, status: p.status, is_sample: sample })),
    appointments: s.book.appointments.filter((a) => isDate(a.date)).map((a) => ({ org_id: orgId, patient_key: key(a.patientId), appt_date: a.date, type: a.type, is_sample: sample })),
    content: s.pieces.map((p) => ({ org_id: orgId, piece_id: p.id, kind: p.kind, stage: p.stage, pillar: p.pillar, title: p.title, written_by: p.by, created_at: p.createdAt, scheduled_for: isDate(p.scheduledFor) ? p.scheduledFor : null, posted_at: p.postedAt ?? null, published_places: p.published.length, channels: p.published.map((x) => x.channel).join(',') })),
    outreach: Object.entries(s.contacted).map(([k, on]) => { const at = k.indexOf(':'); return { org_id: orgId, opportunity: k.slice(0, at), patient_key: key(k.slice(at + 1)), contacted_on: isDate(on) ? on : null }; }),
  };
}

const tableSql = (project: string | null, dataset: string, table: string) => `\`${project ? `${project}.` : ''}${dataset}.${table}\``;
/** The one query behind the month-by-month view: production, visits (a patient on a day), patients seen and new patients
    (first visit ever in the month), for each month from @from_day to @today. */
export function trendSql({ project = null, dataset, table }: { project?: string | null; dataset: string; table: string }) {
  return [
    'WITH v AS (',
    `  SELECT patient_key, visit_date, fee FROM ${tableSql(project, dataset, table)} WHERE visit_date <= PARSE_DATE('%Y-%m-%d', @today)`,
    '),',
    'firsts AS (SELECT patient_key, MIN(visit_date) AS first_visit FROM v GROUP BY patient_key),',
    'm AS (',
    "  SELECT FORMAT_DATE('%Y-%m', visit_date) AS month, SUM(fee) AS production, COUNT(DISTINCT CONCAT(patient_key, '|', CAST(visit_date AS STRING))) AS visits, COUNT(DISTINCT patient_key) AS patients",
    "  FROM v WHERE visit_date >= PARSE_DATE('%Y-%m-%d', @from_day) GROUP BY month",
    '),',
    "n AS (SELECT FORMAT_DATE('%Y-%m', first_visit) AS month, COUNT(*) AS new_patients FROM firsts WHERE first_visit >= PARSE_DATE('%Y-%m-%d', @from_day) GROUP BY month)",
    'SELECT m.month AS month, CAST(m.production AS FLOAT64) AS production, m.visits AS visits, m.patients AS patients, IFNULL(n.new_patients, 0) AS new_patients',
    'FROM m LEFT JOIN n ON n.month = m.month',
    'ORDER BY month',
  ].join('\n');
}

export function createWarehouse({ bq, dataset, project = null, location = 'US', orgId, where = 'BigQuery', log = console }: { bq: BqAdapter; dataset: string; project?: string | null; location?: string; orgId: string; where?: string; log?: Log }): Warehouse {
  const prefix = `pd_${orgId.replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'org'}_`; const tableOf = (name: string) => prefix + name;
  const loaded = new Map<string, { print: string; rows: number }>(); let ready: Promise<void> | null = null; let running: Promise<WarehouseStatus> | null = null;
  let lastSyncAt: string | null = null, lastError: string | null = null, connected = false;
  const status = (): WarehouseStatus => ({ configured: true, connected, where, syncing: !!running, lastSyncAt, lastError, tables: Object.keys(SCHEMAS).filter((n) => loaded.has(n)).map((n) => ({ name: tableOf(n), rows: loaded.get(n)!.rows })) });
  async function run(s: Snapshot): Promise<WarehouseStatus> {
    try {
      if (!ready) ready = bq.ensureDataset(dataset, { location }); try { await ready; } catch (e) { ready = null; throw e; }
      const all = warehouseRows(orgId, s);
      for (const [name, def] of Object.entries(SCHEMAS)) {
        const rows = all[name] ?? []; const print = createHash('sha256').update(JSON.stringify(def.fields)).update(JSON.stringify(rows)).digest('hex').slice(0, 24);
        if (loaded.get(name)?.print === print) continue;
        /* a table loaded by an earlier run of the server says so in its description: it is not loaded again */
        const there = await bq.tableInfo(dataset, tableOf(name));
        if (there && there.description.includes(`fingerprint ${print}`)) { loaded.set(name, { print, rows: there.rows }); continue; }
        const n = await bq.load(dataset, tableOf(name), { fields: def.fields, location, description: `ProfitDental · ${def.what}${s.sample && ['visits', 'patients', 'plans', 'appointments'].includes(name) ? ' · SAMPLE DATA, not a real practice' : ''} · fingerprint ${print}` }, rows);
        loaded.set(name, { print, rows: n });
      }
      connected = true; lastError = null; lastSyncAt = new Date().toISOString();
    } catch (e) { connected = false; lastError = String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 300); log.error(`[bigquery] sync failed: ${lastError}`); }
    return status();
  }
  return {
    where, status, synced: () => connected && loaded.has('visits'),
    /** one sync at a time: a second call while one runs waits for it, then runs with what it was given */
    sync(s) { const next = (running ?? Promise.resolve()).then(() => run(s)); const mine: Promise<WarehouseStatus> = next.finally(() => { if (running === mine) running = null; }); running = mine; return mine; },
    async trends(today, months = 12) {
      const rows = await bq.query(trendSql({ project, dataset, table: tableOf('visits') }), { today, from_day: monthStart(today, months - 1) }, { location });
      const by = new Map(rows.map((r) => [String(r.month), r]));
      return Array.from({ length: months }, (_, i) => { const month = monthStart(today, months - 1 - i).slice(0, 7); const r = by.get(month); return { month, production: Math.round(Number(r?.production ?? 0) * 100) / 100, visits: Number(r?.visits ?? 0), patients: Number(r?.patients ?? 0), newPatients: Number(r?.new_patients ?? 0) }; });
    },
  };
}

/* ── the adapter over Google's client (`new BigQuery()` of @google-cloud/bigquery) ───────────── */
interface BqTable { getMetadata(): Promise<unknown[]>; setMetadata(m: { description: string }): Promise<unknown>; createWriteStream(o: object): NodeJS.WritableStream }
export interface BqClient { dataset(id: string, o?: { location?: string }): { exists(): Promise<unknown[]>; table(id: string): BqTable }; createDataset(id: string, o: { location?: string }): Promise<unknown>; query(o: { query: string; location?: string; params?: Record<string, unknown> }): Promise<unknown[]> }
export function adapterOf(client: BqClient): BqAdapter {
  const missing = (e: unknown) => !!e && ((e as { code?: number }).code === 404 || /not found/i.test(String((e as Error).message || '')));
  return {
    async ensureDataset(dataset, { location }) { const [there] = await client.dataset(dataset).exists(); if (!there) { try { await client.createDataset(dataset, { location }); } catch (e) { if (!((e as { code?: number }).code === 409 || /already exists/i.test(String((e as Error).message || '')))) throw e; } } },
    async tableInfo(dataset, table) { try { const [meta] = (await client.dataset(dataset).table(table).getMetadata()) as [{ numRows?: string | number; description?: string }]; return { rows: Number(meta.numRows) || 0, description: String(meta.description || '') }; } catch (e) { if (missing(e)) return null; throw e; } },
    /* A load is all or nothing: the table is replaced only when the load ended well, and a row BigQuery cannot read fails
       the load (maxBadRecords 0), so a table is never there with rows left out without a word. The table's description
       (which carries the fingerprint of what it holds) is written after the load: a load sets it only on a new table. */
    async load(dataset, table, { fields, description, location }, rows) {
      const t = client.dataset(dataset, { location }).table(table);   // the load job runs where the dataset is
      const n = await new Promise<number>((resolve, reject) => {
        const ws = t.createWriteStream({ sourceFormat: 'NEWLINE_DELIMITED_JSON', schema: { fields }, writeDisposition: 'WRITE_TRUNCATE', createDisposition: 'CREATE_IF_NEEDED', maxBadRecords: 0 });
        let over = false; const end = (e: unknown, loaded = 0) => { if (over) return; over = true; if (e) reject(e instanceof Error ? e : new Error(String(e))); else resolve(loaded); };
        ws.on('complete', (job: { metadata?: { status?: { errorResult?: { message?: string } }; statistics?: { load?: { outputRows?: string } } } }) => { const m = job?.metadata ?? {}; const err = m.status?.errorResult; if (err) end(new Error(err.message || 'the load failed')); else end(null, Number(m.statistics?.load?.outputRows ?? rows.length) || 0); });
        const lines = function* () { for (let i = 0; i < rows.length; i += 500) yield Buffer.from(rows.slice(i, i + 500).map((r) => JSON.stringify(r)).join('\n') + '\n'); };
        pipeline(Readable.from(rows.length ? lines() : [Buffer.from('\n')]), ws, (e) => { if (e) end(e); });
      });
      await t.setMetadata({ description });
      return n;
    },
    async query(sql, params, { location }) { const [rows] = (await client.query({ query: sql, location, params })) as [Record<string, unknown>[]]; return rows; },
  };
}

/** the warehouse from the environment, or null when BigQuery is not configured */
export async function createWarehouseFromEnv({ env = process.env, orgId, log = console }: { env?: NodeJS.ProcessEnv; orgId: string; log?: Log }): Promise<Warehouse | null> {
  const dataset = env.PROFITDENTAL_BQ_DATASET; if (!dataset) return null;
  const { BigQuery } = await import('@google-cloud/bigquery');
  const projectId = env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT; const location = env.PROFITDENTAL_BQ_LOCATION || 'US';
  const client: BqClient = new BigQuery(projectId ? { projectId } : {});   // BIGQUERY_EMULATOR_HOST is honoured by the client itself
  return createWarehouse({ bq: adapterOf(client), dataset, project: projectId ?? null, location, orgId, log, where: `${projectId ? projectId + ' / ' : ''}${dataset} (${location})${env.BIGQUERY_EMULATOR_HOST ? ' (emulator)' : ''}` });
}
