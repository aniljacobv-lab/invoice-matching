// The AI layer. Optional: with no credentials every screen still works from the built-in engines
// and the topic library. With credentials, a frontier model writes the drafts and researches the
// local market on the live web.
//
// Which model: every provider with a key is a rung of one ladder (lib/models.ts), the way the Centauri
// agent of the P360 platform runs its calls. A call starts on the first rung (Claude when it has a
// key) and walks down when that model cannot answer. An answer counts only if it is the JSON that was
// asked for and, for research, was searched on the web. The reply says which model answered.
//
// Two rules hold everywhere in this file:
//   1. No patient record is ever put in a prompt. Models see the practice profile and the
//      aggregate counts from revenue.aggregateForAI(), nothing else.
//   2. Research answers are stored with their sources and shown as "AI web research", so a
//      person checks them before acting.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import { createModels, ladder, PROVIDERS, providerOf, scoreReply, ModelError, type Models, type ProviderKey } from './models.js';
import type { Practice, Piece, Competitor, DemandSignal, LocalEvent, ChannelKey, Kind } from '../types.js';
import { CHANNELS, PILLARS, parseModelJSON, sanitize } from './content.js';
import { SERVICES, FEATURES } from './services.js';
import type { GenerateRequest } from './templates.js';

const MODEL = () => process.env.PROFITDENTAL_MODEL || 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/* the other frontier models; tests hand in their own */
let models: Models = createModels();
export const setModels = (m: Models | null) => { models = m ?? createModels(); answered = null; };
/** who answered the last call, and who was passed over on the way: nothing is silent */
export interface Answered { provider: ProviderKey; name: string; model: string; fallback: boolean; passed: { provider: string; why: string }[]; at: string }
let answered: Answered | null = null;
export const lastAnswered = () => answered;
export interface ProviderStatus { key: ProviderKey; name: string; maker: string; connected: boolean; order: number | null; model: string | null; searches: boolean; resting: boolean; note: string | null }

export function aiStatus(): { available: boolean; model: string; reason?: string; providers: ProviderStatus[]; last: Answered | null } {
  const off = process.env.PROFITDENTAL_AI === 'off'; const order = off ? [] : ladder(); const picks = models.picks();
  const providers = PROVIDERS.map((p): ProviderStatus => { const i = order.indexOf(p.key); const pick = picks[p.key];
    return { key: p.key, name: p.name, maker: p.maker, connected: i >= 0, order: i >= 0 ? i + 1 : null, model: i < 0 ? null : p.key === 'anthropic' ? MODEL() : pick?.picked ?? null, searches: p.searches, resting: models.resting(p.key),
      note: i < 0 ? `Set ${p.keys[0]} to connect it.` : models.resting(p.key) ? 'Out of credit or over its limit: left out for ten minutes.' : pick?.error ?? (p.key !== 'anthropic' && !pick ? 'Its newest model is chosen and tested at first use.' : null) }; });
  if (off) return { available: false, model: MODEL(), reason: 'AI is switched off (PROFITDENTAL_AI=off)', providers, last: null };
  if (!order.length) return { available: false, model: MODEL(), reason: 'No AI model is connected. Set ANTHROPIC_API_KEY for Claude, or any of OPENAI_KEY, GEMINI_KEY, GROK_KEY, META_KEY, KIMI_KEY, GLM_KEY, to switch on AI writing and live research.', providers, last: null };
  const first = providers.find((p) => p.order === 1)!;
  return { available: true, model: first.model ?? `${first.name} (newest model, chosen at first use)`, providers, last: answered };
}
let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

export class AiError extends Error { constructor(message: string, readonly status = 502) { super(message); } }
/** an SDK failure, said in words the screen can show */
function explain(e: unknown): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof ModelError) return new AiError(e.message, e.outOfService ? 402 : 502);
  if (e instanceof Anthropic.AuthenticationError) return new AiError('The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.', 401);
  if (e instanceof Anthropic.RateLimitError) return new AiError('The AI service is busy (rate limit). Try again in a minute.', 429);
  if (e instanceof Anthropic.APIConnectionError) return new AiError('Could not reach the AI service. Check the network.', 503);
  if (e instanceof Anthropic.APIError) return new AiError(`The AI service returned an error (${e.status ?? 'unknown'}): ${e.message}`, 502);
  return new AiError(e instanceof Error ? e.message : String(e));
}

