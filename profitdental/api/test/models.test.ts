// The frontier-model ladder: which model is chosen for each provider, how each one is asked, and what
// happens when one is out of credit or answers badly. Every provider here is a stand-in: no request
// leaves the machine and no key is real.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_KEY', 'OPENAI_KEY', 'OPENAI_API_KEY', 'GEMINI_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GROK_KEY', 'XAI_API_KEY', 'META_KEY', 'KIMI_KEY', 'MOONSHOT_API_KEY', 'GLM_KEY', 'ZAI_API_KEY', 'PROFITDENTAL_AI', 'PROFITDENTAL_AI_ORDER', 'OPENAI_MODEL', 'GEMINI_MODEL', 'GROK_MODEL', 'META_MODEL'];
for (const k of KEYS) delete process.env[k];

const { createModels, ladder, rank, keyFor, scoreReply, PROVIDERS, ModelError } = await import('../src/lib/models.js');
const { setModels, aiStatus, aiAsk, aiPanel, aiDemand, AiError } = await import('../src/lib/ai.js');
const { SAMPLE_PRACTICE } = await import('../src/lib/demo.js');

type Call = { host: string; path: string; method: string; headers: Record<string, string>; body: any };
type Handler = (c: Call) => { status?: number; json: unknown } | undefined;
/** a stand-in internet: each host answers through its handler, and every request is remembered */
function net(handlers: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url)); const c: Call = { host: u.host, path: u.pathname, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(c); const r = handlers[u.host]?.(c) ?? { status: 404, json: { error: { message: 'not found' } } };
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { calls, fetchFn };
}
const quiet = { info() {}, warn() {} };
const chatReply = (content: string, finish = 'stop') => ({ json: { choices: [{ message: { content }, finish_reason: finish }] } });
const ANSWER = JSON.stringify({ answer: 'Fill the open hygiene hours first, from the overdue cleaning list, before paying for new-patient ads.', firstStep: 'Text the overdue cleaning list this week.', watchOut: 'The plan leans on the share of patients who book when asked.' });
/** an OpenAI-shaped provider: a listing, then chat completions */
const openaiLike = (ids: (string | { id: string; created?: number })[], reply: (c: Call) => { status?: number; json: unknown }): Handler => (c) =>
  c.path === '/v1/models' ? { json: { data: ids.map((x) => (typeof x === 'string' ? { id: x } : x)) } } : c.path === '/v1/chat/completions' ? (c.body.messages[1].content.includes('pong') ? chatReply('pong') : reply(c)) : undefined;

test('each provider is found under the platform\'s key name or the vendor\'s, and the ladder follows the order asked for', () => {
  assert.deepEqual(PROVIDERS.map((p) => p.key), ['anthropic', 'openai', 'gemini', 'grok', 'meta', 'kimi', 'glm']);
  assert.deepEqual(ladder({}), []);
  assert.equal(keyFor('openai', { OPENAI_API_KEY: 'vendor-name' }), 'vendor-name'); assert.equal(keyFor('gemini', { GEMINI_KEY: 'platform-name' }), 'platform-name'); assert.equal(keyFor('grok', {}), '');
  assert.deepEqual(ladder({ GEMINI_KEY: 'g', OPENAI_KEY: 'o', ANTHROPIC_API_KEY: 'a' }), ['anthropic', 'openai', 'gemini'], 'Claude first unless told otherwise');
  assert.deepEqual(ladder({ GEMINI_KEY: 'g', OPENAI_KEY: 'o', GLM_KEY: 'z', PROFITDENTAL_AI_ORDER: 'glm, gemini, nonsense' }), ['glm', 'gemini', 'openai']);
  assert.deepEqual(ladder({ PROFITDENTAL_AI: 'on' }), ['anthropic'], 'Claude through another credential the SDK knows');
});

