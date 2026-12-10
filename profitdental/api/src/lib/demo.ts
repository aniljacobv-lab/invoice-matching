// The sample practice ProfitDental opens with: a fictional practice, a fictional patient book and
// fictional neighbours, generated the same way every time and dated relative to today so the
// numbers stay fresh. Nothing here describes a real business or a real person.
import type { Practice, PatientBook, Patient, Visit, PlanItem, Appointment, Competitor, DemandSignal, LocalEvent, ISODate } from '../types.js';

export const SAMPLE_PRACTICE: Practice = {
  name: 'Bright Smile Dental', doctor: 'Dr. Maya Patel', city: 'Cedar Grove', state: 'TX', phone: '(512) 555-0142',
  website: 'https://brightsmile.example', bookingUrl: 'https://brightsmile.example/book', tagline: 'Gentle, modern dentistry for the whole family',
  brandColor: '#0f766e', accentColor: '#f59e0b', dentists: 1, hygienists: 2, operatories: 5, nextNewPatientSlotDays: 16, costOfLiving: 'average',
  services: ['cleaning', 'kids', 'whitening', 'crowns', 'emergency', 'rootcanal', 'perio', 'nightguard', 'extractions', 'implants'],
  features: ['text-reminders', 'financing', 'digital-scanner', 'same-day-emergency'],
  rating: 4.7, reviewCount: 212, newPatientOffer: 'New patients: exam, X-rays and cleaning for $99.',
  schedule: { doctorDays: 4, hygieneDays: 3, hoursPerDay: 8 }, sample: true,
};

