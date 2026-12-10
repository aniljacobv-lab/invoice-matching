// Shared shapes for ProfitDental. The web app mirrors these in web/src/lib/api.ts.

export type ISODate = string; // YYYY-MM-DD

/* ── the practice ─────────────────────────────────────────────────────────── */
export interface Practice {
  name: string;
  doctor: string;
  city: string;
  state: string;
  phone: string;
  website: string;
  bookingUrl: string;
  tagline: string;
  brandColor: string;
  accentColor: string;
  dentists: number;
  hygienists: number;
  operatories: number;
  /** how many days until the next open new-patient slot */
  nextNewPatientSlotDays: number;
  costOfLiving: 'lower' | 'average' | 'higher';
  services: string[];   // service keys from lib/services.ts
  features: string[];   // feature keys from lib/services.ts
  rating: number;
  reviewCount: number;
  newPatientOffer: string;
  /** when the chairs are staffed, per person per week; the Profit Plan uses a starting point until this is set (lib/plan.ts) */
  schedule?: { doctorDays: number; hygieneDays: number; hoursPerDay: number };
  /** the practice's own chair time and lab-and-supply cost for a kind of work, where it differs from the starting point */
  economics?: Record<string, { minutes?: number; costPct?: number }>;
  /** how the practice's agents work for this dentist: the stage of each seat, the priorities, the limits (lib/agents.ts) */
  agents?: { stages?: Record<string, 'shadow' | 'prepare' | 'recommend' | 'delegated' | 'exceptions'>; priorities?: ('doctor-chair' | 'hygiene-chair' | 'spare-room' | 'new-patients' | 'retention' | 'reputation' | 'content' | 'team' | 'supplies')[]; note?: string; floor?: number; limit?: number };
  /** the rooms' machines and the supply shelf (lib/floor.ts); the built-in sample floor is used until this is set */
  floor?: Floor;
  /** where the patient book last came from, when it came from the practice's own software (lib/pms.ts) */
  pms?: { system: 'opendental' | 'dentrix' | 'ascend' | 'other'; via: 'api' | 'bridge' | 'exports'; at: string; counts: Record<string, number>; skipped: Record<string, number>; notes: string[] };
  /** true while the practice is still running on the built-in sample data */
  sample: boolean;
}

/* ── the floor: machines and supplies ─────────────────────────────────────── */
export type RoomKind = 'front' | 'doctor' | 'hygiene' | 'spare' | 'imaging' | 'lab' | 'steri';
export interface Machine {
  id: string; name: string; room: RoomKind;
  /** the kinds of work that need it (keys of WORK in lib/plan.ts), or 'all' */
  uses: string[];
  /** months between services; 0 for none */
  serviceEveryMonths: number; lastService?: ISODate; status: 'working' | 'down'; note?: string;
}
export interface SupplyItem {
  id: string; name: string; where: RoomKind; unit: string;
  onHand: number;
  /** the least the shelf should hold */
  par: number;
  packSize: number; packCost: number; supplier: string;
  /** days from ordering to arriving */
  leadDays: number;
  /** units used on every visit, whatever the work (gloves, masks) */
  perVisit: number;
  /** units used each time a kind of work is done (keys of WORK in lib/plan.ts) */
  uses: Record<string, number>;
  /** made for each patient by a lab: nothing is kept on the shelf */
  madeToOrder?: boolean;
  onOrder?: { qty: number; due: ISODate; orderedOn: ISODate };
}
export interface Floor { machines: Machine[]; supplies: SupplyItem[]; sample?: boolean }

/* ── patients and their history (never sent to an AI model) ───────────────── */
export interface Patient {
  id: string;
  firstName: string;
  lastName: string;
  dob: ISODate;
  phone: string;
  email: string;
  insurance: string | null;
  /** annual maximum and what is left of it this benefit year, when insured */
  benefitMax?: number;
  benefitRemaining?: number;
  memberPlan: boolean;
  doNotContact?: boolean;
}
export interface Visit { patientId: string; date: ISODate; codes: { code: string; fee: number }[] }
export interface PlanItem { id: string; patientId: string; code: string; fee: number; proposedOn: ISODate; status: 'proposed' | 'scheduled' | 'completed' | 'declined' }
export interface Appointment { patientId: string; date: ISODate; type: string }
export interface PatientBook { patients: Patient[]; visits: Visit[]; plans: PlanItem[]; appointments: Appointment[] }