test('the newest full model is chosen from what the key can list: no small, preview, image or coding lines', () => {
  assert.deepEqual(rank(['gpt-4o', 'gpt-5.2-mini', 'gpt-5.2', 'gpt-5', 'gpt-5.2-2026-01-15', 'gpt-image-2', 'gpt-5.3-codex', 'text-embedding-3-large', 'gpt-5.4-preview'], 'openai').slice(0, 2), ['gpt-5.2', 'gpt-5.2-2026-01-15']);
  assert.equal(rank(['gemini-2.5-flash', 'gemini-3.1-pro-preview', 'gemini-2.5-pro', 'gemini-3.1-flash-lite'], 'gemini')[0], 'gemini-3.1-pro-preview', 'Gemini\'s flagship is a preview for months');
  assert.equal(rank(['grok-3', 'grok-4.1-fast', 'grok-4.1', 'grok-4'], 'grok')[0], 'grok-4.1');
  assert.ok(!rank(['muse-spark-1.3', 'muse-spark-1.3-contributor'], 'meta').includes('muse-spark-1.3-contributor'), 'the tier that trains on what is sent is never used');
  assert.equal(rank([{ id: 'gpt-5.2', created: 100 }, { id: 'orion-1', created: 200 }], 'openai')[0], 'orion-1', 'a brand-new line the code has never heard of still goes first when it is newer');
});

test('a model is proven with a one-line call before it is kept, and asked the way its line expects', async () => {
  const { calls, fetchFn } = net({ 'api.openai.com': openaiLike(['gpt-5.2', 'gpt-4o', 'gpt-5.2-mini'], () => chatReply(ANSWER)) });
  const m = createModels({ env: { OPENAI_KEY: 'sk-test' }, fetchFn, log: quiet });
  const r = await m.text('openai', { system: 'You are brief.', prompt: 'Answer in JSON.', json: true, maxTokens: 1000 });
  assert.equal(r.model, 'gpt-5.2'); assert.equal(r.text, ANSWER); assert.equal(r.searched, false);
  assert.deepEqual(calls.map((c) => c.path), ['/v1/models', '/v1/chat/completions', '/v1/chat/completions'], 'list, prove, ask');
  for (const c of calls) assert.equal(c.headers.Authorization, 'Bearer sk-test');
  const asked = calls[2]!.body; assert.equal(asked.model, 'gpt-5.2'); assert.equal(asked.max_completion_tokens, 3500); assert.equal(asked.reasoning_effort, 'low'); assert.equal(asked.temperature, undefined); assert.deepEqual(asked.response_format, { type: 'json_object' });
  assert.deepEqual(asked.messages.map((x: { role: string }) => x.role), ['system', 'user']);
  await m.text('openai', { system: 's', prompt: 'again' }); assert.equal(calls.filter((c) => c.path === '/v1/models').length, 1, 'the choice is kept for six hours, not made on every call');
  assert.equal(m.picks().openai!.picked, 'gpt-5.2'); assert.equal(m.picks().openai!.source, 'listing');

  /* the listing's first choice does not answer: the next one that does is kept, and the reason is on record */
  const second = net({ 'api.x.ai': (c) => c.path === '/v1/models' ? { json: { data: [{ id: 'grok-5' }, { id: 'grok-4.1' }] } } : c.body.model === 'grok-5' ? { status: 404, json: { error: { message: 'model grok-5 is not available to this key' } } } : chatReply('pong') });
  const g = createModels({ env: { GROK_KEY: 'xai-test' }, fetchFn: second.fetchFn, log: quiet });
  assert.equal(await g.model('grok'), 'grok-4.1'); assert.deepEqual(g.picks().grok!.tried.map((t) => t.ok), [false, true]);
  const fixed = createModels({ env: { OPENAI_KEY: 'k', OPENAI_MODEL: 'gpt-pinned' }, fetchFn: net({}).fetchFn, log: quiet }); assert.equal(await fixed.model('openai'), 'gpt-pinned', 'a model named in the environment is used as given');
});

