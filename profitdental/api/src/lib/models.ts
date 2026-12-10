// The frontier models ProfitDental can write and research with, connected the way the Centauri agent of
// the P360 platform connects them (functions/model-picker.js, agent-tier.js, agentEnsemble.js, index.js):
//
//   Claude (Anthropic) · GPT (OpenAI) · Gemini (Google) · Grok (xAI) · Muse (Meta) · Kimi (Moonshot) · GLM (Z.ai)
//
//   keys      the platform's environment names, so the same secrets work: ANTHROPIC_KEY, OPENAI_KEY, GEMINI_KEY,
//             GROK_KEY, META_KEY, KIMI_KEY, GLM_KEY (the vendors' usual names are read too)
//   picker    no model name is typed here. Each provider's own listing is asked what exists today, the strongest
//             general chat model is ranked first, and a pick is PROVEN with a one-line call before it is used and
//             kept for six hours. OPENAI_MODEL, GEMINI_MODEL, GROK_MODEL and META_MODEL override it.
//   ladder    a call starts on the first connected provider (PROFITDENTAL_AI_ORDER, else the order above) and
//             walks down when that one cannot answer. An answer counts only if it can be trusted for the call:
//             not empty, not cut off, the JSON that was asked for, and searched on the web when research was
//             asked. A provider that says it is out of credit is rested for ten minutes.
//   panel     every connected model answers the same question side by side (the platform's ensemble)
//
// Claude itself is called through Anthropic's SDK in ai.ts; this file is the other six, over plain HTTPS.
// The same rule holds for every one of them: a prompt carries the practice profile and totals, never a patient.
export type ProviderKey = 'anthropic' | 'openai' | 'gemini' | 'grok' | 'meta' | 'kimi' | 'glm';
type Family = 'openai' | 'grok' | 'gemini' | 'meta';
type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;
interface Log { info?(...a: unknown[]): void; warn?(...a: unknown[]): void }

export const PROVIDERS: { key: ProviderKey; name: string; maker: string; keys: string[]; searches: boolean }[] = [
  { key: 'anthropic', name: 'Claude', maker: 'Anthropic', keys: ['ANTHROPIC_API_KEY', 'ANTHROPIC_KEY', 'ANTHROPIC_AUTH_TOKEN'], searches: true },
  { key: 'openai', name: 'GPT', maker: 'OpenAI', keys: ['OPENAI_KEY', 'OPENAI_API_KEY'], searches: true },
  { key: 'gemini', name: 'Gemini', maker: 'Google', keys: ['GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'], searches: true },
  { key: 'grok', name: 'Grok', maker: 'xAI', keys: ['GROK_KEY', 'XAI_API_KEY'], searches: true },
  { key: 'meta', name: 'Muse', maker: 'Meta', keys: ['META_KEY'], searches: false },
  { key: 'kimi', name: 'Kimi', maker: 'Moonshot', keys: ['KIMI_KEY', 'MOONSHOT_API_KEY'], searches: false },
  { key: 'glm', name: 'GLM', maker: 'Z.ai', keys: ['GLM_KEY', 'ZAI_API_KEY'], searches: false },
];
export const providerOf = (k: string) => PROVIDERS.find((p) => p.key === k) ?? null;
export const keyFor = (provider: ProviderKey, env: Env = process.env): string => { for (const k of providerOf(provider)!.keys) if (env[k]) return env[k]!; return ''; };
/** the providers with a key, in the order a call tries them */
export function ladder(env: Env = process.env): ProviderKey[] {
  const want = (env.PROFITDENTAL_AI_ORDER || '').split(',').map((s) => s.trim().toLowerCase()).filter((s): s is ProviderKey => PROVIDERS.some((p) => p.key === s));
  const order = [...new Set([...want, ...PROVIDERS.map((p) => p.key)])];
  return order.filter((k) => !!keyFor(k, env) || (k === 'anthropic' && env.PROFITDENTAL_AI === 'on'));
}

