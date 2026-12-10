/**
 * content.ts: the rules behind the content board, apart from the network.
 *
 * Ported from p360intel functions/marketing-content.js (Roxi's content board) and re-pointed at a
 * dental practice: the board's stages, the pillars and their share of a month, the month view,
 * what a draft is told about the strategy, the HTML sanitiser, the tolerant JSON reader and the
 * before/during/after plan an event yields. Everything here is pure; routes.ts does the storing.
 */
import type { Kind, Stage, Piece, LocalEvent, ISODate, ChannelKey } from '../types.js';

export const KINDS: Kind[] = ['social', 'newsletter', 'video', 'print'];
export const STAGES: Stage[] = ['idea', 'draft', 'ready', 'posted']; // ready = approved, waiting to be published

export const KIND_LABEL: Record<Kind, string> = { social: 'Social post', newsletter: 'Newsletter', video: 'Short video', print: 'Print piece' };

/* ── naming and measuring ────────────────────────────────────────────────── */
export const slugify = (s: string) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
export const stripTags = (html: string) => String(html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
export const wordCount = (html: string) => { const t = stripTags(html); return t ? t.split(/\s+/).length : 0; };
export const escapeHtml = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* ── what may go in a newsletter ─────────────────────────────────────────── */
const ALLOWED: Record<string, string[]> = { p: [], br: [], hr: [], h2: [], h3: [], h4: [], strong: [], b: [], em: [], i: [], u: [], ul: [], ol: [], li: [], blockquote: [],
  a: ['href', 'title', 'target', 'rel'], img: ['src', 'alt', 'width', 'height'], table: [], thead: [], tbody: [], tr: [], th: ['colspan'], td: ['colspan'], div: ['class'], span: ['class'], small: [] };
const DROP = 'script|style|iframe|object|embed|noscript|template|svg|math|form|input|button|textarea|select';
const SAFE_URL = /^(https?:\/\/|mailto:|tel:|\/|#)/i;
const SAFE_CLASS = /^[\w\s-]*$/;
/** Keep the tags a newsletter needs and nothing that runs or loads code. Unknown tags are dropped, their text kept. */
export function sanitize(html: string): string {
  let s = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(new RegExp(`<(${DROP})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '');
  s = s.replace(new RegExp(`<\\/?(${DROP})\\b[^>]*>`, 'gi'), '');
  return s.replace(/<\/?([a-zA-Z][\w-]*)\b([^>]*)>/g, (whole, name: string, rest: string) => {
    const tag = name.toLowerCase(); const closing = whole.startsWith('</');
    const allowed = ALLOWED[tag];
    if (!allowed) return '';
    if (closing) return `</${tag}>`;
    const attrs: string[] = [];
    for (const a of rest.matchAll(/([a-zA-Z][\w:-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      const key = a[1]!.toLowerCase(); const val = (a[3] ?? a[4] ?? a[5] ?? '').trim();
      if (!allowed.includes(key)) continue;
      if ((key === 'href' || key === 'src') && !SAFE_URL.test(val)) continue;
      if (key === 'class' && !SAFE_CLASS.test(val)) continue;
      if (key === 'target' && val !== '_blank') continue;
      attrs.push(`${key}="${escapeHtml(val)}"`);
    }
    if (tag === 'a' && attrs.some((x) => x.startsWith('target="_blank"')) && !attrs.some((x) => x.startsWith('rel='))) attrs.push('rel="noopener"');
    const selfClose = tag === 'br' || tag === 'hr' || tag === 'img' ? ' /' : '';
    return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}${selfClose}>`;
  });
}

/* ── the content strategy: pillars and their share of a month ────────────── */
export interface Pillar { key: string; name: string; share: number; objective: string; examples: string }
export const PILLARS: Pillar[] = [
  { key: 'education', name: 'Helpful advice', share: 0.30, objective: 'Be the dentist people learn from before they need one.', examples: 'Myths, how-tos, what to expect, kids and seniors, seasonal reminders' },
  { key: 'services', name: 'Services & offers', share: 0.25, objective: 'Say plainly what you do and make it easy to book.', examples: 'Whitening, aligners, implants, new patient offer, membership plan, benefits reminders' },
  { key: 'trust', name: 'Trust & reviews', share: 0.20, objective: 'Let patients and results speak, with permission.', examples: 'Review highlights, before and after with consent, technology, comfort' },
  { key: 'team', name: 'Team & culture', share: 0.15, objective: 'Show the people behind the practice.', examples: 'Meet the team, birthdays, training days, behind the scenes' },
  { key: 'community', name: 'Community & local', share: 0.10, objective: 'Be part of the neighbourhood.', examples: 'School visits, sponsorships, local events, charity days, partner shout-outs' },
];
export const pillarByKey = (k: string) => PILLARS.find((p) => p.key === k || p.name.toLowerCase() === String(k || '').toLowerCase()) ?? null;
export const VOLUME_PER_MONTH = 12;

const monthOf = (iso?: string) => String(iso || '').slice(0, 7);
const addDaysISO = (iso: ISODate, n: number): ISODate => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export { addDaysISO as addDays };

/** the weeks of a month, Monday to Sunday, the first starting on the Monday on or before the 1st */
export function weeksOf(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1)), last = new Date(Date.UTC(y, m, 0));
  const start = new Date(first); start.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const out: { n: number; label: string; start: ISODate; end: ISODate }[] = [];
  for (let n = 1, d = new Date(start); d <= last && n <= 6; n++, d.setUTCDate(d.getUTCDate() + 7)) {
    const mon = new Date(d), sun = new Date(d); sun.setUTCDate(sun.getUTCDate() + 6);
    out.push({ n, label: `${fmt(mon)} – ${fmt(sun)}`, start: mon.toISOString().slice(0, 10), end: sun.toISOString().slice(0, 10) });
  }
  return out;
}

