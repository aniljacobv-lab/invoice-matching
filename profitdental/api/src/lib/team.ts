// Team and pay: what each role is paid, whether the practice is ready to hire, how associates
// are usually paid, and a job post to start from.
//
// National medians are from the U.S. Bureau of Labor Statistics Occupational Outlook Handbook,
// May 2024. Roles with no verified national figure carry none: the app says so and points to
// live local research instead of guessing.
import type { Practice, RevenueMetrics } from '../types.js';

export interface PayBenchmark { role: string; title: string; median: number | null; hourly: number | null; low: number | null; high: number | null; source: string; note: string }
const COL: Record<Practice['costOfLiving'], { factor: number; label: string }> = { lower: { factor: 0.92, label: 'a lower-cost area' }, average: { factor: 1, label: 'an average-cost area' }, higher: { factor: 1.12, label: 'a higher-cost area' } };
const BLS = 'U.S. Bureau of Labor Statistics, Occupational Outlook Handbook, median pay May 2024';
const NATIONAL: { role: string; title: string; median: number | null; note: string }[] = [
  { role: 'associate', title: 'Associate dentist', median: 179210, note: 'Median for all dentists. Associates are usually paid a share of what they produce or collect rather than a salary: see below.' },
  { role: 'hygienist', title: 'Dental hygienist', median: 94260, note: 'Hygienists are in short supply in most areas. Expect to pay above the median for experience or for a four-day week.' },
  { role: 'assistant', title: 'Dental assistant', median: 47300, note: 'Certified and expanded-function assistants command more.' },
  { role: 'front-desk', title: 'Front desk / patient coordinator', median: null, note: 'No verified national figure is loaded for dental front-desk roles.' },
  { role: 'office-manager', title: 'Office manager', median: null, note: 'No verified national figure is loaded for dental office managers. Pay varies widely with practice size.' },
];
/** pay by role, with the national median nudged for the practice's cost of living */
export function payBenchmarks(practice: Practice): { rows: PayBenchmark[]; adjustment: string } {
  const c = COL[practice.costOfLiving];
  const rows = NATIONAL.map((n): PayBenchmark => {
    if (n.median == null) return { role: n.role, title: n.title, median: null, hourly: null, low: null, high: null, source: '', note: n.note + ' Use "Research local pay" for current postings near you.' };
    const median = Math.round((n.median * c.factor) / 100) * 100;
    return { role: n.role, title: n.title, median, hourly: Math.round((median / 2080) * 100) / 100, low: Math.round((median * 0.85) / 100) * 100, high: Math.round((median * 1.2) / 100) * 100, source: BLS, note: n.note };
  });
  return { rows, adjustment: `National median${c.factor === 1 ? '' : ` adjusted ${c.factor > 1 ? '+' : ''}${Math.round((c.factor - 1) * 100)}%`} for ${c.label}. The range shown (15% below to 20% above) is a planning band, not a published figure. Local postings are the real test.` };
}

export const ASSOCIATE_MODELS = [
  { name: 'Share of collections', how: 'The associate is paid a percentage of the money actually collected for their work. Commonly quoted between 28% and 35%.', good: 'Simple, and you only pay for money that arrives.', watch: 'Agree in writing who pays lab fees and what happens to money collected after they leave.' },
  { name: 'Share of production', how: 'A percentage of what they bill, whether or not it is collected. Usually a few points lower than a collections rate.', good: 'Easy for the associate to track.', watch: 'You carry the risk of unpaid bills and insurance write-offs.' },
  { name: 'Daily guarantee, then a share', how: 'A guaranteed daily rate for the first three to six months while they build a schedule, then the higher of the guarantee or their percentage.', good: 'Attracts good candidates to a practice that cannot fill their chair on day one.', watch: 'Set a date when the guarantee ends.' },
  { name: 'Salary', how: 'A fixed annual salary, sometimes with a bonus above a production target.', good: 'Predictable for both sides. Common in group practices.', watch: 'No built-in reward for being productive.' },
];