function house(p: Practice): string {
  return `You write marketing for ${p.name}, a dental practice in ${p.city}, ${p.state}, led by ${p.doctor}. Tagline: "${p.tagline}". Phone ${p.phone}. Booking: ${p.bookingUrl || p.website}. ` +
    `Services offered: ${p.services.map((k) => SERVICES.find((s) => s.key === k)?.name ?? k).join(', ')}. Conveniences: ${p.features.map((k) => FEATURES.find((f) => f.key === k)?.name ?? k).join(', ') || 'none listed'}. ` +
    `New-patient offer: ${p.newPatientOffer || 'none'}.\n\n` +
    'The readers are local patients and families, not dentists. Write warmly and plainly, the way a friendly front desk talks: short sentences, everyday words, no jargon without a five-word explanation.\n' +
    'Dental advertising is regulated, so the copy must hold up: no guarantees of results, no "painless", no "best" or "#1", no cures or permanent results, and "specialist" only for a recognised specialty. ' +
    'Promote only the services and the offer listed above. Never invent a price, a statistic, a patient, a review or a quote; where a fact is needed and not given, write [confirm: what is needed] so the dentist fills it in. ' +
    'Any offer carries who qualifies and an expiry. Never use em dashes.';
}

/** the rungs for a call, first choice first: connected, not resting, and able to search when research is asked */
const rungs = (search: boolean) => ladder().filter((k) => !models.resting(k) && (!search || providerOf(k)!.searches));
/** try each rung in turn; the first answer that can be trusted is the answer, and who was passed over is kept */
async function walk<T>(search: boolean, one: (provider: ProviderKey) => Promise<{ value: T; model: string }>): Promise<T> {
  const order = rungs(search); const passed: Answered['passed'] = []; let firstError: AiError | null = null;
  if (!order.length) throw new AiError(search ? 'No connected model can search the web. Connect Claude, GPT, Gemini or Grok for live research.' : 'No AI model can answer right now. Check the keys in Settings.', 409);
  for (const provider of order) {
    try { const r = await one(provider); answered = { provider, name: providerOf(provider)!.name, model: r.model, fallback: passed.length > 0, passed, at: new Date().toISOString() }; return r.value; }
    catch (e) { const err = explain(e); firstError ??= err; passed.push({ provider: providerOf(provider)!.name, why: err.message }); if (err.status === 402 || err.status === 401) models.rest(provider); }
  }
  throw new AiError(order.length === 1 ? firstError!.message : `${firstError!.message} The other connected models could not answer either (${passed.slice(1).map((x) => x.provider).join(', ')}).`, firstError!.status);
}
const jsonRules = (schema: z.ZodType) => `\n\nReply with ONE JSON object and nothing else: no prose, no code fences. It must match this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema))}`;

/** one structured answer, validated against the schema, from the first model on the ladder that gives one */
async function write<S extends z.ZodType>(schema: S, system: string, user: string): Promise<z.infer<S>> {
  return walk(false, async (provider) => {
    if (provider === 'anthropic') return { value: await writeClaude(schema, system, user), model: MODEL() };
    const r = await models.text(provider, { system, prompt: user + jsonRules(schema), json: true, maxTokens: 8000 });
    if (r.truncated) throw new AiError(`${providerOf(provider)!.name} was cut short before it finished.`);
    const parsed = schema.safeParse(parseModelJSON(r.text)); if (!parsed.success) throw new AiError(`${providerOf(provider)!.name} did not reply in the form that was asked for.`);
    return { value: parsed.data as z.infer<S>, model: r.model };
  });
}
async function writeClaude<S extends z.ZodType>(schema: S, system: string, user: string): Promise<z.infer<S>> {
  try {
    const res = await anthropic().beta.messages.parse({
      model: MODEL(), max_tokens: 16000, system,
      betas: [FALLBACK_BETA], fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(schema) },
      messages: [{ role: 'user', content: user }],
    });
    if (res.stop_reason === 'refusal') throw new AiError('The AI model declined to write this piece. Try rewording the idea.', 422);
    if (res.stop_reason === 'max_tokens' || !res.parsed_output) throw new AiError('The AI reply was cut short. Try again.');
    return res.parsed_output as z.infer<S>;
  } catch (e) { throw explain(e); }
}

export interface Research { data: unknown; sources: { title: string; url: string }[] }
/** a web-researched answer: the model searches, then replies with JSON, and the pages it read come back as sources.
    A model that answers from memory is passed over: research that was not searched is not research. */
