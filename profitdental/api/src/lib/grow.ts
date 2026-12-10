// Growth beyond the chair: ways to reach the whole neighbourhood at once, who to partner with,
// and a local marketing tip for every day of the year. Plain playbooks a front desk can run.
import type { Practice, Competitor, Kind, PrintFormat } from '../types.js';
import { fill } from './templates.js';

export interface Playbook { key: string; name: string; plain: string; cost: '$' | '$$' | '$$$'; effort: 'low' | 'medium' | 'high'; speed: string; bestFor: string; steps: string[]; measure: string; make?: { kind: Kind; topicKey: string; format?: PrintFormat; label: string } }
export const PLAYBOOKS: Playbook[] = [
  { key: 'eddm', name: 'Postcards to every home nearby', plain: 'The post office delivers your postcard to every address on the mail routes you choose. No mailing list needed.', cost: '$$', effort: 'low', speed: 'Calls start within a week of delivery',
    bestFor: 'New-patient growth within two or three miles', steps: ['Pick the routes closest to the practice with the most families (the USPS Every Door Direct Mail tool shows households per route).', 'Lead with one clear offer and one phone number.', 'Mail the same routes three times, four weeks apart. One mailing is rarely enough.', 'Put a tracking phone number or a "mention this card" line on it.'],
    measure: 'New patients who mention the card ÷ total cost of the three mailings.', make: { kind: 'print', topicKey: 'new-patient', format: 'postcard', label: 'Make the postcard' } },
  { key: 'reviews', name: 'A 30-day review drive', plain: 'Ask every happy patient for a Google review for one month, the same way, every time.', cost: '$', effort: 'low', speed: 'Higher in local search within weeks',
    bestFor: 'Showing up when people search "dentist near me"', steps: ['Print a small card with a QR code to your Google review page.', 'The person at checkout asks: "Would you mind sharing that in a review? It really helps us."', 'Text the link within an hour of the visit.', 'Reply to every review, good or bad, within two days. Never confirm someone is a patient in a reply.'],
    measure: 'New reviews this month, and calls from your Google profile.', make: { kind: 'print', topicKey: 'review-spotlight', format: 'referral', label: 'Make the review card' } },
  { key: 'google-posts', name: 'A weekly post on your Google profile', plain: 'Your Google Business Profile is the first thing most new patients see. A fresh post each week keeps it alive.', cost: '$', effort: 'low', speed: 'Steady, builds over months',
    bestFor: 'Free visibility in Google Maps', steps: ['Post one offer, tip or team photo every week.', 'Add real photos of the office and team. Profiles with photos get more calls.', 'Keep hours, holiday hours and services exactly right.', 'Turn on booking and messaging.'],
    measure: 'Calls, direction requests and website clicks in your profile’s performance report.', make: { kind: 'social', topicKey: 'new-patient', label: 'Write this week’s post' } },
  { key: 'movers', name: 'A welcome for new neighbours', plain: 'People who just moved need a new dentist and have not picked one yet.', cost: '$$', effort: 'medium', speed: 'One to two months',
    bestFor: 'Areas with new housing or lots of rentals', steps: ['Buy a new-mover list for your zip codes each month, or partner with a local estate agent.', 'Send a warm welcome card with a first-visit offer.', 'Leave door hangers at new apartment communities (ask the manager first).'],
    measure: 'New patients from the offer code ÷ cost.', make: { kind: 'print', topicKey: 'new-patient', format: 'doorhanger', label: 'Make the door hanger' } },
  { key: 'schools', name: 'A school and daycare programme', plain: 'A 20-minute "tooth talk" for a class puts your name in front of every parent in the school.', cost: '$', effort: 'medium', speed: 'Builds each school term',
    bestFor: 'Family practices', steps: ['Offer the school nurse or a teacher a free classroom visit.', 'Bring a big toothbrush, a puppet and a brushing chart with your name on it for every child.', 'Send home a parent letter with a family welcome offer.', 'Repeat every February for Children’s Dental Health Month.'],
    measure: 'New families who mention the school.', make: { kind: 'print', topicKey: 'kids-first-visit', format: 'flyer', label: 'Make the parent flyer' } },
  { key: 'employers', name: 'Lunch-and-learns for local employers', plain: 'Bring lunch and a 15-minute talk to a local workplace, and leave with their staff as patients.', cost: '$$', effort: 'medium', speed: 'Two to three months',
    bestFor: 'Practices near offices, schools or hospitals', steps: ['List the ten largest employers within two miles.', 'Offer HR a free talk: "Getting the most from your dental benefits".', 'Bring a staff welcome rate and a way to book on the spot.'],
    measure: 'New patients by employer.', make: { kind: 'print', topicKey: 'benefits-expiring', format: 'flyer', label: 'Make the handout' } },
  { key: 'referrals', name: 'A patient referral programme', plain: 'Your happiest patients already recommend you. Make it easy and say thank you.', cost: '$', effort: 'low', speed: 'Steady',
    bestFor: 'Every practice', steps: ['Hand two referral cards to every patient who compliments the visit.', 'Thank both the referrer and the new patient (check your state’s rules on referral gifts first).', 'Put the monthly referral count on the staff board.'],
    measure: 'New patients who name a referrer.', make: { kind: 'print', topicKey: 'referral', format: 'referral', label: 'Make the referral card' } },
  { key: 'ads', name: 'Local social media adverts', plain: 'Paid posts shown only to people within a few miles of your door.', cost: '$$', effort: 'medium', speed: 'Days',
    bestFor: 'Promoting one service: aligners, implants, whitening', steps: ['Pick one service and one offer.', 'Target a three to five mile radius, and the age group that buys it.', 'Send people to a page with a single button: book a consult.', 'Run it for four weeks before judging it.'],
    measure: 'Consults booked ÷ advert spend.', make: { kind: 'video', topicKey: 'aligners', label: 'Make the advert video' } },
  { key: 'openhouse', name: 'An open house or free screening day', plain: 'One afternoon when anyone can walk in, meet the team and get a quick look.', cost: '$$', effort: 'high', speed: 'One-off spike',
    bestFor: 'New practices, new locations or a new service', steps: ['Pick a Saturday and promote it for three weeks.', 'Partner with a neighbouring business for refreshments.', 'Book every visitor a proper first visit before they leave.'],
    measure: 'First visits booked on the day.', make: { kind: 'social', topicKey: 'community-event', label: 'Announce it' } },
  { key: 'reactivation', name: 'A "we miss you" campaign', plain: 'A warm note to every patient who has not been in for 18 months.', cost: '$', effort: 'low', speed: 'Days',
    bestFor: 'Filling the hygiene schedule', steps: ['Open the Patients page and start with the "drifted away" list.', 'Send the email, then a text a week later.', 'Call the ones with treatment outstanding.'],
    measure: 'Patients rebooked ÷ patients contacted.' },
];