/** a small seeded generator, so the sample book is identical on every start */
function rng(seed: number) { return () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const iso = (d: Date): ISODate => d.toISOString().slice(0, 10);
const daysAgo = (today: Date, n: number): ISODate => { const d = new Date(today); d.setUTCDate(d.getUTCDate() - Math.round(n)); return iso(d); };

const FIRST = ['Ava', 'Liam', 'Sofia', 'Noah', 'Mia', 'Ethan', 'Isabella', 'Lucas', 'Amelia', 'Mason', 'Harper', 'Logan', 'Evelyn', 'Elijah', 'Camila', 'James', 'Luna', 'Benjamin', 'Aria', 'Henry', 'Chloe', 'Daniel', 'Zoe', 'Mateo', 'Nora', 'Owen', 'Layla', 'Samuel', 'Priya', 'Diego', 'Grace', 'Caleb', 'Hannah', 'Andre', 'Ruth', 'Victor', 'Elena', 'Marcus', 'Joy', 'Peter'];
const LAST = ['Nguyen', 'Garcia', 'Smith', 'Johnson', 'Martinez', 'Brown', 'Davis', 'Lopez', 'Wilson', 'Anderson', 'Thomas', 'Moore', 'Jackson', 'White', 'Harris', 'Clark', 'Lewis', 'Walker', 'Hall', 'Young', 'King', 'Wright', 'Scott', 'Green', 'Baker', 'Adams', 'Nelson', 'Hill', 'Ramirez', 'Campbell'];
const INSURERS = ['Delta Dental', 'Cigna', 'MetLife', 'Aetna', 'Guardian'];
export const FEES: Record<string, number> = { D0120: 65, D0150: 110, D0274: 80, D1110: 125, D1120: 85, D1206: 40, D1351: 60, D2391: 245, D2740: 1350, D3330: 1250, D4341: 290, D4910: 165, D6010: 2300, D7140: 240, D8090: 4800, D9944: 520, D9972: 450 };

export function sampleBook(today = new Date(), count = 1400): PatientBook {
  const r = rng(20261210); const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)]!;
  const patients: Patient[] = [], visits: Visit[] = [], plans: PlanItem[] = [], appointments: Appointment[] = [];
  const year = today.getUTCFullYear();
  for (let i = 0; i < count; i++) {
    const id = `p${String(i + 1).padStart(4, '0')}`;
    const age = r() < 0.2 ? 4 + Math.floor(r() * 13) : 18 + Math.floor(r() * 62);
    const adult = age >= 18; const insured = r() < 0.62;
    const first = pick(FIRST), last = pick(LAST);
    const p: Patient = { id, firstName: first, lastName: last, dob: `${year - age}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`,
      phone: `(512) 555-${String(1000 + i).slice(-4)}`, email: `${first}.${last}${i}@example.com`.toLowerCase(), insurance: insured ? pick(INSURERS) : null, memberPlan: !insured && r() < 0.25 };
    const roll = r();
    const type = roll < 0.55 ? 'regular' : roll < 0.75 ? 'overdue' : roll < 0.85 ? 'lapsed' : roll < 0.93 ? 'new' : 'occasional';
    const perio = adult && r() < 0.08;
    const lastHyg = type === 'regular' ? 20 + r() * 150 : type === 'overdue' ? 215 + r() * 300 : type === 'lapsed' ? 560 + r() * 500 : type === 'new' ? 5 + r() * 80 : 120 + r() * 400;
    const nVisits = type === 'new' ? 1 : type === 'occasional' ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 5);
    const gap = perio ? 110 : 185;
    for (let v = 0; v < nVisits; v++) {
      const when = lastHyg + v * (gap + (r() - 0.5) * 40);
      const codes = perio ? [{ code: 'D4910', fee: FEES.D4910! }] : [{ code: v === nVisits - 1 && type === 'new' ? 'D0150' : 'D0120', fee: v === nVisits - 1 && type === 'new' ? FEES.D0150! : FEES.D0120! }, adult ? { code: 'D1110', fee: FEES.D1110! } : { code: 'D1120', fee: FEES.D1120! }];
      if (v % 2 === 0 && !perio) codes.push({ code: 'D0274', fee: FEES.D0274! });
      if (!adult && r() < 0.7) codes.push({ code: 'D1206', fee: FEES.D1206! });
      visits.push({ patientId: id, date: daysAgo(today, when), codes });
    }
    const span = lastHyg + nVisits * gap;
    const treat = (code: string, p2: number) => { if (r() < p2) visits.push({ patientId: id, date: daysAgo(today, lastHyg + r() * Math.max(30, span - lastHyg)), codes: [{ code, fee: FEES[code]! }] }); };
    if (type !== 'new') {
      treat('D2391', 0.3);
      if (adult) { treat('D2740', 0.2); treat('D2740', 0.07); treat('D3330', 0.06); treat('D7140', 0.09); treat('D9972', 0.07); treat('D9944', 0.04); treat('D6010', 0.02); treat('D8090', 0.015); }
      else if (age >= 6 && r() < 0.35) visits.push({ patientId: id, date: daysAgo(today, lastHyg + 5), codes: [1, 2, 3, 4].map(() => ({ code: 'D1351', fee: FEES.D1351! })) });
    }
    if (adult && r() < 0.24) {
      const code = pick(['D2740', 'D2740', 'D2391', 'D2391', 'D6010', 'D4341', 'D9944', 'D8090', 'D3330']);
      const s = r(); const status: PlanItem['status'] = s < 0.45 ? 'proposed' : s < 0.6 ? 'scheduled' : s < 0.9 ? 'completed' : 'declined';
      const qty = code === 'D4341' ? 4 : 1;
      plans.push({ id: `tp${plans.length + 1}`, patientId: id, code, fee: FEES[code]! * qty, proposedOn: daysAgo(today, 15 + r() * 280), status });
      if (status === 'scheduled') appointments.push({ patientId: id, date: daysAgo(today, -(5 + r() * 40)), type: 'treatment' });
    }
    if ((type === 'regular' && r() < 0.72) || (type === 'new' && r() < 0.6)) appointments.push({ patientId: id, date: daysAgo(today, -(Math.max(7, gap - lastHyg + (r() - 0.5) * 20))), type: 'hygiene' });
    if (insured) {
      p.benefitMax = pick([1000, 1500, 1500, 2000]);
      const paid = visits.filter((v) => v.patientId === id && v.date.slice(0, 4) === String(year)).reduce((s, v) => s + v.codes.reduce((a, c) => a + c.fee, 0), 0) * 0.6;
      p.benefitRemaining = Math.max(0, Math.round(p.benefitMax - paid));
    }
    patients.push(p);
  }
  // patients coming due for a cleaning book a few weeks ahead, so the weeks just ahead are the fullest: its own generator,
  // so the book above is the same with or without it
  const r2 = rng(4407); const booked = new Set(appointments.map((a) => a.patientId)); const lastClean = new Map<string, ISODate>();
  for (const v of visits) if (v.codes.some((c) => c.code === 'D1110' || c.code === 'D1120' || c.code === 'D4910')) { const l = lastClean.get(v.patientId); if (!l || v.date > l) lastClean.set(v.patientId, v.date); }
  for (const p of patients) { const l = lastClean.get(p.id); if (!l || booked.has(p.id)) continue; const since = Math.round((today.getTime() - Date.parse(l + 'T00:00:00Z')) / 864e5);
    if (since >= 120 && since <= 210 && r2() < 0.85) appointments.push({ patientId: p.id, date: daysAgo(today, -(1 + Math.floor(r2() * 27))), type: 'hygiene' }); }
  // a steady run of fillings, week in and week out, so the dentist's chair has a history to forecast from. Its own generator
  // again, and only for patients seen in the last five months, so nobody's place on a follow-up list moves
  const r3 = rng(9113); const recent = patients.filter((p) => p.dob <= `${year - 18}-12-31` && (() => { const l = lastClean.get(p.id); return !!l && today.getTime() - Date.parse(l + 'T00:00:00Z') <= 150 * 864e5; })());
  if (recent.length) for (let wk = 0; wk < 104; wk++) { const n = 7 + Math.floor(r3() * 5); for (let i = 0; i < n; i++) visits.push({ patientId: recent[Math.floor(r3() * recent.length)]!.id, date: daysAgo(today, wk * 7 + 1 + Math.floor(r3() * 6)), codes: [{ code: 'D2391', fee: FEES.D2391! }] });
    /* the crowns of the last few months: in the book above a crown is always dated before the patient's last cleaning, which leaves the newest weeks bare */
    if (wk < 20) for (let i = 0; i < 2; i++) visits.push({ patientId: recent[Math.floor(r3() * recent.length)]!.id, date: daysAgo(today, wk * 7 + 1 + Math.floor(r3() * 6)), codes: [{ code: 'D2740', fee: FEES.D2740! }] }); }
  return { patients, visits, plans, appointments };
}

