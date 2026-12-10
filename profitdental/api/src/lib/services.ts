// The catalogue ProfitDental reasons about: what a practice can offer, what it can be known for,
// and the procedure codes that show up in patient history.
//
// Fees are illustrative averages used only to size opportunities when the practice's own
// history has no fee for a service. The practice's real fees always win.

export interface Service { key: string; name: string; plain: string; typicalFee: number; category: 'preventive' | 'restorative' | 'cosmetic' | 'ortho' | 'surgical' | 'specialty' }

export const SERVICES: Service[] = [
  { key: 'cleaning', name: 'Cleanings & exams', plain: 'checkups and cleanings', typicalFee: 210, category: 'preventive' },
  { key: 'kids', name: "Children's dentistry", plain: 'dentistry for kids', typicalFee: 180, category: 'preventive' },
  { key: 'whitening', name: 'Teeth whitening', plain: 'whitening', typicalFee: 450, category: 'cosmetic' },
  { key: 'veneers', name: 'Veneers', plain: 'veneers', typicalFee: 1400, category: 'cosmetic' },
  { key: 'aligners', name: 'Clear aligners', plain: 'clear aligners', typicalFee: 4800, category: 'ortho' },
  { key: 'implants', name: 'Dental implants', plain: 'implants', typicalFee: 4200, category: 'surgical' },
  { key: 'crowns', name: 'Crowns', plain: 'crowns', typicalFee: 1350, category: 'restorative' },
  { key: 'sameday', name: 'Same-day crowns', plain: 'crowns in one visit', typicalFee: 1450, category: 'restorative' },
  { key: 'emergency', name: 'Emergency dentistry', plain: 'same-day emergency visits', typicalFee: 320, category: 'restorative' },
  { key: 'rootcanal', name: 'Root canals', plain: 'root canals', typicalFee: 1250, category: 'specialty' },
  { key: 'perio', name: 'Gum care', plain: 'gum treatment', typicalFee: 900, category: 'specialty' },
  { key: 'sedation', name: 'Sedation dentistry', plain: 'sedation for anxious patients', typicalFee: 380, category: 'specialty' },
  { key: 'nightguard', name: 'Night guards', plain: 'night guards for grinding', typicalFee: 520, category: 'restorative' },
  { key: 'sleep', name: 'Sleep apnea appliances', plain: 'snoring and sleep apnea appliances', typicalFee: 2600, category: 'specialty' },
  { key: 'dentures', name: 'Dentures', plain: 'dentures and partials', typicalFee: 1900, category: 'restorative' },
  { key: 'extractions', name: 'Extractions', plain: 'extractions, including wisdom teeth', typicalFee: 310, category: 'surgical' },
];
export const serviceByKey = (k: string) => SERVICES.find((s) => s.key === k);
export const serviceName = (k: string) => serviceByKey(k)?.name ?? k;

/** the conveniences and technology patients compare practices on */
export const FEATURES: { key: string; name: string; plain: string }[] = [
  { key: 'online-booking', name: 'Online booking', plain: 'book online, any time' },
  { key: 'text-reminders', name: 'Text reminders', plain: 'reminders by text' },
  { key: 'evenings', name: 'Evening hours', plain: 'open after work' },
  { key: 'saturdays', name: 'Saturday hours', plain: 'open Saturdays' },
  { key: 'membership', name: 'In-house membership plan', plain: 'a savings plan for patients without insurance' },
  { key: 'financing', name: 'Payment plans', plain: 'monthly payment options' },
  { key: 'digital-scanner', name: 'Digital scanner', plain: 'no messy impressions' },
  { key: '3d-xray', name: '3D imaging', plain: '3D X-rays in the office' },
  { key: 'same-day-emergency', name: 'Same-day emergency slots', plain: 'seen the day you call' },
  { key: 'spanish', name: 'Spanish spoken', plain: 'se habla español' },
  { key: 'sedation', name: 'Sedation options', plain: 'options for nervous patients' },
  { key: 'virtual-consults', name: 'Virtual consults', plain: 'a first conversation by video' },
];
export const featureName = (k: string) => FEATURES.find((f) => f.key === k)?.name ?? k;

/** CDT procedure codes that appear in the sample book and drive the revenue rules */
export const CODES: Record<string, { name: string; service: string; hygiene?: boolean }> = {
  D0120: { name: 'Periodic exam', service: 'cleaning', hygiene: true },
  D0150: { name: 'New patient exam', service: 'cleaning' },
  D0274: { name: 'Bitewing X-rays', service: 'cleaning' },
  D1110: { name: 'Adult cleaning', service: 'cleaning', hygiene: true },
  D1120: { name: 'Child cleaning', service: 'kids', hygiene: true },
  D1206: { name: 'Fluoride varnish', service: 'cleaning' },
  D1351: { name: 'Sealant', service: 'kids' },
  D2391: { name: 'Tooth-colored filling', service: 'crowns' },
  D2740: { name: 'Porcelain crown', service: 'crowns' },
  D3330: { name: 'Molar root canal', service: 'rootcanal' },
  D4341: { name: 'Deep cleaning (per quadrant)', service: 'perio' },
  D4910: { name: 'Gum maintenance visit', service: 'perio', hygiene: true },
  D6010: { name: 'Implant placement', service: 'implants' },
  D7140: { name: 'Extraction', service: 'extractions' },
  D8090: { name: 'Clear aligner treatment', service: 'aligners' },
  D9944: { name: 'Night guard', service: 'nightguard' },
  D9972: { name: 'Whitening', service: 'whitening' },
};
export const codeName = (c: string) => CODES[c]?.name ?? c;
export const HYGIENE_CODES = Object.entries(CODES).filter(([, v]) => v.hygiene).map(([k]) => k);