test('Gemini, Kimi and GLM are each asked in their own way', async () => {
  const { calls, fetchFn } = net({
    'generativelanguage.googleapis.com': (c) => c.method === 'GET' ? { json: { models: [{ name: 'models/gemini-3.1-pro-preview', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-embedding-1', supportedGenerationMethods: ['embedContent'] }] } }
      : c.body.tools ? { json: { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: '{"signals":[]}' }] }, finishReason: 'STOP', groundingMetadata: { webSearchQueries: ['dentist demand'], groundingChunks: [{ web: { uri: 'https://example.org/a', title: 'A' } }] } }] } }
      : { json: { candidates: [{ content: { parts: [{ text: 'pong' }] }, finishReason: 'STOP' }] } },
    'api.moonshot.ai': (c) => c.path === '/v1/models' ? { json: { data: [{ id: 'kimi-k2' }, { id: 'kimi-k3' }, { id: 'kimi-k3-code' }] } } : chatReply('from ' + c.body.model),
    'api.z.ai': (c) => c.path.includes('/coding/') ? { status: 403, json: { error: { message: 'this key has no coding plan' } } } : chatReply('from ' + c.body.model),
  });
  const m = createModels({ env: { GEMINI_KEY: 'g-key', KIMI_KEY: 'k-key', GLM_KEY: 'z-key' }, fetchFn, log: quiet });
  const r = await m.text('gemini', { system: 'Research.', prompt: 'What do patients look for?', search: true });
  assert.equal(r.model, 'gemini-3.1-pro-preview'); assert.equal(r.text, '{"signals":[]}', 'the model\'s own thinking is not part of the answer'); assert.equal(r.searched, true); assert.deepEqual(r.sources, [{ url: 'https://example.org/a', title: 'A' }]);
  const gem = calls.filter((c) => c.host.startsWith('generativelanguage')); for (const c of gem) { assert.equal(c.headers['x-goog-api-key'], 'g-key', 'the key rides in a header'); assert.ok(!c.path.includes('g-key')); }
  assert.deepEqual(gem[gem.length - 1]!.body.tools, [{ google_search: {} }]); assert.equal(gem[gem.length - 1]!.body.systemInstruction.parts[0].text, 'Research.');
  assert.equal((await m.text('kimi', { system: 's', prompt: 'p' })).text, 'from kimi-k3', 'the newest general line, not the coding one');
  assert.equal((await m.text('glm', { system: 's', prompt: 'p' })).text, 'from glm-5.2'); assert.deepEqual(calls.filter((c) => c.host === 'api.z.ai').map((c) => c.path), ['/api/coding/paas/v4/chat/completions', '/api/coding/paas/v4/chat/completions', '/api/paas/v4/chat/completions'], 'the plan\'s address first, then the general one');
  await assert.rejects(m.text('kimi', { system: 's', prompt: 'p', search: true }), /cannot search the web here/);
  await assert.rejects(m.text('meta', { system: 's', prompt: 'p' }), /no key/);
});

test('a provider that is out of credit is left out for ten minutes, then tried again', async () => {
  let t = 1_000_000; const { fetchFn } = net({ 'api.openai.com': openaiLike(['gpt-5.2'], () => ({ status: 429, json: { error: { message: 'You exceeded your current quota: insufficient_quota' } } })) });
  const m = createModels({ env: { OPENAI_KEY: 'k' }, fetchFn, now: () => t, log: quiet });
  await assert.rejects(m.text('openai', { system: 's', prompt: 'write' }), (e: Error & { outOfService: boolean }) => e instanceof ModelError && e.outOfService);
  assert.equal(m.resting('openai'), true); t += 9 * 60_000; assert.equal(m.resting('openai'), true); t += 2 * 60_000; assert.equal(m.resting('openai'), false);
});

