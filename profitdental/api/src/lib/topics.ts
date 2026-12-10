// The topic library: what a practice can talk about, written so a piece can be built with no AI
// at all. Each topic carries a hook, three or four plain points and a call to action. Copy is
// educational and makes no promise about results. {name}, {city}, {doctor}, {phone}, {booking}
// and {offer} are filled from the practice profile.

export interface Topic {
  key: string;
  title: string;
  pillar: string;
  service?: string;          // service key this topic sells, if any
  hook: string;
  points: string[];
  cta: string;
  hashtags: string[];
  months?: number[];         // 1-12, when the topic is in season
  needsConsent?: boolean;    // involves a patient's words or photo
}

export const TOPICS: Topic[] = [
  { key: 'benefits-expiring', title: 'Use your dental benefits before they reset', pillar: 'services', months: [10, 11, 12],
    hook: 'Most dental plans reset on January 1, and unused benefits do not roll over.',
    points: ['If you have insurance, you have probably already paid for two cleanings this year.', 'Treatment you have been putting off may cost less before your annual maximum resets.', 'December fills up fast, so the earlier you call the more choice of times you have.'],
    cta: 'Call {phone} or book at {booking} and we will check what you have left.', hashtags: ['dentalbenefits', 'useitorloseit', '{city}dentist'] },
  { key: 'whitening', title: 'A brighter smile, safely', pillar: 'services', service: 'whitening',
    hook: 'Thinking about whitening? Here is what actually makes the difference.',
    points: ['Professional whitening uses a stronger gel than store kits, applied with your gums protected.', 'Results vary with the kind of staining, so we look first and tell you honestly what to expect.', 'A cleaning beforehand helps the whitening work evenly.'],
    cta: 'Ask about whitening at your next visit, or book a quick consult at {booking}.', hashtags: ['teethwhitening', 'brightsmile', '{city}smiles'] },
  { key: 'aligners', title: 'Straighter teeth without braces', pillar: 'services', service: 'aligners',
    hook: 'Clear aligners are not just for teenagers. Most of our aligner patients are adults.',
    points: ['Aligners are clear, removable trays that move teeth a little at a time.', 'You take them out to eat and brush, so there are no food rules.', 'A scan shows whether aligners suit your bite before you commit to anything.'],
    cta: 'Book a no-pressure aligner consult at {booking}.', hashtags: ['clearaligners', 'straightteeth', '{city}dentist'] },
  { key: 'implants', title: 'Replacing a missing tooth', pillar: 'services', service: 'implants',
    hook: 'A missing tooth is more than a gap. The teeth around it start to drift.',
    points: ['An implant replaces the root as well as the tooth, which helps keep the jawbone healthy.', 'It is cared for like a natural tooth: brush, floss, regular checkups.', 'Not everyone is a candidate, and a 3D image answers that question.'],
    cta: 'Call {phone} to talk through your options with {doctor}.', hashtags: ['dentalimplants', 'missingtooth', '{city}dentist'] },
  { key: 'kids-first-visit', title: "Your child's first dental visit", pillar: 'education', service: 'kids', months: [1, 2, 6, 7, 8],
    hook: 'First tooth or first birthday, whichever comes first. That is when the first visit is recommended.',
    points: ['Early visits are short and friendly: a look, a count of teeth and a ride in the chair.', 'We show parents how to brush tiny teeth and what to watch for.', 'Kids who start early tend to be relaxed patients later.'],
    cta: 'Book a happy first visit at {booking}.', hashtags: ['kidsdentist', 'firstdentalvisit', '{city}moms'] },
  { key: 'back-to-school', title: 'Back-to-school checkups', pillar: 'services', service: 'kids', months: [7, 8],
    hook: 'School forms, sports physicals, new shoes. Add a dental checkup to the list.',
    points: ['Summer appointments mean no missed class.', 'Sealants protect the grooves of back teeth, where most childhood cavities start.', 'Ask us about a custom sports mouthguard for the season.'],
    cta: 'Summer times go quickly. Book at {booking}.', hashtags: ['backtoschool', 'kidsdentist', '{city}families'] },
  { key: 'emergency', title: 'Tooth pain cannot wait', pillar: 'services', service: 'emergency',
    hook: 'A toothache at 9 a.m. should not mean waiting until next week.',
    points: ['We hold time every day for dental emergencies.', 'Knocked-out tooth? Keep it moist in milk and call straight away.', 'Swelling in the face or jaw needs to be seen the same day.'],
    cta: 'Save our number now: {phone}.', hashtags: ['emergencydentist', 'toothache', '{city}dentist'] },
  { key: 'anxiety', title: 'Nervous about the dentist? You are not alone', pillar: 'trust', service: 'sedation',
    hook: 'Plenty of people put off the dentist because of nerves. We get it, and we plan for it.',
    points: ['Tell us what worries you and we will go at your pace.', 'You can stop at any time with a raised hand.', 'Ask about comfort options, including sedation where it is appropriate.'],
    cta: 'Start with a conversation. Call {phone}.', hashtags: ['dentalanxiety', 'gentledentist', '{city}dentist'] },
  { key: 'membership', title: 'No insurance? There is a simpler way', pillar: 'services',
    hook: 'No dental insurance does not have to mean no dental care.',
    points: ['Our membership plan covers your checkups and cleanings for one yearly fee.', 'Members save on other treatment too.', 'No claim forms, no waiting periods, no annual maximum.'],
    cta: 'Ask the front desk about the {name} membership plan, or call {phone}.', hashtags: ['noinsurance', 'dentalmembership', '{city}dentist'] },
  { key: 'new-patient', title: 'New here? Welcome', pillar: 'services',
    hook: 'Looking for a dentist in {city}? We would love to meet you.',
    points: ['Your first visit is unhurried: we listen first, then look.', 'You leave with a clear plan and clear costs, with no surprises.', '{offer}'],
    cta: 'Book your first visit at {booking}.', hashtags: ['newpatients', '{city}dentist', 'dentistnearme'] },
  { key: 'night-guard', title: 'Waking up with a sore jaw?', pillar: 'education', service: 'nightguard',
    hook: 'Morning headaches and a tight jaw are often signs of grinding in your sleep.',
    points: ['Grinding wears teeth down and can crack fillings and crowns.', 'A custom night guard cushions your teeth while you sleep.', 'It is made from a scan of your own teeth, so it fits and stays put.'],
    cta: 'Mention it at your next visit or call {phone}.', hashtags: ['teethgrinding', 'nightguard', 'jawpain'] },
  { key: 'gum-health', title: 'Bleeding gums are not normal', pillar: 'education', service: 'perio', months: [2, 9],
    hook: 'A little pink in the sink is easy to ignore. It is worth a look.',
    points: ['Bleeding when you brush is usually the first sign of gum inflammation.', 'Caught early, it can often be turned around with a professional cleaning and good home care.', 'Gum health is linked to overall health, including the heart and blood sugar.'],
    cta: 'Overdue for a cleaning? Book at {booking}.', hashtags: ['gumhealth', 'healthygums', '{city}dentist'] },
  { key: 'holiday-smile', title: 'Holiday treats and your teeth', pillar: 'education', months: [11, 12],
    hook: 'Enjoy the cookies. Here is how to keep your teeth happy through the holidays.',
    points: ['Sticky sweets cling to teeth, so rinse with water after treats.', 'Have sweets with a meal instead of grazing all day.', 'Never open packages or crack nuts with your teeth.'],
    cta: 'From all of us at {name}: happy holidays. Emergencies: {phone}.', hashtags: ['holidaysmile', 'dentaltips', '{city}'] },
  { key: 'meet-team', title: 'Meet the team', pillar: 'team',
    hook: 'The people behind your smile at {name}.',
    points: ['A photo of one team member at work.', 'Three things about them: how long they have been here, what they love about the job, and what they do on weekends.', 'Invite patients to say hello at their next visit.'],
    cta: 'Say hi next time you are in. Book at {booking}.', hashtags: ['meettheteam', '{city}dentist', 'dentalteam'] },
  { key: 'review-spotlight', title: 'A kind word from a patient', pillar: 'trust', needsConsent: true,
    hook: 'Reviews like this make our week.',
    points: ['Quote one sentence from a public review, exactly as written.', 'Thank the patient by first name only, and only with their permission.', 'Say what the team is proud of in that story.'],
    cta: 'Had a good visit? A review helps your neighbours find us.', hashtags: ['patientreview', 'thankyou', '{city}dentist'] },
  { key: 'technology', title: 'No more goopy impressions', pillar: 'trust',
    hook: 'If you remember biting into a tray of putty, good news.',
    points: ['A small wand scans your teeth in a couple of minutes.', 'You see your own teeth in 3D on the screen straight away.', 'The scan is more comfortable and the fit of your crown, aligner or guard is more precise.'],
    cta: 'See it for yourself at your next visit.', hashtags: ['digitaldentistry', 'dentaltech', '{city}dentist'] },
  { key: 'community-event', title: 'Out in the community', pillar: 'community',
    hook: '{name} is proud to be part of {city}.',
    points: ['Where the team will be and when.', 'What you are bringing: toothbrush kits, a prize wheel, free screenings.', 'A thank-you to the organisers by name.'],
    cta: 'Come say hello.', hashtags: ['{city}community', 'localbusiness', '{city}dentist'] },
  { key: 'referral', title: 'Know someone who needs a dentist?', pillar: 'trust',
    hook: 'The nicest compliment we get is when you send a friend.',
    points: ['Most of our new patients come from people like you.', 'We look after your friends and family the way we look after you.', 'As a thank-you, both of you get a little something at their first visit.'],
    cta: 'Share our number: {phone}.', hashtags: ['referafriend', '{city}dentist', 'thankyou'] },
];
export const topicByKey = (k: string) => TOPICS.find((t) => t.key === k) ?? null;
/** topics in season for a month come first, then the rest in library order */
export function topicsForMonth(month: number): Topic[] {
  return [...TOPICS.filter((t) => t.months?.includes(month)), ...TOPICS.filter((t) => !t.months?.includes(month))];
}