/* ── the model picker (the platform's, as it stands) ─────────────────────────────────────────────── */
export const FALLBACK: Record<Family, string> = { openai: 'gpt-4o', grok: 'grok-3', gemini: 'gemini-2.5-pro', meta: 'muse-spark-1.3' };
const PICK_TTL_MS = 6 * 60 * 60 * 1000, MAX_PROBES = 4;
const SKIP = /(^|-)(mini|nano|fast|lite|vision|image|audio|realtime|search|embed|embedding|tts|whisper|transcribe|moderation|codex|code|instruct|chat-latest|deep-research|computer-use|non-reasoning|reasoning|beta|live|thinking|8b|exp|dall-e|babbage|davinci|contributor|voice)(-|$)|latest$/i;
/* "contributor" is Meta's cheaper tier, where what is sent is used to improve Meta's products: a practice's numbers never go there */
const PREVIEW = /(^|-)preview(-|$)/i;   // skipped everywhere except gemini, whose flagship is a preview for months
const FAMILY: Record<Family, RegExp> = { openai: /^gpt-(\d+)(?:\.(\d+))?[a-z]?(?:$|-)/, grok: /^grok-(\d+)(?:\.(\d+))?(?:$|-)/, gemini: /^gemini-(\d+)(?:\.(\d+))?(?:$|-)/, meta: /^muse-(?:[a-z]+-)?(\d+)(?:\.(\d+))?(?:$|-)/ };
export function versionOf(id: string, family: Family): [number, number] | null { const m = String(id).match(FAMILY[family]); return m ? [Number(m[1]), Number(m[2] || 0)] : null; }
function tierOf(id: string, family: Family) { if (family === 'gemini') return /flash/.test(id) ? 1 : 2; if (family === 'meta') return /wonder/.test(id) ? 3 : /spark/.test(id) ? 2 : /glimmer/.test(id) ? 0 : 1; return 1; }
type Listed = string | { id: string; created?: number };
/** every usable candidate from a listing, best first: known lines by tier and version, a brand-new line ahead when it is newer */
export function rank(list: Listed[], family: Family): string[] {
  const items = (list || []).map((x) => (typeof x === 'string' ? { id: x, created: 0 } : { id: x.id, created: Number(x.created) || 0 }));
  const known: { id: string; created: number; v: [number, number]; tier: number; preview: boolean; dated: boolean }[] = []; const unknown: { id: string; created: number }[] = [];
  for (const it of items) {
    if (!it.id || SKIP.test(it.id)) continue;
    const preview = PREVIEW.test(it.id); if (preview && family !== 'gemini') continue;
    const v = versionOf(it.id, family);
    if (v) known.push({ ...it, v, tier: tierOf(it.id, family), preview, dated: /-\d{4}-\d{2}-\d{2}$|-\d{4}$|-\d{8}$/.test(it.id) });
    else if (family !== 'gemini' && it.created) unknown.push(it);
  }
  const cmp = (a: (typeof known)[number], b: (typeof known)[number]) => a.tier - b.tier || a.v[0] - b.v[0] || a.v[1] - b.v[1] || (b.preview ? 1 : 0) - (a.preview ? 1 : 0) || (b.dated ? 1 : 0) - (a.dated ? 1 : 0);
  known.sort((a, b) => cmp(b, a)); unknown.sort((a, b) => b.created - a.created);
  const out = known.map((k) => k.id); const best = known[0];
  for (const u of unknown.reverse()) if (!best || u.created > (best.created || 0)) out.unshift(u.id);
  return [...new Set(out)];
}
export interface Pick { picked: string | null; source: 'env' | 'listing' | 'stale' | 'fallback' | null; listed: number; tried: { id: string; ok: boolean; error?: string }[]; error: string | null; at: number }

