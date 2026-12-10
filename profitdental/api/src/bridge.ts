// The office bridge: a small program for one computer inside the practice. It reads what only that
// network can reach and sends it to the practice's own ProfitDental server, on a schedule.
//
//   BRIDGE_SOURCE=opendental   reads Open Dental's Local API on this network (http://localhost:30222 by default)
//   BRIDGE_SOURCE=folder       sends the newest report exports saved in BRIDGE_FOLDER (Dentrix, Dentrix Ascend, any other)
//
// Run it with:  npm run bridge        Settings it reads from the environment:
//   PROFITDENTAL_URL            https://your-site.web.app   (where ProfitDental is hosted)
//   PROFITDENTAL_BRIDGE_TOKEN   the same long random value set on the server
//   BRIDGE_EVERY_MINUTES        how often to send (default 0: once, then stop)
//   BRIDGE_SYSTEM               dentrix | ascend | opendental | other   (folder source; default dentrix)
//   BRIDGE_FOLDER               the folder the exports are saved in (folder source)
//   OPENDENTAL_DEVELOPER_KEY, OPENDENTAL_CUSTOMER_KEY, OPENDENTAL_API_URL   (opendental source)
//
// What it sends is patient records: it only ever talks to PROFITDENTAL_URL, over HTTPS (plain http is
// accepted for localhost alone), and it prints counts, never a patient.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDentalFromEnv, openDentalPull, OPENDENTAL_LOCAL, type PmsKey } from './lib/pms.js';

type Log = { log: (...a: unknown[]) => void; error: (...a: unknown[]) => void };
/** which export is which, by the words in its file name */
export const FILE_WORDS: Record<'patients' | 'visits' | 'plans' | 'appointments', RegExp> = { patients: /patient|pat[ _-]?list/i, visits: /visit|procedure|production|completed|day[ _-]?sheet|transaction/i, plans: /plan|unsched|treatment|\btx\b/i, appointments: /appoint|appt|schedul/i };
export function pickExports(folder: string): { files: Partial<Record<keyof typeof FILE_WORDS, string>>; names: Record<string, string> } {
  const all = readdirSync(folder).filter((f) => /\.(csv|txt)$/i.test(f)).map((f) => ({ f, t: statSync(join(folder, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  const files: Partial<Record<keyof typeof FILE_WORDS, string>> = {}; const names: Record<string, string> = {}; const used = new Set<string>();
  /* the more particular words first, so "Unscheduled Treatment Plans by Patient.csv" is the plans and not the patient list */
  for (const key of ['appointments', 'plans', 'visits', 'patients'] as const) { const hit = all.find((x) => !used.has(x.f) && FILE_WORDS[key].test(x.f)); if (hit) { used.add(hit.f); files[key] = readFileSync(join(folder, hit.f), 'utf8'); names[key] = hit.f; } }
  return { files, names };
}
export async function runBridgeOnce(env: NodeJS.ProcessEnv, { fetchFn = fetch, log = console as Log, today = () => new Date().toISOString().slice(0, 10) }: { fetchFn?: typeof fetch; log?: Log; today?: () => string } = {}): Promise<{ ok: boolean; message: string }> {
  const base = (env.PROFITDENTAL_URL || '').trim().replace(/\/+$/, ''); const token = (env.PROFITDENTAL_BRIDGE_TOKEN || '').trim();
  if (!base || !token) return { ok: false, message: 'Set PROFITDENTAL_URL and PROFITDENTAL_BRIDGE_TOKEN.' };
  let host: URL; try { host = new URL(base); } catch { return { ok: false, message: 'PROFITDENTAL_URL is not a web address.' }; }
  if (host.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(host.hostname)) return { ok: false, message: 'PROFITDENTAL_URL must start with https://, because what is sent is patient records.' };
  const source = (env.BRIDGE_SOURCE || 'folder').trim().toLowerCase(); let body: Record<string, unknown>;
  if (source === 'opendental') {
    const cfg = openDentalFromEnv(env, OPENDENTAL_LOCAL); if (!cfg) return { ok: false, message: 'Set OPENDENTAL_DEVELOPER_KEY and OPENDENTAL_CUSTOMER_KEY.' };
    log.log(`Reading Open Dental at ${cfg.baseUrl}`); let last = ''; const r = await openDentalPull(cfg, today(), { fetchFn, onProgress: (line) => { const what = line.split(':')[0]!; if (what !== last) { last = what; log.log('  ' + what); } } });
    if (!r.book.patients.length) return { ok: false, message: 'Open Dental returned no active patients; nothing was sent.' };
    body = { system: 'opendental', book: r.book, notes: r.notes };
  } else if (source === 'folder') {
    const folder = (env.BRIDGE_FOLDER || '').trim(); if (!folder) return { ok: false, message: 'Set BRIDGE_FOLDER to the folder the exports are saved in.' };
    const { files, names } = pickExports(folder); if (!files.patients) return { ok: false, message: `No patient list was found in ${folder}. Save the export with "patient" in its file name, as .csv.` };
    log.log('Sending ' + Object.entries(names).map(([k, f]) => `${k}: ${f}`).join(', '));
    const system = (['opendental', 'dentrix', 'ascend', 'other'] as PmsKey[]).find((k) => k === (env.BRIDGE_SYSTEM || 'dentrix').trim().toLowerCase()) ?? 'other'; body = { system, files };
  } else return { ok: false, message: 'BRIDGE_SOURCE must be opendental or folder.' };
  let res: Response; try { res = await fetchFn(`${base}/api/pms/push`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); } catch (e) { return { ok: false, message: `ProfitDental could not be reached at ${base} (${e instanceof Error ? e.message : e}).` }; }
  const answer = (await res.json().catch(() => ({}))) as { error?: string; counts?: Record<string, number>; notes?: string[] };
  if (!res.ok) return { ok: false, message: `ProfitDental answered ${res.status}: ${answer.error ?? 'no reason given'}` };
  return { ok: true, message: `Sent ${Object.entries(answer.counts ?? {}).map(([k, n]) => `${n.toLocaleString('en-US')} ${k}`).join(', ')}.${answer.notes?.length ? ' ' + answer.notes.join(' ') : ''}` };
}
async function main() {
  const every = Number(process.env.BRIDGE_EVERY_MINUTES) || 0; const once = async () => { const r = await runBridgeOnce(process.env).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) })); (r.ok ? console.log : console.error)(`${new Date().toISOString()}  ${r.message}`); return r.ok; };
  const ok = await once(); if (every <= 0) process.exit(ok ? 0 : 1);
  setInterval(() => void once(), Math.max(5, every) * 60_000);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
