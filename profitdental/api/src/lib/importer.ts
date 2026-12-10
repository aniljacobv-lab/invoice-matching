// Brings the practice's own patient list and history in from CSV exports. Any practice system
// can export these four lists; the column names below are the only ones read. Rows that cannot
// be used are counted and reported, never silently dropped.
import type { PatientBook, Patient, Visit, PlanItem, Appointment } from '../types.js';

/** RFC 4180 enough for an export: quoted fields, doubled quotes, commas and line breaks inside quotes */
export function parseCsv(text: string, delimiter = ','): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delimiter) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
/** dates as exports write them: 2026-03-09, 3/9/2026 or 03/09/26 */
export function toISO(v: string): string | null {
  const s = v.trim(); let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const y = m[3]!.length === 2 ? (Number(m[3]) > 50 ? '19' : '20') + m[3] : m[3]!;
  return `${y}-${m[1]!.padStart(2, '0')}-${m[2]!.padStart(2, '0')}`;
}
const money = (v: string) => { const n = Number(String(v).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const yes = (v: string) => /^(y|yes|true|1)$/i.test(v.trim());

export const IMPORT_COLUMNS = {
  patients: 'patient_id, first_name, last_name, date_of_birth, phone, email, insurance, benefit_max, benefit_remaining, member_plan, do_not_contact',
  visits: 'patient_id, date, code, fee  (one row per procedure)',
  plans: 'patient_id, code, fee, proposed_on, status  (status: proposed, scheduled, completed or declined)',
  appointments: 'patient_id, date, type  (future appointments)',
};
export interface ImportResult { book: PatientBook; counts: Record<string, number>; skipped: Record<string, number> }
export function importBook(files: { patients: string; visits?: string; plans?: string; appointments?: string }): ImportResult {
  const skipped = { patients: 0, visits: 0, plans: 0, appointments: 0 };
  const patients: Patient[] = [];
  for (const r of parseCsv(files.patients)) {
    const id = r.patient_id || r.id || ''; const dob = toISO(r.date_of_birth || r.dob || '');
    if (!id || !r.first_name || !dob) { skipped.patients++; continue; }
    const insurance = r.insurance && !/^(none|no|self|self[- ]pay)$/i.test(r.insurance) ? r.insurance : null;
    patients.push({ id, firstName: r.first_name, lastName: r.last_name || '', dob, phone: r.phone || '', email: r.email || '', insurance, memberPlan: yes(r.member_plan || ''), ...(yes(r.do_not_contact || '') ? { doNotContact: true } : {}),
      ...(insurance && r.benefit_max ? { benefitMax: money(r.benefit_max) } : {}), ...(insurance && r.benefit_remaining ? { benefitRemaining: money(r.benefit_remaining) } : {}) });
  }
  const known = new Set(patients.map((p) => p.id));
  const byVisit = new Map<string, Visit>();
  for (const r of parseCsv(files.visits || '')) {
    const date = toISO(r.date || ''); const code = (r.code || '').toUpperCase();
    if (!known.has(r.patient_id || '') || !date || !code) { skipped.visits++; continue; }
    const k = r.patient_id + '|' + date; const v = byVisit.get(k) ?? { patientId: r.patient_id!, date, codes: [] }; v.codes.push({ code, fee: money(r.fee || '0') }); byVisit.set(k, v);
  }
  const plans: PlanItem[] = [];
  for (const r of parseCsv(files.plans || '')) {
    const on = toISO(r.proposed_on || r.date || ''); const status = (r.status || 'proposed').toLowerCase();
    if (!known.has(r.patient_id || '') || !on || !r.code || !['proposed', 'scheduled', 'completed', 'declined'].includes(status)) { skipped.plans++; continue; }
    plans.push({ id: 'tp' + (plans.length + 1), patientId: r.patient_id!, code: r.code.toUpperCase(), fee: money(r.fee || '0'), proposedOn: on, status: status as PlanItem['status'] });
  }
  const appointments: Appointment[] = [];
  for (const r of parseCsv(files.appointments || '')) {
    const date = toISO(r.date || '');
    if (!known.has(r.patient_id || '') || !date) { skipped.appointments++; continue; }
    appointments.push({ patientId: r.patient_id!, date, type: r.type || 'visit' });
  }
  const visits = [...byVisit.values()];
  return { book: { patients, visits, plans, appointments }, counts: { patients: patients.length, visits: visits.length, plans: plans.length, appointments: appointments.length }, skipped };
}