/* ── the calls ───────────────────────────────────────────────────────────────────────────────────── */
export interface TextRequest { system: string; prompt: string; maxTokens?: number; json?: boolean; search?: boolean }
export interface TextReply { text: string; model: string; searched: boolean; sources: { title: string; url: string }[]; truncated: boolean }
export class ModelError extends Error { constructor(message: string, readonly outOfService = false) { super(message); } }
const OUT_OF_SERVICE = /no credits|credit balance|insufficient[_ ]quota|billing|usage limits?|quota exceeded|payment required/i;
/* a field the provider does not take (JSON mode, a tool): dropped and the call made again, as the platform does */
const REJECTS = /tool|search|unknown|unrecognized|unsupported|invalid|not supported|parameter|field|response_format|json/i;
const REASONS = /^(gpt-[5-9]|gpt-\d{2,}|o\d)/, REASONING_HEADROOM = 2500;
const REST_MS = 10 * 60 * 1000;

export interface Models {
  /** one answer from one provider; throws ModelError with the provider's own reason */
  text(provider: Exclude<ProviderKey, 'anthropic'>, req: TextRequest): Promise<TextReply>;
  /** the model a provider would answer with now (discovered and proven), or why none */
  model(provider: Exclude<ProviderKey, 'anthropic'>): Promise<string>;
  resting(provider: ProviderKey): boolean; rest(provider: ProviderKey): void;
  picks(): Partial<Record<ProviderKey, Pick>>;
}