export interface Partner { key: string; who: string; why: string; give: string; get: string; firstStep: string; fit: 'strong' | 'good'; near?: string }
/** who to work with, weighted by what this practice does not do itself */
export function partners(practice: Practice, competitors: Competitor[]): Partner[] {
  const lacks = (k: string) => !practice.services.includes(k);
  const kidsOnly = competitors.find((c) => c.services.length <= 4 && c.services.includes('kids'));
  const list: Partner[] = [
    { key: 'orthodontist', who: 'An orthodontist', why: lacks('aligners') ? 'You do not offer aligners or braces, so every patient who asks is leaving with no plan.' : 'Complex cases still need a specialist, and they need a general dentist to send patients back to.', give: 'Your referrals for braces and complex bites.', get: 'Their patients need cleanings and fillings during and after treatment.', firstStep: 'Invite them for coffee and agree how you will hand patients back and forth.', fit: lacks('aligners') ? 'strong' : 'good' },
    { key: 'oral-surgeon', who: 'An oral surgeon or periodontist', why: lacks('implants') ? 'You do not place implants. A surgeon places them, and you restore the crown and keep the patient.' : 'For the cases beyond what you want to take on.', give: 'Surgical referrals: implants, wisdom teeth, grafts.', get: 'The restorative work, and patients who arrive without a general dentist.', firstStep: 'Ask to observe a morning of surgery, then agree a shared treatment-plan form.', fit: lacks('implants') ? 'strong' : 'good' },
    { key: 'pediatric', who: 'A children’s dentist', why: 'They see only children. Every parent in their waiting room needs a dentist too.', give: 'Children who need a specialist or sedation.', get: 'The parents, and teenagers who age out of their practice.', firstStep: kidsOnly ? `${kidsOnly.name} is ${kidsOnly.distanceMiles} miles away. Introduce yourself this month.` : 'Find the nearest one and introduce yourself.', fit: 'strong', ...(kidsOnly ? { near: kidsOnly.name } : {}) },
    { key: 'study-club', who: 'Two or three other general dentists', why: 'Dentists a few miles apart are not really competing. Together you can cover each other and buy better.', give: 'Emergency cover when they are away.', get: 'Cover when you are away, shared training days, group prices on supplies, and someone to compare numbers with.', firstStep: 'Start a quarterly dinner. Agree an emergency-cover rota first: it pays off immediately.', fit: 'strong' },
    { key: 'physicians', who: 'Paediatricians and family doctors', why: 'Doctors are asked "who is a good dentist?" every week and rarely have an answer.', give: 'Referrals back for medical concerns you spot: blood pressure, sleep, diabetes signs.', get: 'A steady stream of families.', firstStep: 'Drop off referral pads and a short note on when a child should first see a dentist.', fit: 'good' },
    { key: 'sleep', who: 'A sleep doctor or ENT', why: lacks('sleep') ? 'Snoring and sleep apnea appliances are a growing service few dentists offer.' : 'They diagnose, you make the appliance.', give: 'Patients you screen who show signs of sleep apnea.', get: 'Patients who cannot tolerate CPAP and need an oral appliance.', firstStep: 'Ask what they do today with patients who give up on CPAP.', fit: 'good' },
    { key: 'local-business', who: 'Gyms, bridal shops, photographers and salons', why: 'Their customers are getting ready for a moment when a smile matters.', give: 'A shout-out to your patients and a display at your front desk.', get: 'Whitening and aligner patients with a date in mind.', firstStep: 'Offer a shared "wedding-ready smile" or "new year" package and swap flyers.', fit: 'good' },
    { key: 'senior-living', who: 'Senior living communities', why: 'Residents often have no easy way to get to a dentist, and families choose once for years.', give: 'A free denture-care and dry-mouth talk for residents.', get: 'Denture, implant and maintenance patients.', firstStep: 'Call the activities director and offer a 30-minute talk.', fit: practice.services.includes('dentures') ? 'strong' : 'good' },
    { key: 'realtors', who: 'Estate agents and apartment managers', why: 'They meet every new neighbour before you do.', give: 'Referrals to buyers and sellers among your patients.', get: 'Your card in every welcome packet.', firstStep: 'Offer a welcome-to-the-neighbourhood gift card they can hand out.', fit: 'good' },
  ];
  return list.sort((a, b) => Number(b.fit === 'strong') - Number(a.fit === 'strong'));
}
/** a first letter to a possible partner, from the practice's own details */
export function outreachLetter(practice: Practice, partner: Partner, toName: string): string {
  return fill(`Subject: A neighbourly hello from {name}\n\nDear ${toName || 'neighbour'},\n\nI am {doctor} at {name}, just down the road in {city}. I am writing because I think our patients would benefit from us knowing each other.\n\n${partner.why}\n\nWhat I can offer: ${partner.give.replace(/^Your /, 'My ').replace(/\.$/, '')}. What I would hope for in return: ${partner.get.charAt(0).toLowerCase()}${partner.get.slice(1)}\n\nCould I bring coffee by one morning next week? My direct line is {phone}.\n\nWith best wishes,\n{doctor}\n{name}\n{phone}`, practice);
}

