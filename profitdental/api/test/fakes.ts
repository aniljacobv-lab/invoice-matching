// Stand-ins for the two Google databases, strict enough to catch what the real ones refuse.
//
// fakeSpanner reads spanner-schema.sql itself, so a row written to a column the schema does not
// have, a null in a NOT NULL column, a whole number sent bare to a FLOAT64 column, JSON that does
// not parse, a child row without its practice row, or the same key twice in one commit fails here
// as it would on Spanner. fakeBigQuery keeps loaded tables and answers the trend query from them.
import { ddlStatements, type SpannerDb, type SpannerTx } from '../src/lib/spanner-store.js';
import type { BqAdapter, Field } from '../src/lib/warehouse.js';

type Row = Record<string, unknown>;
interface Col { type: string; notNull: boolean }
const isWrapped = (v: unknown, kind: 'float' | 'int') => !!v && typeof v === 'object' && kind in (v as object);
export const fakeWrap = { float: (v: number) => ({ float: v }), int: (v: number) => ({ int: v }) };
const unwrap = (v: unknown) => (isWrapped(v, 'float') ? (v as { float: number }).float : isWrapped(v, 'int') ? (v as { int: number }).int : v);

export function fakeSpanner(schemaSql: string) {
  const defs = new Map<string, { cols: Map<string, Col>; key: string[] }>();
  for (const ddl of ddlStatements(schemaSql)) {
    const m = /^CREATE TABLE\s+(\w+)\s*\(([\s\S]*)\)\s*PRIMARY KEY\s*\(([^)]*)\)/.exec(ddl); if (!m) throw new Error('unreadable DDL: ' + ddl.slice(0, 60));
    const cols = new Map<string, Col>();
    for (const line of m[2]!.split(/,\s*\n/).map((l) => l.trim()).filter(Boolean)) { const c = /^(\w+)\s+(\w+)(?:\([^)]*\))?\s*(NOT NULL)?/.exec(line); if (!c) throw new Error('unreadable column: ' + line); cols.set(c[1]!, { type: c[2]!, notNull: !!c[3] }); }
    defs.set(m[1]!, { cols, key: m[3]!.split(',').map((k) => k.trim()) });
  }
  const tables = new Map<string, Map<string, Row>>([...defs.keys()].map((t) => [t, new Map()]));
  const state = { applied: true, down: false, refuse: null as null | ((table: string, rows: Row[]) => string | null), commits: 0, upserts: [] as { table: string; rows: number }[], deletes: [] as { table: string; rows: number }[] };
  const check = (table: string, col: string, v: unknown) => {
    const c = defs.get(table)!.cols.get(col); if (!c) throw new Error(`${table} has no column ${col}`);
    if (v === null || v === undefined) { if (c.notNull) throw new Error(`${table}.${col} must not be NULL`); return; }
    const ok = c.type === 'STRING' ? typeof v === 'string' : c.type === 'BOOL' ? typeof v === 'boolean' : c.type === 'FLOAT64' ? isWrapped(v, 'float') : c.type === 'INT64' ? isWrapped(v, 'int')
      : c.type === 'DATE' ? typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) : c.type === 'TIMESTAMP' ? v === 'spanner.commit_timestamp()' || v instanceof Date || (typeof v === 'string' && !Number.isNaN(Date.parse(v)))
      : c.type === 'BYTES' ? Buffer.isBuffer(v) : c.type === 'JSON' ? typeof v === 'string' && (JSON.parse(v), true) : false;
    if (!ok) throw new Error(`${table}.${col} (${c.type}) was sent ${typeof v === 'object' ? JSON.stringify(v) : typeof v + ' ' + String(v).slice(0, 40)}`);
  };
  const keyOf = (table: string, row: Row) => JSON.stringify(defs.get(table)!.key.map((k) => unwrap(row[k])));
  const stored = (table: string, row: Row): Row => Object.fromEntries(Object.entries(row).map(([k, v]) => { const t = defs.get(table)!.cols.get(k)!.type; const u = unwrap(v); return [k, v === 'spanner.commit_timestamp()' ? new Date() : t === 'JSON' && typeof u === 'string' ? JSON.parse(u) : u]; }));
  const guard = () => { if (state.down) throw new Error('14 UNAVAILABLE: no connection established'); };
  const db: SpannerDb = {
    async run({ sql, params = {} }) {
      guard();
      if (/INFORMATION_SCHEMA/.test(sql)) return [state.applied ? [...defs.keys()].filter((t) => sql.includes(`'${t}'`)).map((t) => ({ TABLE_NAME: t })) : []];
      const m = /^SELECT (.+) FROM (\w+) WHERE OrgId=@o( AND Name=@n)?(?: ORDER BY (.+))?$/.exec(sql.trim()); if (!m) throw new Error('the fake does not read: ' + sql);
      const cols = m[1]!.split(',').map((c) => c.trim()); const order = (m[4] ?? '').split(',').map((c) => c.trim()).filter(Boolean); const def = defs.get(m[2]!); if (!def) throw new Error(`Table not found: ${m[2]}`);
      for (const c of [...cols, ...order]) if (!def.cols.has(c)) throw new Error(`Unrecognized name: ${c}`);
      const rows = [...tables.get(m[2]!)!.values()].filter((r) => r.OrgId === params.o && (!m[3] || r.Name === params.n));
      rows.sort((a, b) => { for (const c of order) { const x = a[c] as string | number, y = b[c] as string | number; if (x < y) return -1; if (x > y) return 1; } return 0; });
      return [rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])))];
    },
    async runTransactionAsync(fn) {
      guard(); const ops: (() => void)[] = []; const touched = new Map<string, Set<string>>();
      const tx: SpannerTx = {
        async run() { guard(); return [[{}]]; },
        async runUpdate({ sql, params = {} }) { const m = /^DELETE FROM (\w+) WHERE OrgId=@o$/.exec(sql.trim()); if (!m) throw new Error('the fake does not run: ' + sql); ops.push(() => { const t = tables.get(m[1]!)!; for (const [k, r] of t) if (r.OrgId === params.o) t.delete(k); }); return [0]; },
        upsert(table, rows) {
          if (!defs.has(table)) throw new Error(`Table not found: ${table}`);
          const why = state.refuse?.(table, rows); if (why) throw new Error(why);
          const seen = touched.get(table) ?? new Set<string>(); touched.set(table, seen);
          for (const r of rows) { for (const [c, v] of Object.entries(r)) check(table, c, v); for (const [c, d] of defs.get(table)!.cols) if (d.notNull && !(c in r) && !tables.get(table)!.has(keyOf(table, r))) throw new Error(`${table}.${c} must not be NULL`); const k = keyOf(table, r); if (seen.has(k)) throw new Error(`${table}: the same key twice in one commit ${k}`); seen.add(k); }
          state.upserts.push({ table, rows: rows.length });
          ops.push(() => { for (const r of rows) { if (table !== 'PdPractices' && !tables.get('PdPractices')!.has(JSON.stringify([r.OrgId]))) throw new Error(`Parent row for ${table} is missing`); const k = keyOf(table, r); tables.get(table)!.set(k, { ...(tables.get(table)!.get(k) ?? {}), ...stored(table, r) }); } });
        },
        deleteRows(table, keys) { state.deletes.push({ table, rows: keys.length }); ops.push(() => { for (const k of keys) tables.get(table)!.delete(JSON.stringify(k.map(unwrap))); }); },
        async commit() { guard(); for (const op of ops) op(); state.commits++; },
      };
      return fn(tx);
    },
  };
  return { db, state, tables, count: (t: string) => tables.get(t)!.size };
}

