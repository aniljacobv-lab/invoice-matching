// The practice's system of record on Google Cloud Spanner. The connection contract and the write
// path are the P360 platform's (functions/invoice-matching/spanner-store.js):
//
//   createSpannerStoreFromEnv({ env, orgId, log })   null unless SPANNER_INSTANCE and
//       PROFITDENTAL_SPANNER_DATABASE (else SPANNER_DATABASE) are set. Auth is Application Default
//       Credentials: the service account of the machine it runs on, or `gcloud auth
//       application-default login` on a laptop. SPANNER_EMULATOR_HOST points it at the emulator.
//   createSpannerStore({ db, orgId, log })
//     .available()         true once the tables of spanner-schema.sql are applied; re-checked every few
//                          minutes, so applying the schema needs no restart
//     .load()              the practice back, record for record, or null when this org has none yet
//     .sync(state)         writes what changed since the last load or sync, and nothing else: each record
//                          is compared with what was last written, so saving one post is one small commit
//     .changedElsewhere()  true when another instance has written since this one last read or wrote
//     .putMedia/.getMedia  the pictures posts are published with
//
// Taken from the platform as it stands: every write is a transaction begun by a query (see
// `mutate`), JSON columns are written through spanner-json.ts, FLOAT64 and INT64 values are wrapped
// so a whole-number rating is not sent as an integer, and a refused batch names its table and row.
import { randomUUID } from 'node:crypto';
import type { PracticeState } from '../store.js';
import type { Patient, Visit, PlanItem, Appointment, Piece, Competitor, DemandSignal, LocalEvent, Practice } from '../types.js';
import type { PayResearch } from './ai.js';
import type { Decision } from './agents.js';
import { json } from './spanner-json.js';

type Row = Record<string, unknown>;
export interface SpannerTx { run(q: { sql: string }): Promise<unknown>; runUpdate(q: { sql: string; params?: Record<string, unknown> }): Promise<unknown>; upsert(table: string, rows: Row[]): void; deleteRows(table: string, keys: unknown[][]): void; commit(): Promise<unknown> }
export interface SpannerDb { run(q: { sql: string; params?: Record<string, unknown>; json?: boolean }): Promise<unknown[]>; runTransactionAsync<T>(fn: (tx: SpannerTx) => Promise<T>): Promise<T>; close?: () => Promise<unknown> }
interface Wrappers { float(v: number): unknown; int(v: number): unknown }
interface Log { log(...a: unknown[]): void; error(...a: unknown[]): void }

/* the tables interleaved in a practice: their key columns after OrgId, and which columns are FLOAT64 or INT64 */
const TABLES: Record<string, { key: string[]; float?: string[]; int?: string[] }> = {
  PdPieces: { key: ['PieceId'] }, PdCompetitors: { key: ['CompetitorId'], float: ['Rating'], int: ['ReviewCount'] }, PdDemand: { key: ['Service'], float: ['Interest', 'TrendPct'] },
  PdEvents: { key: ['EventId'] }, PdPayResearch: { key: ['Role'] }, PdOutreach: { key: ['OutreachKey'] }, PdDecisions: { key: ['DecisionId'] },
  PdPatients: { key: ['PatientId'] }, PdVisits: { key: ['PatientId', 'VisitDate', 'VisitNo'], float: ['Fee'], int: ['VisitNo'] }, PdPlans: { key: ['PlanId'], float: ['Fee'] }, PdAppointments: { key: ['PatientId', 'ApptDate', 'ApptNo'], int: ['ApptNo'] },
};
const BOOK_TABLES = ['PdPatients', 'PdVisits', 'PdPlans', 'PdAppointments'];
const ALL_TABLES = ['PdPractices', 'PdMedia', ...Object.keys(TABLES)];
const BATCH = 1000, PARALLEL = 4, ONE_COMMIT = 1500;

const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const num = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const date = (v: unknown) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v ?? '')); return m ? m[1]! : null; };
const parse = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;
const chunks = <T>(arr: T[], n: number) => { const out: T[][] = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
async function mapLimit<T>(items: T[], n: number, fn: (item: T) => Promise<void>) { let next = 0; const worker = async () => { for (;;) { const i = next++; if (i >= items.length) return; await fn(items[i]!); } }; await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker)); }
/** one row per key: Spanner refuses a commit that writes the same key twice (the last one is kept) */
export function uniqueByKey<T>(recs: T[], keyFn: (r: T) => string): T[] { const at = new Map<string, number>(); const out: T[] = []; for (const r of recs) { const k = keyFn(r); const i = at.get(k); if (i === undefined) { at.set(k, out.length); out.push(r); } else out[i] = r; } return out; }