export interface StrategyView {
  month: string; volume: number;
  glance: { planned: number; published: number; inProduction: number; idea: number };
  mix: { key: string; name: string; share: number; target: number; count: number; published: number; gap: number }[];
  weeks: { n: number; label: string; start: ISODate; end: ISODate; items: { id: string; title: string; kind: Kind; pillar: string; stage: Stage; date: ISODate }[]; events: { id: string; name: string; start: ISODate }[] }[];
  unscheduled: number;
}
/** the month at a glance, the pillar mix against its targets, and the calendar week by week */
export function strategyView(pieces: Piece[], month: string, { volume = VOLUME_PER_MONTH, events = [] as LocalEvent[] } = {}): StrategyView {
  const inMonth = (p: Piece) => monthOf(p.scheduledFor) === month || monthOf(p.postedAt) === month || (!p.scheduledFor && p.stage !== 'posted' && monthOf(p.createdAt) === month);
  const mine = pieces.filter(inMonth);
  const glance = { planned: mine.filter((p) => p.scheduledFor || p.stage === 'posted').length, published: mine.filter((p) => p.stage === 'posted').length,
    inProduction: mine.filter((p) => p.stage === 'draft' || p.stage === 'ready').length, idea: mine.filter((p) => p.stage === 'idea').length };
  const mix = PILLARS.map((pl) => {
    const items = mine.filter((p) => p.pillar === pl.key); const target = Math.max(1, Math.round(pl.share * volume));
    return { key: pl.key, name: pl.name, share: pl.share, target, count: items.length, published: items.filter((p) => p.stage === 'posted').length, gap: Math.max(0, target - items.length) };
  });
  const live = events.filter((e) => e.status !== 'skip');
  const weeks = weeksOf(month).map((w) => ({ ...w,
    items: pieces.filter((p) => { const d = (p.scheduledFor || p.postedAt || '').slice(0, 10); return d && d >= w.start && d <= w.end; })
      .map((p) => ({ id: p.id, title: p.title, kind: p.kind, pillar: p.pillar, stage: p.stage, date: (p.scheduledFor || p.postedAt || '').slice(0, 10) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    events: live.filter((e) => e.start <= w.end && (e.end || e.start) >= w.start).map((e) => ({ id: e.id, name: e.name, start: e.start })) }));
  return { month, volume, glance, mix, weeks, unscheduled: mine.filter((p) => !p.scheduledFor && p.stage !== 'posted').length };
}
/** what a model is told about the month before it proposes ideas: the pillars short of their target come first */
export function strategyBrief(view: StrategyView): string {
  const short = view.mix.filter((m) => m.gap > 0).sort((a, b) => b.gap - a.gap);
  return 'CONTENT PILLARS AND THEIR SHARE OF A MONTH (' + view.volume + ' pieces): ' + PILLARS.map((p) => `${p.name} ${Math.round(p.share * 100)}% (${p.objective} e.g. ${p.examples})`).join('; ') +
    '\nTHIS MONTH (' + view.month + '): ' + view.mix.map((m) => `${m.name} ${m.count}/${m.target}`).join(', ') +
    (short.length ? '. SHORT: ' + short.map((m) => `${m.name} needs ${m.gap} more`).join(', ') + '. Propose for the short pillars first.' : '. The mix is covered; propose the strongest ideas.');
}

/* ── local events: kept on a list, turned into posts ─────────────────────── */
const isoDay = (v: unknown): string => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');
export const EVENT_STATUSES: LocalEvent['status'][] = ['watching', 'attending', 'sponsoring', 'hosting', 'skip'];
export const eventKey = (e: { name: string; start: string }) => String(e.name || '').toLowerCase().replace(/\b(20\d{2})\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 4).join(' ') + '|' + String(e.start || '').slice(0, 7);
/** an event as the list keeps it; nothing without a name and a start */
export function normalizeEvent(input: object, source: LocalEvent['source'] = 'you'): LocalEvent | null {
  const o = input as Record<string, unknown>;
  const name = String(o.name || '').trim().slice(0, 140); const start = isoDay(o.start);
  if (!name || !start) return null;
  const end = isoDay(o.end) && isoDay(o.end) >= start ? isoDay(o.end) : start;
  const url = /^https?:\/\//i.test(String(o.url || '')) ? String(o.url).slice(0, 300) : '';
  return { id: typeof o.id === 'string' && o.id ? o.id : newId('ev'), name, start, end, kind: String(o.kind || 'community').slice(0, 40), where: String(o.where || '').slice(0, 120),
    why: String(o.why || '').slice(0, 400), idea: String(o.idea || '').slice(0, 400), url, status: EVENT_STATUSES.includes(o.status as LocalEvent['status']) ? (o.status as LocalEvent['status']) : 'watching',
    source: (o.source as LocalEvent['source']) || source, postIds: Array.isArray(o.postIds) ? (o.postIds as string[]).slice(0, 12) : [] };
}
/** found events join the list: one per name and month; what is already there keeps its status */
export function mergeEvents(existing: LocalEvent[], found: object[], source: LocalEvent['source']): LocalEvent[] {
  const out = existing.slice(); const keys = new Map(out.map((e) => [eventKey(e), e]));
  for (const f of found) {
    const e = normalizeEvent(f, source); if (!e) continue;
    const had = keys.get(eventKey(e));
    if (had) { if (!had.url && e.url) had.url = e.url; if (!had.why && e.why) had.why = e.why; if (!had.idea && e.idea) had.idea = e.idea; continue; }
    keys.set(eventKey(e), e); out.push(e);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
/** the posts an event yields: before it, during it, after it; what the practice does there decides the angle */
export function eventPlan(ev: LocalEvent, practiceName: string, today: ISODate): Pick<Piece, 'kind' | 'title' | 'pillar' | 'angle' | 'scheduledFor' | 'topic'>[] {
  const there = ev.status === 'attending' || ev.status === 'sponsoring' || ev.status === 'hosting';
  const plan = [
    { kind: 'social' as Kind, topic: 'community-event', pillar: 'community', title: there ? `Come see us at ${ev.name}` : `Happening nearby: ${ev.name}`,
      angle: there ? `${practiceName} will be at ${ev.name}${ev.where ? ' (' + ev.where + ')' : ''}. Say what you are bringing and invite neighbours to say hello.${ev.idea ? ' ' + ev.idea : ''}` : `A friendly heads-up about ${ev.name} for local families, with one smile-related tip that fits the day.`, scheduledFor: addDaysISO(ev.start, -5) },
    { kind: 'social' as Kind, topic: 'community-event', pillar: 'community', title: `${ev.name}: photos from today`,
      angle: `A same-day post from ${ev.name}: the team, the table, the people you met. Ask permission before posting anyone's photo.`, scheduledFor: ev.start },
    { kind: 'social' as Kind, topic: 'community-event', pillar: 'team', title: `Thank you, ${ev.name}`,
      angle: `A thank-you after ${ev.name}: what the team enjoyed, a shout-out to the organisers, and a soft invitation to book a visit.`, scheduledFor: addDaysISO(ev.end || ev.start, 1) },
  ];
  const ahead = plan.filter((p) => p.scheduledFor >= today);
  return ahead.length ? ahead : plan.slice(-1);
}

/* ── reading what a model returns ────────────────────────────────────────── */
/** JSON as a model writes it: fenced, with raw line breaks inside strings, or with prose around it. */
export function parseModelJSON(text: string): unknown {
  let s = String(text || '').replace(/```[a-z]*\s*/gi, '').trim();
  const start = s.search(/[[{]/); if (start > 0) s = s.slice(start);
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']')); if (end >= 0) s = s.slice(0, end + 1);
  try { return JSON.parse(s); } catch { /* repair below */ }
  let inStr = false, out = '';
  for (let i = 0; i < s.length; i++) { const c = s[i]!; if (c === '"' && s[i - 1] !== '\\') inStr = !inStr; if (inStr && c === '\n') out += '\\n'; else if (inStr && c === '\r') continue; else out += c; }
  try { return JSON.parse(out); } catch { return null; }
}

/* ── channels ────────────────────────────────────────────────────────────── */
export interface ChannelInfo { key: ChannelKey; label: string; limit: number; hashtags: number; compose: string }
export const CHANNELS: ChannelInfo[] = [
  { key: 'facebook', label: 'Facebook', limit: 2000, hashtags: 3, compose: 'https://www.facebook.com/' },
  { key: 'instagram', label: 'Instagram', limit: 2200, hashtags: 8, compose: 'https://www.instagram.com/' },
  { key: 'google', label: 'Google Business Profile', limit: 1500, hashtags: 0, compose: 'https://business.google.com/' },
  { key: 'tiktok', label: 'TikTok', limit: 2200, hashtags: 5, compose: 'https://www.tiktok.com/upload' },
  { key: 'nextdoor', label: 'Nextdoor', limit: 1500, hashtags: 0, compose: 'https://nextdoor.com/news_feed/' },
  { key: 'linkedin', label: 'LinkedIn', limit: 3000, hashtags: 3, compose: 'https://www.linkedin.com/feed/' },
  { key: 'x', label: 'X', limit: 280, hashtags: 2, compose: 'https://x.com/compose/post' },
  { key: 'youtube', label: 'YouTube Shorts', limit: 5000, hashtags: 3, compose: 'https://studio.youtube.com/' },
];
export const channelByKey = (k: string) => CHANNELS.find((c) => c.key === k) ?? null;
/** the text as a channel takes it: the copy, then its hashtags, kept inside the channel's limit */
export function composeFor(channel: ChannelKey, v: { text: string; hashtags: string[] }): string {
  const c = channelByKey(channel)!;
  const tags = v.hashtags.slice(0, c.hashtags).map((h) => '#' + h.replace(/^#/, '').replace(/[^\w]/g, '')).filter((h) => h.length > 1).join(' ');
  const room = c.limit - (tags ? tags.length + 2 : 0);
  const body = v.text.length > room ? v.text.slice(0, Math.max(0, room - 1)).replace(/\s+\S*$/, '') + '…' : v.text;
  return tags ? `${body}\n\n${tags}` : body;
}