export interface Readiness { role: string; title: string; verdict: 'hire now' | 'plan for it' | 'not yet'; headline: string; reasons: string[] }
/** is the practice ready to hire? Rules of thumb over its own numbers, each one shown. */
/** what the appointment book says about a chair (lib/plan.ts): when it is given, it decides, and the rules of thumb only explain */
export interface ChairCheck { verdict: 'add' | 'soon' | 'fill first'; line: string }
const FROM_BOOK: Record<ChairCheck['verdict'], Readiness['verdict']> = { add: 'hire now', soon: 'plan for it', 'fill first': 'not yet' };
export function hiringReadiness(practice: Practice, m: RevenueMetrics, overdueRecalls: number, book: { hygiene?: ChairCheck; doctor?: ChairCheck } = {}): Readiness[] {
  const perDentist = Math.round(m.activePatients / Math.max(1, practice.dentists));
  const hygVisitsNeeded = m.activePatients * 2, hygCapacity = Math.max(1, practice.hygienists) * 8 * 190;
  const hygUse = Math.round((hygVisitsNeeded / hygCapacity) * 100);
  const wait = practice.nextNewPatientSlotDays;
  const out: Readiness[] = [];
  const hygVerdict: Readiness['verdict'] = book.hygiene ? FROM_BOOK[book.hygiene.verdict] : hygUse >= 95 || (hygUse >= 80 && overdueRecalls >= 40) ? 'hire now' : hygUse >= 75 ? 'plan for it' : 'not yet';
  out.push({ role: 'hygienist', title: 'Another hygienist', verdict: hygVerdict, headline: hygVerdict === 'hire now' ? 'Your hygiene chairs are full and patients are slipping overdue.' : hygVerdict === 'plan for it' ? 'Hygiene is getting tight. Start looking before it is urgent.' : 'You have hygiene time to fill first.',
    reasons: [...(book.hygiene ? [book.hygiene.line] : []), `${m.activePatients.toLocaleString('en-US')} active patients need about ${hygVisitsNeeded.toLocaleString('en-US')} cleanings a year.`, ...(book.hygiene ? [] : [`${practice.hygienists} hygienist${practice.hygienists === 1 ? '' : 's'} can do about ${hygCapacity.toLocaleString('en-US')} (8 patients a day, 190 days). That is ${hygUse}% full.`]), `${overdueRecalls} patients are overdue for a cleaning right now.`] });
  const assocVerdict: Readiness['verdict'] = book.doctor ? FROM_BOOK[book.doctor.verdict] : perDentist >= 1800 || wait >= 21 ? 'hire now' : perDentist >= 1400 || wait >= 14 ? 'plan for it' : 'not yet';
  out.push({ role: 'associate', title: 'An associate dentist', verdict: assocVerdict, headline: assocVerdict === 'hire now' ? 'You have more patients than one dentist can see well.' : assocVerdict === 'plan for it' ? 'You are approaching the point where an associate pays for themselves.' : 'Grow the patient base first. An associate needs patients waiting on day one.',
    reasons: [...(book.doctor ? [book.doctor.line] : []), `${perDentist.toLocaleString('en-US')} active patients per dentist. A common rule of thumb is that one full-time dentist looks after 1,500 to 2,000.`, `A new patient waits ${wait} days for a first visit. Beyond two weeks, people book elsewhere.`, `${m.newPatients90} new patients in the last 90 days.`] });
  const admin: Readiness['verdict'] = m.acceptancePct < 55 || m.recallCurrentPct < 70 ? 'plan for it' : 'not yet';
  out.push({ role: 'front-desk', title: 'A treatment or patient coordinator', verdict: admin, headline: admin === 'plan for it' ? 'Follow-up is where money is being left. A coordinator pays for themselves in booked treatment.' : 'Your follow-up numbers are healthy.',
    reasons: [`${m.acceptancePct}% of recommended treatment is accepted.`, `${m.recallCurrentPct}% of active patients are current on cleanings.`, 'A coordinator’s whole job is the follow-up calls on the Patients page.'] });
  return out.sort((a, b) => ['hire now', 'plan for it', 'not yet'].indexOf(a.verdict) - ['hire now', 'plan for it', 'not yet'].indexOf(b.verdict));
}