/* ── revenue ──────────────────────────────────────────────────────────────── */
export interface OutreachTarget {
  patientId: string;
  name: string;
  reason: string;
  value: number;
  channel: 'text' | 'email';
  message: string;
  contacted: boolean;
}
export interface Opportunity {
  key: string;
  title: string;
  plain: string;          // one sentence a dentist reads in two seconds
  patients: number;
  potential: number;      // the dollars on the table before any assumption
  expected: number;       // potential × the stated conversion assumption
  assumption: string;
  effort: 'low' | 'medium' | 'high';
  action: string;
  targets: OutreachTarget[];
}
export interface RevenueMetrics {
  activePatients: number;
  seenLast12: number;
  production12: number;
  revenuePerPatient: number;
  recallCurrentPct: number;
  acceptancePct: number;
  newPatients90: number;
  topProcedures: { code: string; name: string; count: number; revenue: number }[];
}

/* ── content ──────────────────────────────────────────────────────────────── */
export type Kind = 'social' | 'newsletter' | 'video' | 'print';
export type Stage = 'idea' | 'draft' | 'ready' | 'posted';
export type ChannelKey = 'facebook' | 'instagram' | 'google' | 'tiktok' | 'nextdoor' | 'linkedin' | 'x' | 'youtube';
export type PrintFormat = 'postcard' | 'flyer' | 'doorhanger' | 'referral';

export interface SocialBody { variants: Partial<Record<ChannelKey, { text: string; hashtags: string[] }>>; imageHeadline: string; imageSub: string }
export interface NewsletterBody { subject: string; preheader: string; html: string }
export interface VideoScene { seconds: number; text: string; sub: string; voiceover: string }
export interface VideoBody { scenes: VideoScene[]; caption: string; hashtags: string[] }
export interface PrintBody { format: PrintFormat; headline: string; sub: string; bullets: string[]; offer: string; cta: string; finePrint: string }

export interface Piece {
  id: string;
  kind: Kind;
  stage: Stage;
  title: string;
  topic: string;
  pillar: string;
  by: 'template' | 'ai';
  createdAt: string;
  scheduledFor?: ISODate;
  postedAt?: string;
  angle?: string;
  eventId?: string;
  social?: SocialBody;
  newsletter?: NewsletterBody;
  video?: VideoBody;
  print?: PrintBody;
  mediaUrl?: string;
  published: { channel: ChannelKey | 'email' | 'print'; at: string; mode: 'direct' | 'manual'; ref?: string }[];
}

/* ── competitors, demand, growth, team ────────────────────────────────────── */
export interface Competitor {
  id: string;
  name: string;
  website: string;
  distanceMiles: number;
  rating: number;
  reviewCount: number;
  services: string[];
  features: string[];
  newPatientOffer: string;
  postsPerWeek: number;
  positioning: string;
  source: 'sample' | 'you' | 'ai-research';
  researchedAt?: string;
  notes?: string;
  sources?: { title: string; url: string }[];
}
export interface DemandSignal {
  service: string;         // service key
  interest: number;        // 0-100 index of local patient interest
  trendPct: number;        // change in interest over the last year
  source: 'sample' | 'ai-research';
  note?: string;
}
export interface LocalEvent {
  id: string;
  name: string;
  start: ISODate;
  end: ISODate;
  kind: string;
  where: string;
  why: string;
  idea: string;
  url: string;
  status: 'watching' | 'attending' | 'sponsoring' | 'hosting' | 'skip';
  source: 'sample' | 'you' | 'ai-research';
  postIds: string[];
}