/** five fictional neighbours, so the competitor view has something to compare against */
export const SAMPLE_COMPETITORS: Competitor[] = [
  { id: 'c1', name: 'Lakeside Family Dentistry', website: 'https://lakeside-family.example', distanceMiles: 0.8, rating: 4.8, reviewCount: 486, services: ['cleaning', 'kids', 'whitening', 'crowns', 'emergency', 'aligners', 'extractions'],
    features: ['online-booking', 'text-reminders', 'saturdays', 'membership', 'financing'], newPatientOffer: 'Free whitening for new patients after their first cleaning.', postsPerWeek: 4, positioning: 'The busy-family practice: Saturdays, online booking, kids welcome.', source: 'sample' },
  { id: 'c2', name: 'Cedar Grove Dental Arts', website: 'https://cgdentalarts.example', distanceMiles: 1.4, rating: 4.9, reviewCount: 158, services: ['cleaning', 'whitening', 'veneers', 'aligners', 'implants', 'crowns', 'sameday', 'sedation'],
    features: ['online-booking', 'digital-scanner', '3d-xray', 'financing', 'virtual-consults', 'sedation'], newPatientOffer: 'Complimentary smile consultation.', postsPerWeek: 5, positioning: 'High-end cosmetic and implant work with the newest technology.', source: 'sample' },
  { id: 'c3', name: 'SmileNow Dental (chain)', website: 'https://smilenow.example', distanceMiles: 2.1, rating: 4.1, reviewCount: 1240, services: ['cleaning', 'kids', 'crowns', 'emergency', 'extractions', 'dentures', 'rootcanal', 'aligners'],
    features: ['online-booking', 'text-reminders', 'evenings', 'saturdays', 'membership', 'financing', 'spanish', 'same-day-emergency'], newPatientOffer: '$59 exam and X-rays.', postsPerWeek: 7, positioning: 'Low price and long hours. Reviews mention waits and a different dentist each visit.', source: 'sample' },
  { id: 'c4', name: 'Hilltop Pediatric Dentistry', website: 'https://hilltopkids.example', distanceMiles: 1.9, rating: 4.9, reviewCount: 392, services: ['kids', 'cleaning', 'sedation', 'emergency'],
    features: ['online-booking', 'text-reminders', 'spanish', 'sedation'], newPatientOffer: 'Free first visit for children under 2.', postsPerWeek: 3, positioning: 'Children only. A referral partner as much as a competitor.', source: 'sample' },
  { id: 'c5', name: 'Dr. Alan Brooks, DDS', website: '', distanceMiles: 0.5, rating: 4.6, reviewCount: 61, services: ['cleaning', 'crowns', 'dentures', 'extractions', 'rootcanal', 'perio'],
    features: [], newPatientOffer: '', postsPerWeek: 0, positioning: 'Long-established solo practice with loyal older patients and no online presence.', source: 'sample' },
];

