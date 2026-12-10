// The practice's fact ledger on Centauri (https://github.com/aniljacobv-lab/centauri), the bi-temporal,
// causal event database the P360 platform's agents keep their memory in. The client is the platform's
// (functions/centauri-client.js) in TypeScript: the same HTTP/JSON API, the same bearer token, the same
// environment variables.
//
//   createLedgerFromEnv({ env, orgId })   null unless CENTAURI_URL is set (CENTAURI_TOKEN when it has one)
//     .decision(d)             one fact per answer the dentist gives an agent, on that suggestion's own subject,
//                              so its history reads as the sequence of what was decided and what came of it
//     .plan(day, value)        the Profit plan's headline figures, once per day they change
//     .history(subject)        everything ever recorded about a subject, with when it was true and when
//                              it was learned
//     .asof(subject, at)       what was believed at a moment
//     .status()                whether Centauri answers, and how much it holds
//
// What goes there: what an agent suggested, what the dentist answered and why, and the plan's totals.
// Counts and sums only. No patient is ever named, the same rule as for an AI prompt and for BigQuery.
// It is a second copy: Spanner stays the record, and a Centauri that is down never blocks a save.
import type { Decision } from './agents.js';

type Fetch = typeof fetch;
interface Log { log(...a: unknown[]): void; error(...a: unknown[]): void }
export interface LedgerStatus { configured: boolean; connected: boolean; where: string; events: number | null; lastWriteAt: string | null; lastError: string | null }
export interface LedgerEvent { id?: string; subject: string; facet?: string; value: unknown; effective_time?: string | number; transaction_time?: string | number; provenance?: string; confidence?: number }
export interface Ledger {
  where: string; subjectOf(kind: 'decision' | 'plan' | 'seat', id?: string): string;
  decision(d: Decision): Promise<string | null>; plan(day: string, value: Record<string, unknown>): Promise<string | null>;
  history(subject: string): Promise<LedgerEvent[]>; asof(subject: string, at: string): Promise<unknown>; status(): Promise<LedgerStatus>;
}

export function createLedger({ url, token = '', orgId, fetchFn = fetch, timeoutMs = 8000, log = console }: { url: string; token?: string; orgId: string; fetchFn?: Fetch; timeoutMs?: number; log?: Log }): Ledger {
  const base = url.replace(/\/$/, ''); const where = (() => { try { return new URL(base).host; } catch { return base; } })();
  let lastWriteAt: string | null = null, lastError: string | null = null; const planSeen = new Map<string, string>();
  async function call<T>(method: 'GET' | 'POST', path: string, { query, body }: { query?: Record<string, unknown>; body?: unknown } = {}): Promise<T> {
    const qs = Object.entries(query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchFn(base + path + (qs ? '?' + qs : ''), { method, signal: ctl.signal, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const text = await res.text(); const data = text ? JSON.parse(text) : null;
      if (!res.ok) throw new Error(`Centauri ${res.status}: ${(data as { error?: string } | null)?.error || res.statusText} (${path})`);
      return data as T;
    } finally { clearTimeout(timer); }
  }
  /* a write never throws: the ledger is a second copy, and the app goes on without it */
  async function addFact(subject: string, value: unknown, o: { facet: string; provenance: string; confidence?: number; effective?: string; ref?: string }): Promise<string | null> {
    try {
      const r = await call<{ appended?: string[] }>('POST', '/v1/append', { body: { events: [{ subject, value, facet: o.facet, type: 'OBSERVED', provenance: o.provenance, confidence: o.confidence ?? 1, source_system: 'profitdental', ...(o.effective ? { effective_time: o.effective } : {}), ...(o.ref ? { source_ref: o.ref } : {}) }] } });
      const id = r?.appended?.[0] ?? null;
      lastWriteAt = new Date().toISOString(); lastError = null; return id;
    } catch (e) { lastError = e instanceof Error ? e.message : String(e); log.error(`[centauri] ${lastError}`); return null; }
  }
  const subjectOf: Ledger['subjectOf'] = (kind, id) => `pd:${orgId}:${kind}${id ? ':' + id : ''}`;
  return {
    where, subjectOf,
    decision: (d) => addFact(subjectOf('decision', d.action), { title: d.title, what: d.what, seat: d.seat, stage: d.stage, value: d.value, reason: d.reason ?? null, note: d.note ?? null, worked: d.worked ?? null, by: d.by ?? null },
      { facet: 'decision', provenance: 'HUMAN_DECISION', effective: d.at, ref: d.id }),
    async plan(day, value) {
      const print = JSON.stringify(value); if (planSeen.get('plan') === print) return null;   // only when the figures moved
      const id = await addFact(subjectOf('plan'), value, { facet: 'plan', provenance: 'AGENT', confidence: 0.8, effective: day + 'T00:00:00Z', ref: day }); if (id) planSeen.set('plan', print); return id;
    },
    async history(subject) { const r = await call<LedgerEvent[] | { events?: LedgerEvent[] }>('GET', '/v1/history', { query: { subject } }); return Array.isArray(r) ? r : r?.events ?? []; },
    asof: (subject, at) => call('GET', '/v1/asof', { query: { subject, at } }),
    async status() { try { const s = await call<{ events?: number }>('GET', '/v1/stats'); return { configured: true, connected: true, where, events: s?.events ?? null, lastWriteAt, lastError }; } catch (e) { return { configured: true, connected: false, where, events: null, lastWriteAt, lastError: e instanceof Error ? e.message : String(e) }; } },
  };
}
export const NO_LEDGER: LedgerStatus = { configured: false, connected: false, where: '', events: null, lastWriteAt: null, lastError: null };
export function createLedgerFromEnv({ env = process.env, orgId, log = console }: { env?: NodeJS.ProcessEnv; orgId: string; log?: Log }): Ledger | null {
  const url = (env.CENTAURI_URL || '').trim(); if (!url) return null;
  return createLedger({ url, token: env.CENTAURI_TOKEN || '', orgId, timeoutMs: Number(env.CENTAURI_TIMEOUT_MS) || 8000, log });
}