export function fakeBigQuery() {
  const tables = new Map<string, { rows: Record<string, unknown>[]; description: string; fields: Field[] }>(); const state = { loads: [] as string[], datasets: new Set<string>(), down: false, queries: [] as { sql: string; params: Record<string, unknown> }[] };
  const guard = () => { if (state.down) throw new Error('getaddrinfo ENOTFOUND bigquery.googleapis.com'); };
  const bq: BqAdapter = {
    async ensureDataset(dataset) { guard(); state.datasets.add(dataset); },
    async tableInfo(dataset, table) { guard(); const t = tables.get(`${dataset}.${table}`); return t ? { rows: t.rows.length, description: t.description } : null; },
    async load(dataset, table, { fields, description }, rows) {
      guard(); const names = new Set(fields.map((f) => f.name));
      for (const r of rows) for (const [k, v] of Object.entries(r)) { if (!names.has(k)) throw new Error(`no such field: ${k}`); const f = fields.find((x) => x.name === k)!; if (v == null) continue;
        const ok = f.type === 'STRING' ? typeof v === 'string' : f.type === 'BOOL' ? typeof v === 'boolean' : f.type === 'DATE' ? /^\d{4}-\d{2}-\d{2}$/.test(String(v)) : f.type === 'TIMESTAMP' ? !Number.isNaN(Date.parse(String(v))) : typeof v === 'number' && (f.type !== 'INT64' || Number.isInteger(v));
        if (!ok) throw new Error(`Could not convert value of field ${k} to ${f.type}: ${String(v).slice(0, 40)}`); }
      tables.set(`${dataset}.${table}`, { rows: rows as Record<string, unknown>[], description, fields }); state.loads.push(table); return rows.length;
    },
    /* what trendSql asks, worked out from the loaded visits table */
    async query(sql, params) {
      guard(); state.queries.push({ sql, params }); const name = /`([^`]+)`/.exec(sql)?.[1] ?? ''; const t = tables.get(name.split('.').slice(-2).join('.')); if (!t) throw new Error(`Not found: Table ${name}`);
      const today = String(params.today), from = String(params.from_day); const v = t.rows.filter((r) => String(r.visit_date) <= today);
      const first = new Map<string, string>(); for (const r of v) { const k = String(r.patient_key), d = String(r.visit_date); if (!first.has(k) || d < first.get(k)!) first.set(k, d); }
      const by = new Map<string, { production: number; visits: Set<string>; patients: Set<string>; new_patients: number }>(); const at = (m: string) => { if (!by.has(m)) by.set(m, { production: 0, visits: new Set(), patients: new Set(), new_patients: 0 }); return by.get(m)!; };
      for (const r of v) { const d = String(r.visit_date); if (d < from) continue; const m = at(d.slice(0, 7)); m.production += Number(r.fee); m.visits.add(r.patient_key + '|' + d); m.patients.add(String(r.patient_key)); }
      for (const d of first.values()) if (d >= from && by.has(d.slice(0, 7))) at(d.slice(0, 7)).new_patients++;
      return [...by.entries()].sort().map(([month, m]) => ({ month, production: m.production, visits: m.visits.size, patients: m.patients.size, new_patients: m.new_patients }));
    },
  };
  return { bq, state, tables };
}