/** sample local interest by service. Replaced by live research when an AI model is connected. */
export const SAMPLE_DEMAND: DemandSignal[] = [
  { service: 'aligners', interest: 82, trendPct: 21, source: 'sample' }, { service: 'implants', interest: 76, trendPct: 14, source: 'sample' },
  { service: 'emergency', interest: 88, trendPct: 6, source: 'sample' }, { service: 'whitening', interest: 71, trendPct: 9, source: 'sample' },
  { service: 'kids', interest: 64, trendPct: 4, source: 'sample' }, { service: 'sedation', interest: 52, trendPct: 18, source: 'sample' },
  { service: 'veneers', interest: 47, trendPct: 12, source: 'sample' }, { service: 'sameday', interest: 44, trendPct: 25, source: 'sample' },
  { service: 'sleep', interest: 38, trendPct: 31, source: 'sample' }, { service: 'cleaning', interest: 93, trendPct: 2, source: 'sample' },
  { service: 'crowns', interest: 58, trendPct: 1, source: 'sample' }, { service: 'nightguard', interest: 41, trendPct: 16, source: 'sample' },
  { service: 'dentures', interest: 33, trendPct: -3, source: 'sample' }, { service: 'perio', interest: 36, trendPct: 5, source: 'sample' },
  { service: 'rootcanal', interest: 49, trendPct: 0, source: 'sample' }, { service: 'extractions', interest: 55, trendPct: 3, source: 'sample' },
];

/** sample events dated from today, so the calendar is never empty on first run */
export function sampleEvents(today = new Date()): LocalEvent[] {
  const at = (n: number) => daysAgo(today, -n);
  const y = today.getUTCFullYear(), feb = Date.UTC(today.getUTCMonth() >= 1 ? y + 1 : y, 1, 1);
  const toFeb = Math.round((feb - Date.UTC(y, today.getUTCMonth(), today.getUTCDate())) / 864e5);
  const ev = (id: string, name: string, start: number, len: number, kind: string, where: string, why: string, idea: string): LocalEvent =>
    ({ id, name, start: at(start), end: at(start + len), kind, where, why, idea, url: '', status: 'watching', source: 'sample', postIds: [] });
  return [
    ev('e1', 'Cedar Grove Winter Market', 9, 1, 'festival', 'Town square', 'Several thousand local families over a weekend, most of them within three miles of the practice.', 'Share a booth: toothbrush kits for kids, a prize wheel and a sign-up sheet for new patient visits.'),
    ev('e2', 'Elementary school health fair', 23, 0, 'school', 'Cedar Grove Elementary', 'Parents choosing a dentist for their children are the highest-value new patients: they bring the whole family.', 'Offer a free "tooth talk" for a class and send every child home with a brushing chart with your name on it.'),
    ev('e3', 'Chamber of Commerce mixer', 30, 0, 'business', 'Community centre', 'Local employers decide where their staff hear about benefits and wellness.', 'Bring a one-page offer for employers: a lunch-and-learn and a staff welcome rate.'),
    ev('e4', 'Cedar Grove 5K fun run', 44, 0, 'sports', 'Riverside Park', 'Active adults aged 25 to 50, the group most interested in whitening and clear aligners.', 'Sponsor the water table and hand out custom mouthguard vouchers for youth sports.'),
    ev('e5', "National Children's Dental Health Month", toFeb, 27, 'awareness', 'Everywhere', 'A ready-made reason to talk to schools, daycares and parents all February.', 'Plan four weeks of kids content and one free screening afternoon.'),
  ];
}