/** every record of a practice as the rows of its tables (plain values: wrapped for the wire in `wire`) */
export function rowsOf(s: PracticeState, withBook: boolean): Record<string, Row[]> {
  const numbered = <T extends { patientId: string; date: string }>(recs: T[]) => { const n = new Map<string, number>(); return recs.map((r) => { const k = `${r.patientId}|${date(r.date)}`; const no = (n.get(k) ?? 0) + 1; n.set(k, no); return { r, no }; }); };
  const out: Record<string, Row[]> = {
    PdPieces: s.pieces.map((p) => ({ PieceId: p.id, Kind: p.kind, Stage: p.stage, Title: str(p.title), Pillar: str(p.pillar), ScheduledFor: date(p.scheduledFor), PostedAt: p.postedAt ?? null, Piece: json(p) })),
    PdCompetitors: s.competitors.map((c) => ({ CompetitorId: c.id, Name: str(c.name), Rating: num(c.rating), ReviewCount: num(c.reviewCount), Source: str(c.source), Competitor: json(c) })),
    PdDemand: s.demand.map((d) => ({ Service: d.service, Interest: num(d.interest), TrendPct: num(d.trendPct), Source: str(d.source), Signal: json(d) })),
    PdEvents: s.events.map((e) => ({ EventId: e.id, Name: str(e.name), StartDate: date(e.start), EndDate: date(e.end), Status: str(e.status), Event: json(e) })),
    PdPayResearch: Object.entries(s.pay).map(([role, r]) => ({ Role: role, Research: json(r) })),
    PdOutreach: Object.entries(s.contacted).map(([k, on]) => ({ OutreachKey: k, ContactedOn: date(on) })),
    PdDecisions: (s.decisions ?? []).map((d) => ({ DecisionId: d.id, Seat: d.seat, Action: str(d.action), What: d.what, DecidedOn: date(d.day), Decision: json(d) })),
  };
  if (withBook) {
    const b = s.book ?? { patients: [], visits: [], plans: [], appointments: [] };
    out.PdPatients = b.patients.map((p) => ({ PatientId: p.id, LastName: str(p.lastName), FirstName: str(p.firstName), Insured: !!p.insurance, MemberPlan: !!p.memberPlan, Patient: json(p) }));
    out.PdVisits = numbered(b.visits.filter((v) => date(v.date))).map(({ r, no }) => ({ PatientId: r.patientId, VisitDate: date(r.date), VisitNo: no, Fee: r.codes.reduce((t, c) => t + (Number(c.fee) || 0), 0), Visit: json(r) }));
    out.PdPlans = b.plans.map((p) => ({ PlanId: p.id, PatientId: p.patientId, Code: str(p.code), Fee: num(p.fee), ProposedOn: date(p.proposedOn), Status: str(p.status), Plan: json(p) }));
    out.PdAppointments = numbered(b.appointments.filter((a) => date(a.date))).map(({ r, no }) => ({ PatientId: r.patientId, ApptDate: date(r.date), ApptNo: no, Type: str(r.type), Appointment: json(r) }));
  }
  for (const t of Object.keys(out)) out[t] = uniqueByKey(out[t]!, (r) => keyText(t, r));
  return out;
}
const keyText = (table: string, row: Row) => JSON.stringify(TABLES[table]!.key.map((k) => row[k]));

export interface SpannerStore {
  kind: 'spanner'; where: string;
  available(): Promise<boolean>; reason(): string | null;
  load(): Promise<PracticeState | null>;
  sync(state: PracticeState): Promise<{ written: number; deleted: number }>;
  changedElsewhere(): Promise<boolean>;
  putMedia(name: string, contentType: string, data: Buffer): Promise<void>;
  getMedia(name: string): Promise<{ contentType: string; data: Buffer } | null>;
  clearMedia(): Promise<void>;
  close(): Promise<void>;
}