const DUTIES: Record<string, { summary: string; does: string[]; needs: string[]; ask: string[] }> = {
  associate: { summary: 'join our team and grow with a practice that has more patients than one dentist can see', does: ['Provide comprehensive general dentistry to patients of all ages', 'Present treatment plans clearly and kindly', 'Work alongside our hygiene team on shared patients'], needs: ['DDS or DMD and an active state licence', 'Warm chairside manner', 'New graduates welcome: mentoring is part of the job'],
    ask: ['Tell me about a treatment plan a patient hesitated over. How did you handle it?', 'Which procedures do you love, and which would you rather refer?', 'How do you like to be mentored, and how often?', 'What does a great day in practice look like for you?', 'Where do you want to be in three years: associate, partner, owner?'] },
  hygienist: { summary: 'care for patients who already love coming here', does: ['Cleanings, gum assessments and X-rays', 'Teach patients to care for their teeth at home', 'Spot and discuss treatment needs with the dentist'], needs: ['Active state hygiene licence', 'Gentle touch and a talent for explaining', 'Local anaesthesia permit a plus'],
    ask: ['How do you talk to a patient who has not flossed in years?', 'How do you bring up treatment you think the dentist should look at?', 'What do you do when you are running 15 minutes behind?', 'What makes you stay at a practice?', 'Which schedule would be ideal for you?'] },
  assistant: { summary: 'be the calm, capable right hand of our dentist', does: ['Chairside assisting for general dentistry', 'Sterilisation and room turnover', 'X-rays, impressions and digital scans'], needs: ['Dental assisting certificate or equivalent experience', 'X-ray certification as required by the state', 'Kindness with nervous patients'],
    ask: ['Walk me through how you set up for a crown preparation.', 'A patient is anxious and the dentist is running late. What do you do?', 'What have you done to make a dentist’s day run smoother?', 'Which software and scanners have you used?', 'What would you like to learn next?'] },
  'front-desk': { summary: 'be the first voice and the first smile our patients meet', does: ['Answer phones and schedule appointments', 'Verify insurance and explain costs plainly', 'Follow up on unbooked treatment and overdue cleanings'], needs: ['Front-office experience, ideally dental or medical', 'A warm phone manner', 'Comfort with practice software'],
    ask: ['A new patient calls asking only "how much is a cleaning?" What do you say?', 'How do you ask for payment without it feeling awkward?', 'Tell me about a time you turned an upset patient around.', 'How do you keep track of follow-up calls?', 'What does a full schedule mean to you?'] },
  'office-manager': { summary: 'run the business side of a busy, friendly practice', does: ['Lead the front-office team and the daily schedule', 'Own collections, insurance and the monthly numbers', 'Hire, train and look after the team'], needs: ['Dental office management experience', 'Confidence with numbers and people', 'Knowledge of HIPAA and OSHA basics'],
    ask: ['Which three numbers do you look at every morning?', 'How have you handled a team member who was not working out?', 'What would you change in your first 90 days?', 'How do you bring down accounts receivable?', 'Tell me about a system you built that is still running.'] },
};
/** a job post to start from, with the pay line filled where a benchmark exists */
export function jobPost(practice: Practice, role: string): { title: string; body: string; questions: string[]; payNote: string } {
  const d = DUTIES[role] ?? DUTIES.assistant!; const b = payBenchmarks(practice).rows.find((r) => r.role === role);
  const title = b?.title ?? 'Team member';
  const pay = b?.low && b.high ? (role === 'associate' ? 'Compensation: a share of collections with a daily guarantee while you build your schedule. Details at interview.' : `Pay: $${b.low.toLocaleString('en-US')} to $${b.high.toLocaleString('en-US')} a year, depending on experience.`) : 'Pay: [add your range]. Many states now require a pay range in job postings.';
  const body = `${title} at ${practice.name}, ${practice.city}, ${practice.state}\n\n${practice.name} is a ${practice.rating.toFixed(1)}-star practice in ${practice.city}. ${practice.tagline}. We are looking for someone to ${d.summary}.\n\nWhat you will do\n${d.does.map((x) => '• ' + x).join('\n')}\n\nWhat we are looking for\n${d.needs.map((x) => '• ' + x).join('\n')}\n\nWhat we offer\n• ${pay}\n• [Benefits: health, retirement, paid time off, uniform allowance]\n• [Schedule: days and hours]\n• A kind team, modern equipment and a doctor who teaches\n\nTo apply, send your CV to [email] or call ${practice.phone}.\n\n${practice.name} is an equal opportunity employer.`;
  return { title, body, questions: d.ask, payNote: b?.source ? `${b.source}. ${payBenchmarks(practice).adjustment}` : (b?.note ?? '') };
}
