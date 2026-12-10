// Builds every kind of piece from the topic library with no AI at all, so the studio works the
// moment the app starts. When an AI model is connected it writes the same shapes (see ai.ts) and
// these templates remain the fallback.
import type { Practice, Piece, Kind, ChannelKey, SocialBody, NewsletterBody, VideoBody, PrintBody, PrintFormat } from '../types.js';
import { type Topic, topicByKey, topicsForMonth } from './topics.js';
import { escapeHtml, newId, CHANNELS } from './content.js';

const DEFAULT_OFFER = 'Ask about our welcome offer for new patients.';
const cityTag = (p: Practice) => p.city.toLowerCase().replace(/[^a-z0-9]/g, '');
/** fill a line of library copy from the practice profile */
export function fill(text: string, p: Practice): string {
  return String(text).replace(/\{name\}/g, p.name).replace(/\{city\}/g, p.city).replace(/\{doctor\}/g, p.doctor).replace(/\{phone\}/g, p.phone)
    .replace(/\{booking\}/g, p.bookingUrl || p.website).replace(/\{offer\}/g, p.newPatientOffer || DEFAULT_OFFER);
}
const tags = (t: Topic, p: Practice) => t.hashtags.map((h) => h.replace(/\{city\}/g, cityTag(p)));

/** a topic made from the dentist's own words, for an idea that is not in the library */
export function customTopic(title: string, angle: string, pillar = 'education'): Topic {
  const sentences = String(angle || '').split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 8);
  return { key: 'custom', title: title.trim() || 'A note from the practice', pillar, hook: sentences[0] || title, points: sentences.slice(1, 5).length ? sentences.slice(1, 5) : ['Add the two or three things you want patients to know.', 'Keep each point to one sentence.'],
    cta: 'Questions? Call {phone} or book at {booking}.', hashtags: ['{city}dentist', 'dentaltips'] };
}

export function socialFrom(t: Topic, p: Practice, channels: ChannelKey[]): SocialBody {
  const hook = fill(t.hook, p), points = t.points.map((x) => fill(x, p)), cta = fill(t.cta, p), h = tags(t, p);
  const variants: SocialBody['variants'] = {};
  const make: Record<ChannelKey, () => string> = {
    facebook: () => `${hook}\n\n${points.join(' ')}\n\n${cta}`,
    instagram: () => `${hook}\n\n${points.map((x) => '• ' + x).join('\n')}\n\n${cta.replace(p.bookingUrl || p.website, 'the link in our bio')}`,
    google: () => `${hook} ${points[0] ?? ''}\n\n${cta}`,
    tiktok: () => `${hook} ${points.length} quick things to know. ${cta.replace(p.bookingUrl || p.website, 'the link in our bio')}`,
    nextdoor: () => `Hi neighbors, it's the team at ${p.name}. ${hook}\n\n${points.slice(0, 2).join(' ')}\n\n${cta}`,
    linkedin: () => `${hook}\n\n${points.join('\n')}\n\n${cta}`,
    x: () => `${hook} ${cta}`,
    youtube: () => `${fill(t.title, p)}\n\n${hook}\n\n${points.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\n${cta}`,
  };
  for (const c of channels) if (make[c]) variants[c] = { text: make[c](), hashtags: h };
  return { variants, imageHeadline: fill(t.title, p), imageSub: p.name + ' · ' + p.city };
}

export function videoFrom(t: Topic, p: Practice): VideoBody {
  const points = t.points.map((x) => fill(x, p)).slice(0, 4);
  const short = (s: string, n: number) => { const w = s.replace(/[.]$/, '').split(' '); return w.length <= n ? w.join(' ') : w.slice(0, n).join(' ') + '…'; };
  return {
    scenes: [
      { seconds: 3, text: fill(t.title, p), sub: p.name, voiceover: fill(t.hook, p) },
      ...points.map((x, i) => ({ seconds: 4, text: short(x, 9), sub: `${i + 1} of ${points.length}`, voiceover: x })),
      { seconds: 4, text: p.name, sub: `${p.phone} · ${(p.bookingUrl || p.website).replace(/^https?:\/\//, '')}`, voiceover: fill(t.cta, p) },
    ],
    caption: `${fill(t.hook, p)} ${fill(t.cta, p)}`, hashtags: tags(t, p),
  };
}