async function research(system: string, user: string, maxSearches = 6): Promise<Research> {
  return walk(true, async (provider) => {
    if (provider === 'anthropic') return { value: await researchClaude(system, user, maxSearches), model: MODEL() };
    const r = await models.text(provider, { system, prompt: user, search: true, maxTokens: 8000 });
    if (!r.searched) throw new AiError(`${providerOf(provider)!.name} answered without searching the web.`);
    const data = parseModelJSON(r.text); if (data == null) throw new AiError(`${providerOf(provider)!.name} did not reply in a form that could be read.`);
    return { value: { data, sources: r.sources }, model: r.model };
  });
}
async function researchClaude(system: string, user: string, maxSearches: number): Promise<Research> {
  try {
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: user }];
    const sources = new Map<string, string>(); let text = '';
    for (let turn = 0; turn < 5; turn++) {
      const res = await anthropic().beta.messages.create({
        model: MODEL(), max_tokens: 16000, system,
        betas: [FALLBACK_BETA], fallbacks: 'default',
        output_config: { effort: 'medium' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxSearches }],
        messages,
      });
      for (const block of res.content) {
        if (block.type === 'text') text += block.text;
        // a successful search carries a list of results; a failed one carries a single error object
        else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) for (const r of block.content) if (r.type === 'web_search_result') sources.set(r.url, r.title);
      }
      if (res.stop_reason === 'refusal') throw new AiError('The AI model declined this research request.', 422);
      if (res.stop_reason !== 'pause_turn') break;
      // the server paused a long search turn: hand the turn back unchanged and it resumes
      messages.push({ role: 'assistant', content: res.content as Anthropic.Beta.BetaContentBlockParam[] }); text = '';
    }
    const data = parseModelJSON(text);
    if (data == null) throw new AiError('The research came back in a form that could not be read. Try again.');
    return { data, sources: [...sources.entries()].slice(0, 8).map(([url, title]) => ({ url, title })) };
  } catch (e) { throw explain(e); }
}

/* ── writing ─────────────────────────────────────────────────────────────── */
const Social = z.object({ title: z.string(), imageHeadline: z.string(), imageSub: z.string(), variants: z.array(z.object({ channel: z.string(), text: z.string(), hashtags: z.array(z.string()) })) });
const Newsletter = z.object({ title: z.string(), subject: z.string(), preheader: z.string(), html: z.string() });
const Video = z.object({ title: z.string(), scenes: z.array(z.object({ seconds: z.number(), text: z.string(), sub: z.string(), voiceover: z.string() })), caption: z.string(), hashtags: z.array(z.string()) });
const Print = z.object({ title: z.string(), headline: z.string(), sub: z.string(), bullets: z.array(z.string()), offer: z.string(), cta: z.string(), finePrint: z.string() });