export function createSpannerStore({ db, orgId, log = console, wrap = null, where = 'Spanner', now = () => Date.now(), recheckMs = 5 * 60 * 1000 }: { db: SpannerDb; orgId: string; log?: Log; wrap?: Wrappers | null; where?: string; now?: () => number; recheckMs?: number }): SpannerStore {
  if (!db) throw new Error('the Spanner store needs a database handle');
  if (!orgId) throw new Error('the Spanner store needs an orgId (the tenant)');
  const float = (v: unknown) => (v == null ? null : wrap ? wrap.float(Number(v)) : v);
  const int = (v: unknown) => (v == null ? null : wrap ? wrap.int(Number(v)) : v);
  const q = async <T = Row>(sql: string, params: Record<string, unknown> | null = { o: orgId }) => { const [rows] = (await db.run({ sql, ...(params ? { params } : {}), json: true })) as [T[]]; return rows; };

  /* the tables may not be applied yet: until they are, the store says it is not available and the app keeps the practice
     in its local file; re-checked every few minutes, so applying the schema needs no restart */
  let avail: boolean | null = null, checkedAt = 0, why: string | null = null;
  async function available() {
    if (avail !== null && now() - checkedAt < recheckMs) return avail;
    const rows = await q<{ TABLE_NAME: string }>(`SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA='' AND TABLE_NAME IN (${ALL_TABLES.map((t) => `'${t}'`).join(',')})`, null);
    const missing = ALL_TABLES.length - rows.length; const was = avail;
    avail = missing === 0; why = avail ? null : `${missing} of the ${ALL_TABLES.length} ProfitDental tables are not applied on this database. Run "npm run spanner:apply".`;
    if (!avail && was !== false) log.error(`[spanner] ${why} Until then the practice is kept in the local file.`);
    if (avail && was === false) log.log('[spanner] the ProfitDental tables are present');
    checkedAt = now(); return avail;
  }

  /* every write is a transaction begun by a query, never by a "mutation key": the Spanner Node client (8.10 and later)
     begins a mutation-only transaction on a multiplexed session by sending one of its mutations to Spanner as the key,
     and Spanner refuses that sporadically for rows whose keys are valid ("Failed to initialize transaction due to
     invalid mutation key"). A SELECT 1 first begins the transaction inline, so no mutation key is ever sent. */
  const transact = (fn: (tx: SpannerTx) => void | Promise<void>) => db.runTransactionAsync(async (tx) => { await tx.run({ sql: 'SELECT 1' }); await fn(tx); await tx.commit(); });
  const wire = (table: string, row: Row): Row => { const t = TABLES[table]; const out: Row = { OrgId: orgId, ...row }; for (const c of t?.float ?? []) out[c] = float(row[c]); for (const c of t?.int ?? []) out[c] = int(row[c]); return out; };
  const wireKey = (table: string, key: unknown[]) => [orgId, ...key.map((v, i) => (TABLES[table]!.int?.includes(TABLES[table]!.key[i]!) ? int(v) : v))];
  const named = (table: string, row: Row) => `${table} ${TABLES[table]!.key.map((k) => `${k}=${JSON.stringify(row[k])}`).join(' ')}`;
  /* a refused batch is retried in halves until the one row Spanner refuses is isolated (an upsert is idempotent, so the
     halves that pass are simply written), and the error names that row */
  async function upsertBatch(table: string, rows: Row[]) {
    try { await transact((tx) => tx.upsert(table, rows.map((r) => wire(table, r)))); }
    catch (e) {
      let cur = rows, culprit: Row | null = rows.length === 1 ? rows[0]! : null;
      while (cur.length > 1) { const mid = cur.length >> 1; let failed: Row[] | null = null; for (const h of [cur.slice(0, mid), cur.slice(mid)]) { try { await transact((tx) => tx.upsert(table, h.map((r) => wire(table, r)))); } catch { failed = h; break; } } if (!failed) break; cur = failed; if (cur.length === 1) culprit = cur[0]!; }
      const err = e as Error; err.message = `${table} (${rows.length} rows; first ${named(table, rows[0]!)}${culprit ? `; refused row ${named(table, culprit)}` : '; every row passes on its own: the batch as a whole was refused'}): ${err.message}`; throw err;
    }
  }

  /* what this instance last read or wrote, a fingerprint per record: a sync writes only the records that differ */
  const written = new Map<string, Map<string, string>>(); let lastBook: PracticeState['book'] | undefined; let myRev: string | null = null; let hasRow = false;
  const prints = (rows: Row[], table: string) => new Map(rows.map((r) => [keyText(table, r), JSON.stringify(r)]));

  async function load(): Promise<PracticeState | null> {
    const head = (await q<{ Practice: unknown; Settings: unknown; HasBook: boolean; Rev: string }>('SELECT Practice, Settings, HasBook, Rev FROM PdPractices WHERE OrgId=@o'))[0];
    if (!head) { written.clear(); lastBook = undefined; myRev = null; hasRow = false; return null; }
    const col = async <T>(table: string, column: string, order: string) => (await q<Row>(`SELECT ${column} FROM ${table} WHERE OrgId=@o ORDER BY ${order}`)).map((r) => parse<T>(r[column]));
    const [pieces, competitors, demand, events, pay, outreach, decisions] = await Promise.all([
      col<Piece>('PdPieces', 'Piece', 'PieceId'), col<Competitor>('PdCompetitors', 'Competitor', 'CompetitorId'), col<DemandSignal>('PdDemand', 'Signal', 'Service'), col<LocalEvent>('PdEvents', 'Event', 'StartDate, EventId'),
      col<PayResearch>('PdPayResearch', 'Research', 'Role'), q<{ OutreachKey: string; ContactedOn: unknown }>('SELECT OutreachKey, ContactedOn FROM PdOutreach WHERE OrgId=@o'), col<Decision>('PdDecisions', 'Decision', 'DecisionId') ]);
    let book: PracticeState['book'] = null;
    if (head.HasBook) {
      const [patients, visits, plans, appointments] = await Promise.all([col<Patient>('PdPatients', 'Patient', 'PatientId'), col<Visit>('PdVisits', 'Visit', 'PatientId, VisitDate, VisitNo'), col<PlanItem>('PdPlans', 'Plan', 'PlanId'), col<Appointment>('PdAppointments', 'Appointment', 'PatientId, ApptDate, ApptNo')]);
      book = { patients, visits, plans, appointments };
    }
    const settings = parse<{ demandSources?: { title: string; url: string }[] } | null>(head.Settings) ?? {};
    const dateText = (v: unknown) => date(v instanceof Date ? v.toISOString() : v && typeof v === 'object' && 'value' in v ? (v as { value: unknown }).value : v) ?? '';
    const state: PracticeState = { practice: parse<Practice>(head.Practice), book, competitors: competitors.sort((a, b) => a.distanceMiles - b.distanceMiles), demand, demandSources: settings.demandSources ?? [], events,
      pieces: pieces.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)), contacted: Object.fromEntries(outreach.map((o) => [o.OutreachKey, dateText(o.ContactedOn)])), pay: Object.fromEntries(pay.map((p) => [p.role, p])), decisions: decisions.sort((a, b) => a.at.localeCompare(b.at)) };
    const rows = rowsOf(state, true); written.clear(); for (const [t, r] of Object.entries(rows)) written.set(t, prints(r, t));
    lastBook = state.book; myRev = head.Rev; hasRow = true; return state;
  }

  async function sync(state: PracticeState) {
    const withBook = !hasRow || state.book !== lastBook;   // the patient book changes only when one is imported or the practice is reset
    const rows = rowsOf(state, withBook); const next = new Map<string, Map<string, string>>(); const ups: [string, Row[]][] = []; const dels: [string, unknown[][]][] = []; let nUp = 0, nDel = 0;
    for (const [t, list] of Object.entries(rows)) {
      const prev = written.get(t) ?? new Map<string, string>(); const cur = prints(list, t); next.set(t, cur);
      const changed = list.filter((r) => prev.get(keyText(t, r)) !== cur.get(keyText(t, r))); const gone = [...prev.keys()].filter((k) => !cur.has(k)).map((k) => JSON.parse(k) as unknown[]);
      if (changed.length) { ups.push([t, changed]); nUp += changed.length; } if (gone.length) { dels.push([t, gone]); nDel += gone.length; }
    }
    const rev = randomUUID();
    const head: Row = { OrgId: orgId, Name: str(state.practice.name), City: str(state.practice.city), Practice: json(state.practice), Settings: json({ demandSources: state.demandSources }), HasBook: state.book !== null, Rev: rev, UpdatedAt: 'spanner.commit_timestamp()' };
    if (nUp + nDel <= ONE_COMMIT) {
      /* the usual save, one commit: the practice row with its new Rev, the records that changed, the records that went */
      try { await transact((tx) => { tx.upsert('PdPractices', [head]); for (const [t, list] of ups) tx.upsert(t, list.map((r) => wire(t, r))); for (const [t, keys] of dels) tx.deleteRows(t, keys.map((k) => wireKey(t, k))); }); }
      catch (e) { const err = e as Error; err.message = `saving ${[...ups.map(([t, l]) => `${l.length} ${t}`), ...dels.map(([t, k]) => `-${k.length} ${t}`)].join(', ') || 'the practice'}: ${err.message}`; throw err; }
    } else {
      /* a patient book: the practice row first (the rows are interleaved in it), then batches, four at a time. Rev is
         written last, so another instance reads the practice again only when all of it is in. */
      await transact((tx) => tx.upsert('PdPractices', [{ ...head, Rev: myRev ?? rev }]));
      await mapLimit(dels.flatMap(([t, keys]) => chunks(keys, BATCH).map((b) => [t, b] as const)), PARALLEL, ([t, b]) => transact((tx) => tx.deleteRows(t, b.map((k) => wireKey(t, k)))));
      await mapLimit(ups.flatMap(([t, list]) => chunks(list, BATCH).map((b) => [t, b] as const)), PARALLEL, ([t, b]) => upsertBatch(t, b));
      await transact((tx) => tx.upsert('PdPractices', [head]));
    }
    for (const [t, m] of next) written.set(t, m);
    lastBook = state.book; myRev = rev; hasRow = true;
    return { written: nUp, deleted: nDel };
  }

  return {
    kind: 'spanner', where, available, reason: () => why, load, sync,
    async changedElsewhere() { const r = (await q<{ Rev: string }>('SELECT Rev FROM PdPractices WHERE OrgId=@o'))[0]; return !!r && r.Rev !== myRev; },
    async putMedia(name, contentType, data) { await transact((tx) => tx.upsert('PdMedia', [{ OrgId: orgId, Name: name, ContentType: contentType, Data: data, CreatedAt: 'spanner.commit_timestamp()' }])); },
    async getMedia(name) { const r = (await q<{ ContentType: string; Data: Buffer | string }>('SELECT ContentType, Data FROM PdMedia WHERE OrgId=@o AND Name=@n', { o: orgId, n: name }))[0]; return r ? { contentType: r.ContentType, data: Buffer.isBuffer(r.Data) ? r.Data : Buffer.from(String(r.Data), 'base64') } : null; },
    async clearMedia() { await db.runTransactionAsync(async (tx) => { await tx.runUpdate({ sql: 'DELETE FROM PdMedia WHERE OrgId=@o', params: { o: orgId } }); await tx.commit(); }); },
    async close() { await db.close?.(); },
  };
}