export const PRINT_FORMATS: { key: PrintFormat; label: string; size: string; use: string }[] = [
  { key: 'postcard', label: 'Postcard', size: '6 × 9 in', use: 'Mail to the neighbourhoods around the practice' },
  { key: 'flyer', label: 'Flyer', size: '8.5 × 11 in', use: 'Hand out at events, schools and local businesses' },
  { key: 'doorhanger', label: 'Door hanger', size: '4.25 × 11 in', use: 'New housing and apartment communities' },
  { key: 'referral', label: 'Referral card', size: '3.5 × 2 in', use: 'Hand to happy patients at checkout' },
];
export function printFrom(t: Topic, p: Practice, format: PrintFormat): PrintBody {
  const offer = t.key === 'new-patient' || format === 'postcard' || format === 'doorhanger' ? (p.newPatientOffer || '') : '';
  return { format, headline: fill(t.title, p), sub: fill(t.hook, p), bullets: t.points.map((x) => fill(x, p)).filter((x) => x !== (p.newPatientOffer || DEFAULT_OFFER)).slice(0, format === 'referral' ? 1 : 3),
    offer, cta: `${p.phone} · ${(p.bookingUrl || p.website).replace(/^https?:\/\//, '')}`,
    finePrint: offer ? 'New patients only. Cannot be combined with other offers or insurance. Expires 60 days from mailing.' : '' };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function newsletterFrom(topics: Topic[], p: Practice, month: number): NewsletterBody {
  const lead = topics[0]!;
  const section = (t: Topic) => `<h2>${escapeHtml(fill(t.title, p))}</h2>\n<p>${escapeHtml(fill(t.hook, p))}</p>\n<ul>${t.points.map((x) => `<li>${escapeHtml(fill(x, p))}</li>`).join('')}</ul>\n<p><strong>${escapeHtml(fill(t.cta, p))}</strong></p>`;
  const html = `<p>Hello from all of us at ${escapeHtml(p.name)}. Here is what is on our minds this ${MONTHS[month - 1]}.</p>\n` + topics.map(section).join('\n<hr />\n') +
    `\n<hr />\n<p>See you soon,<br />${escapeHtml(p.doctor)} and the ${escapeHtml(p.name)} team</p>`;
  return { subject: `${MONTHS[month - 1]} at ${p.name}: ${fill(lead.title, p).toLowerCase()}`, preheader: fill(lead.hook, p).slice(0, 110), html };
}
/** the newsletter as an email client takes it: one column, inline styles, the practice's colours */
export function newsletterEmailHtml(p: Practice, n: NewsletterBody): string {
  const body = n.html.replace(/<h2>/g, `<h2 style="font:600 20px Georgia,serif;color:${p.brandColor};margin:28px 0 8px">`).replace(/<p>/g, '<p style="font:16px/1.6 Arial,sans-serif;color:#333;margin:0 0 14px">')
    .replace(/<ul>/g, '<ul style="font:16px/1.6 Arial,sans-serif;color:#333;margin:0 0 14px;padding-left:22px">').replace(/<hr \/>/g, '<hr style="border:0;border-top:1px solid #e5e7eb;margin:24px 0" />');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(n.subject)}</title></head>
<body style="margin:0;background:#f3f4f6"><span style="display:none;max-height:0;overflow:hidden">${escapeHtml(n.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:${p.brandColor};padding:28px 32px"><div style="font:700 24px Georgia,serif;color:#fff">${escapeHtml(p.name)}</div><div style="font:14px Arial,sans-serif;color:#fff;opacity:.85">${escapeHtml(p.tagline)}</div></td></tr>
<tr><td style="padding:28px 32px">${body}
<p style="text-align:center;margin:28px 0 8px"><a href="${escapeHtml(p.bookingUrl || p.website)}" style="background:${p.accentColor};color:#fff;font:600 16px Arial,sans-serif;text-decoration:none;padding:12px 28px;border-radius:999px;display:inline-block">Book a visit</a></p></td></tr>
<tr><td style="background:#f9fafb;padding:18px 32px;font:12px/1.5 Arial,sans-serif;color:#6b7280">${escapeHtml(p.name)} · ${escapeHtml(p.city)}, ${escapeHtml(p.state)} · ${escapeHtml(p.phone)}<br />You are receiving this because you are a patient of ${escapeHtml(p.name)}. {{unsubscribe_link}}</td></tr>
</table></td></tr></table></body></html>`;
}

export interface GenerateRequest { kind: Kind; topicKey?: string; title?: string; angle?: string; pillar?: string; channels?: ChannelKey[]; format?: PrintFormat; month?: number; scheduledFor?: string; eventId?: string }
const DEFAULT_CHANNELS: ChannelKey[] = ['facebook', 'instagram', 'google'];
/** a draft piece built from the library (or from the dentist's own words), ready for the editor */
export function buildPiece(req: GenerateRequest, p: Practice, now = new Date()): Piece {
  const lib = req.topicKey ? topicByKey(req.topicKey) : null;
  const t = lib && !req.angle ? lib : lib ? { ...lib, hook: req.angle!.split(/(?<=[.!?])\s+/)[0] || lib.hook } : customTopic(req.title || '', req.angle || '', req.pillar);
  const month = req.month ?? now.getUTCMonth() + 1;
  const piece: Piece = { id: newId('pc'), kind: req.kind, stage: 'draft', title: req.title?.trim() || fill(t.title, p), topic: t.key, pillar: req.pillar || t.pillar, by: 'template',
    createdAt: now.toISOString(), published: [], ...(req.scheduledFor ? { scheduledFor: req.scheduledFor } : {}), ...(req.angle ? { angle: req.angle } : {}), ...(req.eventId ? { eventId: req.eventId } : {}) };
  if (req.kind === 'social') piece.social = socialFrom(t, p, (req.channels?.length ? req.channels : DEFAULT_CHANNELS).filter((c) => CHANNELS.some((x) => x.key === c)));
  else if (req.kind === 'video') piece.video = videoFrom(t, p);
  else if (req.kind === 'print') piece.print = printFrom(t, p, req.format || 'postcard');
  else {
    const rest = topicsForMonth(month).filter((x) => x.key !== t.key && !x.needsConsent && x.key !== 'community-event' && x.key !== 'meet-team').slice(0, 2);
    piece.newsletter = newsletterFrom([t, ...rest], p, month);
    piece.title = req.title?.trim() || `${MONTHS[month - 1]} newsletter`;
  }
  return piece;
}

/* ── the check before approval ───────────────────────────────────────────── */
export interface Check { level: 'block' | 'warn'; message: string }
/** every word a patient would read in this piece */
export function pieceText(piece: Piece): string {
  const parts: string[] = [piece.title];
  if (piece.social) { parts.push(piece.social.imageHeadline, piece.social.imageSub); for (const v of Object.values(piece.social.variants)) if (v) parts.push(v.text); }
  if (piece.newsletter) parts.push(piece.newsletter.subject, piece.newsletter.html.replace(/<[^>]+>/g, ' '));
  if (piece.video) { parts.push(piece.video.caption); for (const s of piece.video.scenes) parts.push(s.text, s.sub, s.voiceover); }
  if (piece.print) parts.push(piece.print.headline, piece.print.sub, ...piece.print.bullets, piece.print.offer, piece.print.finePrint);
  return parts.filter(Boolean).join('\n');
}
const RISKY: { re: RegExp; message: string }[] = [
  { re: /\bguarantee[ds]?\b/i, message: 'It says "guarantee". Dental boards treat guaranteed results as misleading advertising.' },
  { re: /\bpain[- ]?(less|free)\b/i, message: 'It promises no pain. Say "gentle" or "comfortable" instead: no one can promise painless.' },
  { re: /\b(the best|#1|number one|top dentist|world[- ]class)\b/i, message: 'It uses a superlative ("best", "#1"). Most state boards require proof for claims of superiority.' },
  { re: /\b(cures?|permanent(ly)?|100%|risk[- ]free)\b/i, message: 'It makes an absolute claim (cure, permanent, 100%, risk-free). Results vary from patient to patient.' },
  { re: /\bspecialist\b/i, message: 'It says "specialist". Only use that word for a dentist with a recognised specialty.' },
];
/** what stands between a draft and approval, said in words a person can act on */
export function checkPiece(piece: Piece): Check[] {
  const out: Check[] = []; const text = pieceText(piece);
  if (!piece.title.trim()) out.push({ level: 'block', message: 'It needs a title.' });
  if (piece.kind === 'social' && !Object.values(piece.social?.variants ?? {}).some((v) => v?.text.trim())) out.push({ level: 'block', message: 'It needs the post text for at least one channel.' });
  if (piece.kind === 'newsletter' && (!piece.newsletter?.subject.trim() || piece.newsletter.html.replace(/<[^>]+>/g, '').trim().length < 200)) out.push({ level: 'block', message: 'The newsletter needs a subject line and at least a few paragraphs.' });
  if (piece.kind === 'video' && (piece.video?.scenes.length ?? 0) < 2) out.push({ level: 'block', message: 'The video needs at least two scenes.' });
  if (piece.kind === 'print' && !piece.print?.headline.trim()) out.push({ level: 'block', message: 'The print piece needs a headline.' });
  if (/\[confirm:/i.test(text)) out.push({ level: 'block', message: 'There is still a [confirm: …] note to resolve.' });
  for (const r of RISKY) if (r.re.test(text)) out.push({ level: 'warn', message: r.message });
  if (/(\bfree\b|\$\s?\d|\d+\s?% off)/i.test(text) && !/(expires?|valid (until|through)|new patients only|terms|restrictions|cannot be combined)/i.test(text)) out.push({ level: 'warn', message: 'It mentions a price or a free offer with no terms. Add who qualifies and when it expires.' });
  if (piece.topic === 'review-spotlight' || /before (and|&) after|testimonial/i.test(text)) out.push({ level: 'warn', message: 'It uses a patient’s words or photo. Get their written permission first (HIPAA).' });
  const x = piece.social?.variants.x; if (x && x.text.length > 280) out.push({ level: 'warn', message: `The X version is ${x.text.length} characters. X allows 280.` });
  return out;
}