/* ── the local marketing tip of the day ───────────────────────────────────── */
interface Tip { text: string; months?: number[] }
const TIPS: Tip[] = [
  { text: 'Answer the phone within three rings today. Most new patients who reach voicemail call the next dentist on the list.' },
  { text: 'Search "dentist near me" on your own phone from the car park. What a new patient sees there is your real front door.' },
  { text: 'Ask the next three happy patients for a Google review before they leave. Hand them the QR card.' },
  { text: 'Add one new photo of the team to your Google Business Profile. Real faces outperform stock photos.' },
  { text: 'Check that your hours are right on Google, Facebook and your website. Wrong hours cost more new patients than bad reviews.' },
  { text: 'Reply to your three most recent reviews. A thank-you shows everyone reading that you listen.' },
  { text: 'Walk next door and introduce yourself to one neighbouring business. Swap a stack of cards.' },
  { text: 'Text yesterday’s new patients a thank-you. It takes a minute and they tell their friends.' },
  { text: 'Look at tomorrow’s schedule: who is due for X-rays, whitening or a night guard check? Flag it on the chart tonight.' },
  { text: 'Put your phone number in large type at the top of your website. People search for it more than anything else.' },
  { text: 'Post a 15-second video of your hygienist showing how to floss properly. Simple how-tos are the most shared dental content.' },
  { text: 'Call five patients with unbooked treatment before lunch. A personal call beats any reminder letter.' },
  { text: 'Join your neighbourhood’s Facebook group or Nextdoor as the practice and answer one question helpfully, without selling.' },
  { text: 'Ask each new patient "how did you hear about us?" and write it down. In a month you will know where to spend.' },
  { text: 'Offer to sponsor a local youth team’s mouthguards. Your name on every bag at every game.', months: [2, 3, 8, 9] },
  { text: 'Benefits reset on January 1. Text every insured patient with unfinished treatment this week.', months: [10, 11, 12] },
  { text: 'Parents are booking back-to-school checkups now. Post your open summer times.', months: [6, 7, 8] },
  { text: 'February is Children’s Dental Health Month. Offer a classroom visit to your nearest school.', months: [1, 2] },
  { text: 'People make health resolutions in January. Promote "new year, healthy smile" to patients who drifted away.', months: [12, 1] },
  { text: 'Wedding and graduation season is coming. Promote whitening six weeks ahead.', months: [3, 4, 5] },
  { text: 'Post your holiday hours and your emergency number everywhere today.', months: [11, 12] },
  { text: 'Leave ten flyers at the nearest coffee shop, gym or community board.' },
  { text: 'Record a 30-second welcome from the doctor for your website. Nervous patients choose the dentist they have already "met".' },
  { text: 'Check how long a new patient waits for a first appointment. More than two weeks and you are losing people to the practice down the road.' },
  { text: 'Send a handwritten thank-you to the patient who referred the most friends this year.' },
  { text: 'Make sure every service you offer is listed on your Google profile. Patients search by treatment, not by "dentist".' },
  { text: 'Ask your team for one patient story from this week that made them proud, and (with permission) share it.' },
  { text: 'Offer the school nurse a box of toothbrushes with your sticker on them.' },
  { text: 'Look at one competitor’s website for five minutes. What do they make easy that you make hard?' },
  { text: 'Put a small "We welcome new patients" sign in the window. Passers-by often assume a busy practice is full.' },
];
export function tipOfDay(practice: Practice, date = new Date()): { text: string; seasonal: boolean } {
  const month = date.getUTCMonth() + 1; const day = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5);
  const seasonal = TIPS.filter((t) => t.months?.includes(month)); const general = TIPS.filter((t) => !t.months);
  // every third day is a seasonal tip when the month has one
  const useSeasonal = seasonal.length > 0 && day % 3 === 0;
  const pool = useSeasonal ? seasonal : general;
  return { text: pool[day % pool.length]!.text.replace(/your neighbourhood/g, practice.city), seasonal: useSeasonal };
}