test('the ladder passes over a model that fails and says who answered and who did not', async () => {
  const { calls, fetchFn } = net({
    'api.openai.com': openaiLike(['gpt-5.2'], () => ({ status: 429, json: { error: { message: 'insufficient_quota' } } })),
    'api.x.ai': (c) => c.path === '/v1/responses' ? { json: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"signals":[]}' }] }] } }
      : openaiLike(['grok-4.1'], () => chatReply('Sure! Here is my advice: fill the chairs.'))(c),
    'api.moonshot.ai': (c) => c.path === '/v1/models' ? { json: { data: [{ id: 'kimi-k3' }] } } : chatReply('```json\n' + ANSWER + '\n```'),
  });
  process.env.OPENAI_KEY = 'o'; process.env.GROK_KEY = 'x'; process.env.KIMI_KEY = 'k';
  try {
    setModels(createModels({ fetchFn, log: quiet }));
    const before = aiStatus(); assert.equal(before.available, true); assert.deepEqual(before.providers.filter((p) => p.connected).map((p) => [p.key, p.order]), [['openai', 1], ['grok', 2], ['kimi', 3]]);
    assert.match(before.providers.find((p) => p.key === 'gemini')!.note!, /GEMINI_KEY/); assert.equal(before.providers.find((p) => p.key === 'anthropic')!.connected, false);

    const practice = SAMPLE_PRACTICE; const context = 'PLAN: 31 open hygiene hours in the next four weeks. 337 patients overdue for a cleaning.';
    const { answer, by } = await aiAsk(practice, context, 'Should I buy ads or call my overdue patients?');
    assert.match(answer.firstStep, /overdue cleaning list/); assert.equal(by!.provider, 'kimi'); assert.equal(by!.model, 'kimi-k3'); assert.equal(by!.fallback, true);
    assert.deepEqual(by!.passed.map((p) => p.provider), ['GPT', 'Grok']); assert.match(by!.passed[0]!.why, /quota/); assert.match(by!.passed[1]!.why, /form that was asked for/);
    const prompt = calls.filter((c) => c.host === 'api.moonshot.ai' && c.method === 'POST')[0]!.body.messages; assert.match(prompt[1].content, /JSON Schema/); assert.match(prompt[1].content, /337 patients overdue/); assert.match(prompt[0].content, /never a patient/);
    const after = aiStatus(); assert.equal(after.providers.find((p) => p.key === 'openai')!.resting, true); assert.equal(after.last!.provider, 'kimi');

    /* the panel: every model that is not resting, side by side, with the fullest answer marked */
    const panel = await aiPanel(practice, context, 'Should I buy ads or call my overdue patients?');
    assert.deepEqual(panel.voices.map((v) => v.provider), ['grok', 'kimi'], 'the one out of credit sits this out'); assert.equal(panel.best, 'kimi');
    assert.equal(panel.voices[0]!.answer, null); assert.match(panel.voices[0]!.error!, /form that was asked for/); assert.ok(panel.voices[1]!.score > 60);

    /* research needs a model that searched: Kimi cannot here and GPT is resting, so Grok is asked, and an answer from memory is refused */
    await assert.rejects(aiDemand(practice), (e: Error) => e instanceof AiError && /Grok answered without searching the web/.test(e.message));
    const asked = calls.filter((c) => c.path === '/v1/responses'); assert.equal(asked.length, 1); assert.equal(asked[0]!.host, 'api.x.ai'); assert.deepEqual(asked[0]!.body.tools, [{ type: 'web_search' }]);
  } finally { for (const k of ['OPENAI_KEY', 'GROK_KEY', 'KIMI_KEY']) delete process.env[k]; setModels(null); }
  assert.equal(aiStatus().available, false); assert.match(aiStatus().reason!, /ANTHROPIC_API_KEY/);
});

test('a reply is scored on whether it carries what was asked for', () => {
  assert.equal(scoreReply('', ['answer']), 0); assert.equal(scoreReply('I would rather not say anything useful.', ['answer']), 0);
  assert.ok(scoreReply(ANSWER, ['answer', 'firstStep', 'watchOut']) > scoreReply(JSON.stringify({ answer: 'Fill the open hygiene hours first.' }) + ' '.repeat(10), ['answer', 'firstStep', 'watchOut']));
});