/** the store from the environment, or null when Spanner is not configured (the local file is used) */
export async function createSpannerStoreFromEnv({ env = process.env, orgId, log = console }: { env?: NodeJS.ProcessEnv; orgId: string; log?: Log }): Promise<SpannerStore | null> {
  const instance = env.SPANNER_INSTANCE, database = env.PROFITDENTAL_SPANNER_DATABASE || env.SPANNER_DATABASE;
  if (!instance || !database) return null;
  const { Spanner } = await import('@google-cloud/spanner');
  const projectId = env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT;
  const real = new Spanner(projectId ? { projectId } : {}).instance(instance).database(database);
  /* the calls this store makes, named one by one against Google's client */
  const db: SpannerDb = {
    run: (query) => real.run(query),
    runTransactionAsync: (fn) => real.runTransactionAsync((tx) => fn({ run: (query) => tx.run(query), runUpdate: (query) => tx.runUpdate(query), upsert: (table, rows) => tx.upsert(table, rows), deleteRows: (table, keys) => tx.deleteRows(table, keys as string[][]), commit: () => tx.commit() })),
    close: () => real.close(),
  };
  return createSpannerStore({ db, orgId, log, wrap: { float: (v) => Spanner.float(v), int: (v) => Spanner.int(v) }, where: `${projectId ? projectId + ' / ' : ''}${instance} / ${database}${env.SPANNER_EMULATOR_HOST ? ' (emulator)' : ''}` });
}

/** the statements of spanner-schema.sql (comments dropped), in file order */
export const ddlStatements = (sql: string) => sql.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean);
export { ALL_TABLES };