const SHAPE: Record<Kind, string> = {
  social: 'A social media post. imageHeadline is six words or fewer for the graphic; imageSub is one short supporting line. Write one variant per requested channel, each in that channel\'s own voice and within its limit: ',
  newsletter: 'A patient email newsletter. subject under 60 characters; preheader under 110. html is a fragment using only <h2>, <p>, <ul>, <li>, <strong>, <em>, <a> and <hr />: a two-sentence hello, three short sections (a lead story on the topic, one seasonal tip, one practice note), and a sign-off from the doctor. 250 to 400 words. No <img>, no inline styles.',
  video: 'A short vertical video for Reels, TikTok and Shorts, 20 to 35 seconds. It is built from text slides, so each scene has on-screen text of nine words or fewer (text), a tiny caption (sub), the line spoken over it (voiceover) and its length in seconds (3 to 5). Scene one is a hook that stops the scroll; the last scene is the practice name with how to book. Five to seven scenes.',
  print: 'A printed marketing piece. headline of eight words or fewer; sub is one sentence; up to three bullets of twelve words or fewer; offer is the new-patient offer if it suits the piece, else empty; cta is how to book; finePrint carries the offer terms, or is empty when there is no offer.',
};
/** a draft written by the model in the same shape the templates produce */
export async function aiPiece(piece: Piece, req: GenerateRequest, p: Practice, context: string): Promise<Piece> {
  const channels = (req.channels?.length ? req.channels : (['facebook', 'instagram', 'google'] as ChannelKey[]));
  const brief = `Write this piece.\n\nKIND: ${SHAPE[piece.kind]}${piece.kind === 'social' ? channels.map((c) => { const i = CHANNELS.find((x) => x.key === c)!; return `${c} (${i.label}, up to ${i.limit} characters, ${i.hashtags} hashtags)`; }).join('; ') + '. Hashtags are returned without the # sign, in the hashtags list, never inside the text.' : ''}` +
    (piece.kind === 'print' ? ` Format: ${req.format || 'postcard'}.` : '') +
    `\nTOPIC: ${piece.title}\n${req.angle ? 'THE DENTIST\'S OWN NOTE ON IT: ' + req.angle + '\n' : ''}PILLAR: ${PILLARS.find((x) => x.key === piece.pillar)?.name ?? piece.pillar}\n\n${context}`;
  const out: Piece = { ...piece, by: 'ai' };
  if (piece.kind === 'social') {
    const d = await write(Social, house(p), brief);
    const variants: NonNullable<Piece['social']>['variants'] = {};
    for (const v of d.variants) if (channels.includes(v.channel as ChannelKey)) variants[v.channel as ChannelKey] = { text: v.text, hashtags: v.hashtags.map((h) => h.replace(/^#/, '')).slice(0, 10) };
    if (!Object.keys(variants).length) throw new AiError('The AI reply had no post for the channels you chose. Try again.');
    out.social = { variants, imageHeadline: d.imageHeadline, imageSub: d.imageSub }; out.title = d.title || piece.title;
  } else if (piece.kind === 'newsletter') {
    const d = await write(Newsletter, house(p), brief);
    out.newsletter = { subject: d.subject, preheader: d.preheader, html: sanitize(d.html) }; out.title = d.title || piece.title;
  } else if (piece.kind === 'video') {
    const d = await write(Video, house(p), brief);
    out.video = { scenes: d.scenes.slice(0, 8).map((s) => ({ ...s, seconds: Math.max(2, Math.min(6, Math.round(s.seconds))) })), caption: d.caption, hashtags: d.hashtags.map((h) => h.replace(/^#/, '')) }; out.title = d.title || piece.title;
  } else {
    const d = await write(Print, house(p), brief);
    out.print = { format: req.format || 'postcard', headline: d.headline, sub: d.sub, bullets: d.bullets.slice(0, 3), offer: d.offer, cta: d.cta, finePrint: d.finePrint }; out.title = d.title || piece.title;
  }
  return out;
}

const Ideas = z.object({ ideas: z.array(z.object({ title: z.string(), angle: z.string(), pillar: z.string(), kind: z.string(), why: z.string() })) });
export async function aiIdeas(p: Practice, context: string, have: string[]): Promise<{ title: string; angle: string; pillar: string; kind: Kind; why: string }[]> {
  const d = await write(Ideas, house(p), `Propose eight content ideas for the next four weeks.\n\n${context}\n\nALREADY ON THE BOARD (do not repeat): ${have.join('; ') || 'nothing yet'}\n\n` +
    `For each: a working title; angle, two sentences on what it says and the hook; pillar, one of ${PILLARS.map((x) => x.key).join(' | ')}; kind, one of social | newsletter | video | print, whichever suits it; and why, one sentence tying it to the practice numbers, the season or the local market above. Mix the kinds.`);
  return d.ideas.filter((i) => i.title.trim()).map((i) => ({ ...i, pillar: PILLARS.some((x) => x.key === i.pillar) ? i.pillar : 'education', kind: (['social', 'newsletter', 'video', 'print'].includes(i.kind) ? i.kind : 'social') as Kind }));
}

/* ── research ────────────────────────────────────────────────────────────── */
const RESEARCH_RULES = 'Use web search. Report only what the pages you find actually say; never invent a rating, a price, a date or a URL, and leave a field empty or null when you cannot find it. Reply with ONLY JSON, no prose and no code fences.';
const keysOf = (list: { key: string }[]) => list.map((x) => x.key).join(', ');
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback);
const keys = (v: unknown, allowed: { key: string }[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && allowed.some((a) => a.key === x)) : []);

/** a nearby practice looked up on the web: what it offers, how it is rated, how it presents itself */
export async function aiCompetitor(p: Practice, name: string, website: string): Promise<Omit<Competitor, 'id'>> {
  const r = await research(`You research local dental practices for a dentist in ${p.city}, ${p.state}. ${RESEARCH_RULES}`,
    `Look up the dental practice "${name}"${website ? ` (${website})` : ''} in or near ${p.city}, ${p.state}: its own website and its public review listings.\n\nReturn: {"name":"","website":"","rating":<Google star rating or null>,"reviewCount":<number of Google reviews or null>,"services":[<only from: ${keysOf(SERVICES)}>],"features":[<only from: ${keysOf(FEATURES)}>],"newPatientOffer":"<their advertised new-patient offer, in their words, or empty>","postsPerWeek":<social posts in a typical recent week, or null>,"positioning":"<one sentence: how they present themselves and what reviewers praise or complain about>"}`);
  const d = (r.data ?? {}) as Record<string, unknown>;
  return { name: str(d.name, 120) || name, website: /^https?:\/\//i.test(str(d.website, 300)) ? str(d.website, 300) : website, distanceMiles: 0, rating: num(d.rating, 0, 5, 0), reviewCount: Math.round(num(d.reviewCount, 0, 1e6, 0)),
    services: keys(d.services, SERVICES), features: keys(d.features, FEATURES), newPatientOffer: str(d.newPatientOffer, 240), postsPerWeek: Math.round(num(d.postsPerWeek, 0, 50, 0)), positioning: str(d.positioning, 400),
    source: 'ai-research', researchedAt: new Date().toISOString(), sources: r.sources };
}

/** what local patients are searching for, by service */
export async function aiDemand(p: Practice): Promise<{ signals: DemandSignal[]; sources: Research['sources'] }> {
  const r = await research(`You research patient demand for dental services for a dentist in ${p.city}, ${p.state}. ${RESEARCH_RULES}`,
    `Find current evidence of what dental patients in ${p.city}, ${p.state} and the surrounding area are looking for: search-interest data, local and national dental consumer surveys and industry reports from the last 18 months.\n\nFor each of these services give your best-supported reading: ${keysOf(SERVICES)}.\n\nReturn: {"signals":[{"service":"<key>","interest":<0-100, relative patient interest>,"trendPct":<percent change over the last year, negative if falling>,"note":"<one sentence naming the evidence>"}]}\nLeave a service out if you found nothing to base a reading on.`, 8);
  const list = Array.isArray((r.data as { signals?: unknown })?.signals) ? ((r.data as { signals: unknown[] }).signals) : [];
  const signals = list.map((x) => x as Record<string, unknown>).filter((x) => SERVICES.some((s) => s.key === x.service))
    .map((x): DemandSignal => ({ service: String(x.service), interest: Math.round(num(x.interest, 0, 100, 50)), trendPct: Math.round(num(x.trendPct, -90, 300, 0)), source: 'ai-research', note: str(x.note, 240) }));
  if (!signals.length) throw new AiError('The research found nothing usable for your area. The sample signals are unchanged.');
  return { signals, sources: r.sources };
}

/**
 * Local events worth a dental practice's time. The four lenses come from p360intel's local-pulse
 * (venues, schools, city life, community), re-read for a practice instead of a store.
 */
export async function aiEvents(p: Practice, today: string, have: string[]): Promise<Partial<LocalEvent>[]> {
  const r = await research(`You are the local scout for ${p.name}, a dental practice in ${p.city}, ${p.state}. ${RESEARCH_RULES}`,
    `Find up to 12 real, dated events in or within about 10 miles of ${p.city}, ${p.state} in the 120 days from ${today} where a family dental practice could meet local people. Look through four lenses:\n` +
    '1. SCHOOLS: school and district health fairs, back-to-school nights, PTA events, college wellness fairs.\n2. CITY LIFE: festivals, fairs, parades, farmers and holiday markets, fun runs and charity walks.\n' +
    '3. BUSINESS: chamber of commerce mixers, expos, employer wellness and benefits fairs.\n4. COMMUNITY AND HEALTH: youth sports seasons and tournaments, senior expos, charity drives, and dental awareness dates (for example Children\'s Dental Health Month in February).\n\n' +
    `ALREADY ON THE LIST (do not repeat): ${have.join('; ') || 'nothing'}\n\n` +
    'Return: {"events":[{"name":"","start":"YYYY-MM-DD","end":"YYYY-MM-DD","kind":"school|festival|business|sports|community|awareness","where":"","why":"<one sentence: who attends and why they matter to a dental practice>","idea":"<one concrete thing the practice could do there>","url":"<the official page, or empty>"}]}\nOmit anything you cannot date from a source.', 8);
  const list = (r.data as { events?: unknown })?.events;
  return Array.isArray(list) ? (list as Partial<LocalEvent>[]) : [];
}

export interface PayResearch { role: string; low: number | null; high: number | null; unit: 'hour' | 'year'; basis: string; sources: Research['sources']; researchedAt: string }
/** what local job postings and wage data say a role pays right now */
export async function aiPay(p: Practice, roleTitle: string, role: string): Promise<PayResearch> {
  const r = await research(`You research dental staff pay for a practice owner in ${p.city}, ${p.state}. ${RESEARCH_RULES}`,
    `What are dental practices in and around ${p.city}, ${p.state} paying a ${roleTitle} right now? Use current job postings with stated pay, and state or metro wage data.\n\nReturn: {"low":<number or null>,"high":<number or null>,"unit":"hour|year","basis":"<two sentences: what the range is based on, how many postings or which dataset, and how recent>"}`);
  const d = (r.data ?? {}) as Record<string, unknown>;
  const low = typeof d.low === 'number' ? d.low : null, high = typeof d.high === 'number' ? d.high : null;
  return { role, low, high, unit: d.unit === 'hour' ? 'hour' : 'year', basis: str(d.basis, 500), sources: r.sources, researchedAt: new Date().toISOString() };
}

/* ── asking the agents ───────────────────────────────────────────────────── */
const Answer = z.object({ answer: z.string(), firstStep: z.string(), watchOut: z.string() });
export type AgentAnswer = z.infer<typeof Answer>;
const chief = (p: Practice) => `You are the Practice Chief for ${p.name}, a dental practice in ${p.city}, ${p.state}, led by ${p.doctor}. The practice's agents have prepared the figures below; you answer the dentist's question from them. ` +
  'Use only what is given: every number you state must come from the figures, and when they do not cover the question, say so plainly and say what would be needed. You see totals, never a patient, so never name or describe one. ' +
  'Write for a busy dentist: plain words, short sentences, no jargon, no em dashes. You prepare and the dentist decides: recommend, never announce that something will be done. ' +
  'answer is three to six sentences. firstStep is the one thing to do first, in one sentence. watchOut is the main risk or the figure the answer leans on most, in one sentence.';
const question = (context: string, q: string) => `THE DENTIST ASKS: ${q.replace(/\s+/g, ' ').trim().slice(0, 600)}\n\n${context}`;
/** one answer, from the first model on the ladder */
export async function aiAsk(p: Practice, context: string, q: string): Promise<{ answer: AgentAnswer; by: Answered | null }> { const answer = await write(Answer, chief(p), question(context, q)); return { answer, by: answered }; }
export interface PanelVoice { provider: ProviderKey; name: string; model: string | null; ms: number; score: number; answer: AgentAnswer | null; error: string | null }
/** the same question to every connected model at once, side by side, with the fullest answer marked (the platform's ensemble) */
export async function aiPanel(p: Practice, context: string, q: string): Promise<{ voices: PanelVoice[]; best: ProviderKey | null }> {
  const order = rungs(false); if (!order.length) throw new AiError('No AI model can answer right now. Check the keys in Settings.', 409);
  const voices = await Promise.all(order.map(async (provider): Promise<PanelVoice> => {
    const t0 = Date.now(); const name = providerOf(provider)!.name;
    try {
      if (provider === 'anthropic') { const answer = await writeClaude(Answer, chief(p), question(context, q)); return { provider, name, model: MODEL(), ms: Date.now() - t0, score: scoreReply(JSON.stringify(answer), ['answer', 'firstStep', 'watchOut']), answer, error: null }; }
      const r = await models.text(provider, { system: chief(p), prompt: question(context, q) + jsonRules(Answer), json: true, maxTokens: 3000 }); const parsed = Answer.safeParse(parseModelJSON(r.text));
      if (!parsed.success) return { provider, name, model: r.model, ms: Date.now() - t0, score: 0, answer: null, error: 'It did not reply in the form that was asked for.' };
      return { provider, name, model: r.model, ms: Date.now() - t0, score: scoreReply(r.text, ['answer', 'firstStep', 'watchOut']), answer: parsed.data, error: null };
    } catch (e) { return { provider, name, model: null, ms: Date.now() - t0, score: 0, answer: null, error: explain(e).message }; }
  }));
  const best = [...voices].filter((v) => v.answer).sort((a, b) => b.score - a.score)[0]?.provider ?? null;
  return { voices, best };
}