export function createModels({ env = process.env, fetchFn = fetch, now = () => Date.now(), log = console as Log, timeoutMs = 90_000 }: { env?: Env; fetchFn?: Fetch; now?: () => number; log?: Log; timeoutMs?: number } = {}): Models {
  const cache = new Map<string, { id: string; at: number }>(); const diag: Partial<Record<ProviderKey, Pick>> = {}; const rested = new Map<ProviderKey, number>();
  const metaHost = (env.META_API_HOST || 'api.meta.ai').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const HOST: Record<Exclude<ProviderKey, 'anthropic' | 'gemini'>, string> = { openai: 'api.openai.com', grok: 'api.x.ai', meta: metaHost, kimi: 'api.moonshot.ai', glm: 'api.z.ai' };

  async function http(method: 'GET' | 'POST', url: string, headers: Record<string, string>, body?: unknown, ms = timeoutMs): Promise<Record<string, unknown>> {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetchFn(url, { method, signal: ctl.signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const raw = await res.text(); let d: Record<string, unknown>;
      try { d = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}; } catch { throw new ModelError(`HTTP ${res.status}: ${raw.slice(0, 80)}`); }
      if (!d.error && res.status >= 400) d.error = { message: `HTTP ${res.status}` };
      return d;
    } catch (e) { if (e instanceof ModelError) throw e; throw new ModelError((e as Error).name === 'AbortError' ? 'the model did not answer in time' : `could not reach the model (${(e as Error).message})`); }
    finally { clearTimeout(timer); }
  }
  const errText = (d: Record<string, unknown>) => { const e = d.error as { message?: string } | string | undefined; return e ? (typeof e === 'string' ? e : e.message || JSON.stringify(e)) : ''; };
  const fail = (provider: ProviderKey, msg: string): never => { const out = OUT_OF_SERVICE.test(msg); if (out) rested.set(provider, now()); throw new ModelError(`${providerOf(provider)!.name}: ${msg.slice(0, 240)}`, out); };
  const bearer = (provider: ProviderKey) => ({ Authorization: 'Bearer ' + keyFor(provider, env) });

  /* the request body the model line accepts: the newer OpenAI lines take max_completion_tokens, reason before they answer
     (so the budget carries headroom) and only the default temperature */
  function chatBody(provider: ProviderKey, model: string, req: TextRequest, tokens: number) {
    const messages = [{ role: 'system', content: req.system }, { role: 'user', content: req.prompt }];
    if (provider !== 'openai') return { model, max_tokens: tokens, temperature: 0.2, messages };
    const v = versionOf(model, 'openai'); if (v && v[0] <= 4) return { model, max_tokens: tokens, temperature: 0.2, messages };
    return { model, max_completion_tokens: tokens + REASONING_HEADROOM, ...(REASONS.test(model) ? { reasoning_effort: 'low' } : {}), messages };
  }
  function chatText(d: Record<string, unknown>): { text: string; truncated: boolean } {
    const ch = (d.choices as { message?: { content?: string; refusal?: string }; finish_reason?: string }[] | undefined)?.[0]; const text = (ch?.message?.content || '').trim();
    if (text) return { text, truncated: ch?.finish_reason === 'length' };
    if (ch?.finish_reason === 'length') throw new ModelError('empty reply: the reasoning used the whole token budget');
    if (ch?.message?.refusal) throw new ModelError(`refusal: ${String(ch.message.refusal).slice(0, 120)}`);
    throw new ModelError(`empty reply (finish_reason ${ch?.finish_reason || 'none'})`);
  }
  async function chat(provider: Exclude<ProviderKey, 'anthropic' | 'gemini'>, model: string, req: TextRequest, path = '/v1/chat/completions'): Promise<TextReply> {
    const tokens = req.maxTokens ?? 4000; const base = chatBody(provider, model, req, tokens);
    /* JSON mode first where it is asked for; a provider that rejects the field is asked again without it */
    const layers: Record<string, unknown>[] = req.json ? [{ response_format: { type: 'json_object' } }, {}] : [{}];
    let last = '';
    for (const extra of layers) {
      const d = await http('POST', `https://${HOST[provider]}${path}`, bearer(provider), { ...base, ...extra }); const err = errText(d);
      if (!err) { const t = chatText(d); return { ...t, model, searched: false, sources: [] }; }
      last = err; if (!REJECTS.test(err)) break;
    }
    return fail(provider, last);
  }
  /* OpenAI and xAI put web search on their Responses API, not on chat completions */
  async function responses(provider: 'openai' | 'grok', model: string, req: TextRequest): Promise<TextReply> {
    const body: Record<string, unknown> = { model, instructions: req.system, input: req.prompt, tools: [{ type: 'web_search' }], max_output_tokens: (req.maxTokens ?? 4000) + REASONING_HEADROOM, ...(provider === 'openai' && REASONS.test(model) ? { reasoning: { effort: 'low' } } : {}) };
    const d = await http('POST', `https://${HOST[provider]}/v1/responses`, bearer(provider), body); const err = errText(d); if (err) return fail(provider, err);
    const output = (d.output as { type: string; content?: { type: string; text?: string; annotations?: { type: string; url?: string; title?: string }[] }[] }[] | undefined) ?? [];
    const parts = output.filter((o) => o.type === 'message').flatMap((m) => m.content ?? []).filter((c) => c.type === 'output_text'); const text = parts.map((c) => c.text || '').join('').trim();
    if (!text) throw new ModelError(`${providerOf(provider)!.name}: empty reply${d.status === 'incomplete' ? ' (cut short)' : ''}`);
    const seen = new Map<string, string>(); for (const c of parts) for (const a of c.annotations ?? []) if (a.type === 'url_citation' && a.url) seen.set(a.url, a.title || a.url);
    return { text, model, searched: output.some((o) => o.type === 'web_search_call'), sources: [...seen].slice(0, 8).map(([url, title]) => ({ url, title })), truncated: d.status === 'incomplete' };
  }
  async function gemini(model: string, req: TextRequest): Promise<TextReply> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`; const key = { 'x-goog-api-key': keyFor('gemini', env) };
    const base = { systemInstruction: { parts: [{ text: req.system }] }, contents: [{ role: 'user', parts: [{ text: req.prompt }] }] };
    const cfg = { maxOutputTokens: (req.maxTokens ?? 4000) + REASONING_HEADROOM, temperature: 0.2 };
    /* search and JSON mode do not go together on Gemini: research asks for JSON in the prompt instead */
    const layers: Record<string, unknown>[] = req.search ? [{ tools: [{ google_search: {} }], generationConfig: cfg }] : req.json ? [{ generationConfig: { ...cfg, responseMimeType: 'application/json' } }, { generationConfig: cfg }] : [{ generationConfig: cfg }];
    let last = '';
    for (const extra of layers) {
      const d = await http('POST', url, key, { ...base, ...extra }); const err = errText(d);
      if (err) { last = err; if (REJECTS.test(err)) continue; break; }
      const cand = (d.candidates as { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[]; webSearchQueries?: string[] } }[] | undefined)?.[0];
      const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
      if (!text) throw new ModelError(`Gemini: empty reply (finishReason ${cand?.finishReason || 'none'})`);
      const g = cand?.groundingMetadata; const sources = (g?.groundingChunks ?? []).filter((c) => c.web?.uri).slice(0, 8).map((c) => ({ url: c.web!.uri!, title: c.web!.title || c.web!.uri! }));
      return { text, model, searched: !!g && ((g.webSearchQueries?.length ?? 0) > 0 || sources.length > 0), sources, truncated: cand?.finishReason === 'MAX_TOKENS' };
    }
    return fail('gemini', last);
  }

  /* what each provider lists today */
  const LIST: Record<Family, () => Promise<Listed[]>> = {
    openai: async () => { const d = await http('GET', 'https://api.openai.com/v1/models', bearer('openai'), undefined, 8000); if (errText(d)) throw new Error(errText(d)); return ((d.data as { id: string }[]) || []).map((m) => m.id); },
    grok: async () => { const d = await http('GET', 'https://api.x.ai/v1/models', bearer('grok'), undefined, 8000); if (errText(d)) throw new Error(errText(d)); return (((d.data ?? d.models) as { id: string }[]) || []).map((m) => m.id); },
    meta: async () => { const d = await http('GET', `https://${metaHost}/v1/models`, bearer('meta'), undefined, 8000); if (errText(d)) throw new Error(errText(d)); return (((d.data ?? d.models) as { id: string; created?: number }[]) || []).map((m) => (m.created ? { id: m.id, created: m.created } : m.id)); },
    gemini: async () => { const d = await http('GET', 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': keyFor('gemini', env) }, undefined, 8000); if (errText(d)) throw new Error(errText(d));
      return ((d.models as { name: string; supportedGenerationMethods?: string[] }[]) || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, '')); },
  };
  const PROBE: TextRequest = { system: 'You answer in one word.', prompt: 'Reply with the single word pong.', maxTokens: 64 };
  const probe = (family: Family, id: string) => (family === 'gemini' ? gemini(id, PROBE) : chat(family, id, PROBE));
  const OVERRIDE: Record<Family, string> = { openai: 'OPENAI_MODEL', grok: 'GROK_MODEL', gemini: 'GEMINI_MODEL', meta: 'META_MODEL' };
  /** the newest strongest model the key can use, proven with a one-line call before it is kept */
  async function pick(family: Family): Promise<string> {
    const override = env[OVERRIDE[family]]; if (override) { diag[family] = { picked: override, source: 'env', listed: 0, tried: [], error: null, at: now() }; return override; }
    const c = cache.get(family); if (c && now() - c.at < PICK_TTL_MS) return c.id;
    const d: Pick = { picked: null, source: null, listed: 0, tried: [], error: null, at: now() }; let candidates: string[] = [];
    try { const ids = await LIST[family](); d.listed = ids.length; candidates = rank(ids, family); } catch (e) { d.error = `listing failed: ${String((e as Error).message).slice(0, 160)}`; log.warn?.(`[models] ${family} ${d.error}`); }
    /* candidates best first, then the last good pick (it answered once), then the fallback name */
    const walk = [...candidates.slice(0, MAX_PROBES), c?.id, FALLBACK[family]].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
    for (const id of walk) {
      try { await probe(family, id); d.tried.push({ id, ok: true }); } catch (e) { d.tried.push({ id, ok: false, error: String((e as Error).message).slice(0, 160) }); if (e instanceof ModelError && e.outOfService) break; continue; }
      d.picked = id; d.source = candidates.includes(id) ? 'listing' : id === c?.id ? 'stale' : 'fallback'; cache.set(family, { id, at: now() }); diag[family] = d;
      log.info?.(`[models] ${family} -> ${id} (${d.listed} listed, probed)`); return id;
    }
    /* nothing answered: say so, and do not keep it, so the next call tries again */
    d.error = d.error ?? (d.tried[d.tried.length - 1]?.error || 'no model answered'); diag[family] = d;
    throw new ModelError(`${providerOf(family)!.name}: no model answered (${d.error})`);
  }
  /* Kimi: the account's own listing, newest line first; GLM: the two current lines, on the plan's endpoint and then the general one */
  async function kimiModels(): Promise<string[]> {
    const c = cache.get('kimi-list'); if (c && now() - c.at < PICK_TTL_MS) return c.id.split(',');
    const d = await http('GET', 'https://api.moonshot.ai/v1/models', bearer('kimi'), undefined, 8000); if (errText(d)) return fail('kimi', errText(d));
    const ids = ((d.data as { id: string }[]) || []).map((m) => m.id); if (!ids.length) throw new ModelError('Kimi: no models on the account');
    const score = (id: string) => (/k3/.test(id) ? 5 : /k2/.test(id) ? 4 : /latest/.test(id) ? 3 : /kimi/.test(id) ? 2 : 1) - (/-code|coding|vision|audio/.test(id) ? 3 : 0);
    ids.sort((a, b) => score(b) - score(a) || b.localeCompare(a)); cache.set('kimi-list', { id: ids.join(','), at: now() }); return ids;
  }
  const GLM_PATHS = ['/api/coding/paas/v4/chat/completions', '/api/paas/v4/chat/completions'], GLM_MODELS = ['glm-5.2', 'glm-4.7'];
  async function firstThatAnswers(provider: 'kimi' | 'glm', tries: [model: string, path?: string][], req: TextRequest): Promise<TextReply> {
    let last: unknown = null; const tried: Pick['tried'] = [];
    for (const [model, path] of tries) { try { const r = await chat(provider, model, req, path); diag[provider] = { picked: model, source: 'listing', listed: tries.length, tried: [...tried, { id: model, ok: true }], error: null, at: now() }; return r; } catch (e) { last = e; tried.push({ id: model, ok: false, error: String((e as Error).message).slice(0, 160) }); if (e instanceof ModelError && e.outOfService) break; } }
    diag[provider] = { picked: null, source: null, listed: tries.length, tried, error: String((last as Error)?.message ?? 'no model answered'), at: now() };
    throw last instanceof Error ? last : new ModelError(`${providerOf(provider)!.name}: no model answered`);
  }

  return {
    async text(provider, req) {
      if (!keyFor(provider, env)) throw new ModelError(`${providerOf(provider)!.name}: no key`);
      if (req.search && !providerOf(provider)!.searches) throw new ModelError(`${providerOf(provider)!.name} cannot search the web here, so it is not used for research`);
      if (provider === 'kimi') return firstThatAnswers('kimi', (await kimiModels()).slice(0, 4).map((m) => [m]), req);
      if (provider === 'glm') return firstThatAnswers('glm', GLM_PATHS.flatMap((p) => GLM_MODELS.map((m): [string, string] => [m, p])), req);
      const model = await pick(provider);
      if (provider === 'gemini') return gemini(model, req);
      if (req.search && (provider === 'openai' || provider === 'grok')) return responses(provider, model, req);
      return chat(provider, model, req);
    },
    async model(provider) { if (provider === 'kimi') return (await kimiModels())[0]!; if (provider === 'glm') return diag.glm?.picked ?? GLM_MODELS[0]!; return pick(provider); },
    resting: (provider) => { const at = rested.get(provider); return at !== undefined && now() - at < REST_MS; },
    rest: (provider) => { rested.set(provider, now()); },
    picks: () => JSON.parse(JSON.stringify(diag)) as Partial<Record<ProviderKey, Pick>>,
  };
}

/** how well a reply answers a question that asked for JSON with these fields (the platform's ensemble score) */
export function scoreReply(text: string, required: string[]): number {
  if (!text || text.length < 20) return 0; const m = text.match(/\{[\s\S]*\}/); if (!m) return 0; let score = 20;
  try { const obj = JSON.parse(m[0]) as Record<string, unknown>; for (const f of required) if (obj[f] && String(obj[f]).length > 5) score += 20; score += Math.min(text.length / 100, 20); } catch { /* not JSON after all */ }
  return Math.round(score);
}
