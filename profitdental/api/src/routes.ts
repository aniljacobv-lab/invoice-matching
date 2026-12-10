// Every endpoint the app calls. Thin: each one reads the store, runs an engine from lib/ and
// answers. AI endpoints answer 409 with a plain reason when no model is connected.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod/v4';
import type { Store } from './store.js';
import type { Piece, Competitor, LocalEvent, ChannelKey, Practice } from './types.js';
import { SERVICES, FEATURES } from './lib/services.js';
import { metrics, opportunities, aggregateForAI, trends } from './lib/revenue.js';
import type { Warehouse, WarehouseStatus } from './lib/warehouse.js';
import { analyseCompetitors, analyseDemand } from './lib/market.js';
import { PLAYBOOKS, partners, outreachLetter, tipOfDay } from './lib/grow.js';
import { payBenchmarks, hiringReadiness, jobPost, ASSOCIATE_MODELS } from './lib/team.js';
import { buildPlan, planBrief, WORK, type Plan } from './lib/plan.js';
import { strategyView, strategyBrief, PILLARS, CHANNELS, KIND_LABEL, newId, normalizeEvent, mergeEvents, eventPlan, sanitize } from './lib/content.js';
import { buildPiece, checkPiece, newsletterEmailHtml, PRINT_FORMATS, type GenerateRequest } from './lib/templates.js';
import { TOPICS } from './lib/topics.js';
import { suggestIdeas } from './lib/ideas.js';
import { aiStatus, aiPiece, aiIdeas, aiCompetitor, aiDemand, aiEvents, aiPay, AiError } from './lib/ai.js';
import { channelStatuses, publish } from './lib/publish.js';
import { importBook, IMPORT_COLUMNS } from './lib/importer.js';

const todayISO = () => new Date().toISOString().slice(0, 10);
const Channel = z.enum(CHANNELS.map((c) => c.key) as [ChannelKey, ...ChannelKey[]]);
const Generate = z.object({ kind: z.enum(['social', 'newsletter', 'video', 'print']), topicKey: z.string().optional(), title: z.string().max(160).optional(), angle: z.string().max(1200).optional(), pillar: z.string().optional(),
  channels: z.array(Channel).optional(), format: z.enum(['postcard', 'flyer', 'doorhanger', 'referral']).optional(), scheduledFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), eventId: z.string().optional(), useAi: z.boolean().optional() });
const PracticePatch = z.object({ name: z.string().min(1).max(80), doctor: z.string().max(80), city: z.string().min(1).max(60), state: z.string().max(30), phone: z.string().max(30), website: z.string().max(200), bookingUrl: z.string().max(200), tagline: z.string().max(140),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/), accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/), dentists: z.number().int().min(1).max(50), hygienists: z.number().int().min(0).max(100), operatories: z.number().int().min(1).max(100),
  nextNewPatientSlotDays: z.number().int().min(0).max(365), costOfLiving: z.enum(['lower', 'average', 'higher']), services: z.array(z.string()), features: z.array(z.string()), rating: z.number().min(0).max(5), reviewCount: z.number().int().min(0), newPatientOffer: z.string().max(200) }).partial();
const CompetitorIn = z.object({ name: z.string().min(1).max(120), website: z.string().max(300).optional(), distanceMiles: z.number().min(0).max(100).optional(), rating: z.number().min(0).max(5).optional(), reviewCount: z.number().int().min(0).optional(),
  services: z.array(z.string()).optional(), features: z.array(z.string()).optional(), newPatientOffer: z.string().max(240).optional(), postsPerWeek: z.number().int().min(0).max(50).optional(), positioning: z.string().max(400).optional(), notes: z.string().max(1000).optional() });

const PlanAssumptions = z.object({ schedule: z.object({ doctorDays: z.number().min(0.5).max(7), hygieneDays: z.number().min(0.5).max(7), hoursPerDay: z.number().min(1).max(14) }).optional(),
  economics: z.record(z.string(), z.object({ minutes: z.number().int().min(5).max(600), costPct: z.number().min(0).max(0.95) }).nullable()).optional() });

const NO_WAREHOUSE: WarehouseStatus = { configured: false, connected: false, where: '', syncing: false, lastSyncAt: null, lastError: null, tables: [] };

export async function routes(app: FastifyInstance, store: Store, mediaDir: string, { warehouse = null, mirror = async () => null }: { warehouse?: Warehouse | null; mirror?: () => Promise<WarehouseStatus | null> } = {}) {
  const bad = (reply: FastifyReply, message: string, code = 400) => reply.code(code).send({ error: message });
  const needAi = (reply: FastifyReply) => { const s = aiStatus(); if (!s.available) { bad(reply, s.reason || 'AI is not connected.', 409); return false; } return true; };
  const aiFail = (reply: FastifyReply, e: unknown) => bad(reply, e instanceof Error ? e.message : String(e), e instanceof AiError ? e.status : 500);
  /* reading the whole patient book takes a third of a second: the answer is kept until the day or the practice changes */
  let kept: { key: string; t: string; book: ReturnType<Store['book']>; m: ReturnType<typeof metrics>; opps: ReturnType<typeof opportunities> } | null = null;
  const revenue = () => { const t = todayISO(); const key = `${t}|${store.changes}`; if (kept?.key !== key) { const book = store.book(t); kept = { key, t, book, m: metrics(book, t), opps: opportunities(book, store.practice, t, store.contacted) }; } return kept; };
  const demandView = (m = revenue().m) => analyseDemand(store.practice, store.competitors, store.demand, m);
  const view = () => strategyView(store.pieces, todayISO().slice(0, 7), { events: store.events });
  /* the Profit Plan sets the appointment book, the waiting patients, the market and local pay against each other */
  let keptPlan: { key: string; plan: Plan } | null = null;
  const plan = () => { const r = revenue(); if (keptPlan?.key !== r.key) keptPlan = { key: r.key, plan: buildPlan(store.practice, r.book, r.opps, demandView(r.m), payBenchmarks(store.practice).rows, r.t) }; return keptPlan.plan; };
  /** hiring follows the appointment book, so Team & pay and the plan cannot disagree */
  const readiness = () => { const r = revenue(); const p = plan(); const check = (provider: 'hygiene' | 'doctor') => { const s = p.staffing.find((x) => x.provider === provider); return s && { verdict: s.verdict, line: s.lines[0]! }; };
    return hiringReadiness(store.practice, r.m, r.opps.find((o) => o.key === 'recall')?.patients ?? 0, { hygiene: check('hygiene'), doctor: check('doctor') }); };
  /** everything a model may know when it writes: the month's plan, the market, and aggregate practice numbers */
  const aiContext = () => { const r = revenue(); const comp = analyseCompetitors(store.practice, store.competitors); const d = demandView(r.m);
    return `${strategyBrief(view())}\n\nLOCAL MARKET: what sets this practice apart: ${comp.angles.join(' ') || 'not yet known'}. Services local patients want most that this practice offers: ${d.focus.map((x) => x.name).join(', ') || 'unknown'}.\n\n${aggregateForAI(r.book, store.practice, r.t)}\n\n${planBrief(plan())}\n\nTODAY: ${r.t}.`; };

  app.get('/status', async () => ({ ai: aiStatus(), channels: channelStatuses(), sampleBook: store.usingSampleBook, samplePractice: store.practice.sample, storage: store.storage(), warehouse: warehouse?.status() ?? NO_WAREHOUSE }));
  app.get('/catalog', async () => ({ services: SERVICES, features: FEATURES, pillars: PILLARS, channels: CHANNELS, topics: TOPICS.map((t) => ({ key: t.key, title: t.title, pillar: t.pillar })), printFormats: PRINT_FORMATS, kinds: KIND_LABEL, importColumns: IMPORT_COLUMNS }));

  /* the practice */
  app.get('/practice', async () => store.practice);
  app.put('/practice', async (req, reply) => {
    const p = PracticePatch.safeParse(req.body); if (!p.success) return bad(reply, 'Some details could not be saved: ' + p.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; '));
    const next = { ...store.practice, ...p.data, sample: false } as Practice;
    next.services = next.services.filter((k) => SERVICES.some((s) => s.key === k)); next.features = next.features.filter((k) => FEATURES.some((f) => f.key === k));
    store.practice = next; store.save(); return next;
  });
  app.post('/reset', async () => { store.reset(); return { ok: true }; });

  /* today */
  app.get('/today', async () => {
    const r = revenue(); const comp = analyseCompetitors(store.practice, store.competitors); const d = demandView(r.m); const v = view();
    const week = new Date(r.t + 'T00:00:00Z'); week.setUTCDate(week.getUTCDate() + 7); const until = week.toISOString().slice(0, 10);
    const p = plan();
    return { date: r.t, tip: tipOfDay(store.practice), metrics: r.m,
      moves: r.opps.slice(0, 3).map((o) => ({ key: o.key, title: o.title, plain: o.plain, expected: o.expected, patients: o.patients, action: o.action })),
      totalExpected: r.opps.reduce((s, o) => s + o.expected, 0),
      market: { finding: comp.findings[0] ?? null, angle: comp.angles[0] ?? null, focus: d.focus[0] ?? null, toAdd: d.toAdd[0] ?? null },
      content: { glance: v.glance, gaps: v.mix.filter((m) => m.gap > 0).map((m) => ({ name: m.name, gap: m.gap })), dueThisWeek: store.pieces.filter((p) => p.stage !== 'posted' && p.scheduledFor && p.scheduledFor >= r.t && p.scheduledFor <= until).map((p) => ({ id: p.id, title: p.title, kind: p.kind, stage: p.stage, date: p.scheduledFor })), waiting: store.pieces.filter((p) => p.stage === 'ready').length },
      events: store.events.filter((e) => e.status !== 'skip' && e.end >= r.t).slice(0, 2), hiring: readiness()[0],
      plan: { headline: p.headline, moves: p.moves.slice(0, 3), chairs: p.chairs.map((c) => ({ provider: c.provider, label: c.label, pct: c.pct, open: c.open, state: c.state })) } };
  });

  /* patients and revenue */
  app.get('/revenue', async () => { const r = revenue(); return { metrics: r.m, opportunities: r.opps, totalExpected: r.opps.reduce((s, o) => s + o.expected, 0), sample: store.usingSampleBook }; });
  app.post('/revenue/contacted', async (req, reply) => {
    const b = z.object({ key: z.string(), patientId: z.string(), contacted: z.boolean() }).safeParse(req.body); if (!b.success) return bad(reply, 'Missing key or patient.');
    const k = `${b.data.key}:${b.data.patientId}`; if (b.data.contacted) store.contacted[k] = todayISO(); else delete store.contacted[k];
    store.save(); return { ok: true };
  });
  app.post('/patients/import', async (req, reply) => {
    const b = z.object({ patients: z.string().min(1), visits: z.string().optional(), plans: z.string().optional(), appointments: z.string().optional() }).safeParse(req.body); if (!b.success) return bad(reply, 'The patient list is required.');
    const r = importBook(b.data); if (!r.book.patients.length) return bad(reply, `No patients could be read. The patient file needs these columns: ${IMPORT_COLUMNS.patients}.`);
    store.setBook(r.book); store.save(); return { counts: r.counts, skipped: r.skipped };
  });

  /* month by month: asked of BigQuery when the warehouse holds the practice, and worked out here as well, so the two are set side by side */
  app.get('/trends', async () => {
    const r = revenue(); const local = trends(r.book, r.t); const sum = (m: { production: number }[]) => Math.round(m.reduce((s, x) => s + x.production, 0));
    if (!warehouse?.synced()) return { source: 'app', months: local, check: null, note: warehouse ? (warehouse.status().lastError ? `BigQuery could not be reached (${warehouse.status().lastError}), so this was worked out in the app.` : 'BigQuery is still loading, so this was worked out in the app.') : null };
    try { const months = await warehouse.trends(r.t); const a = sum(months), b = sum(local); return { source: 'bigquery', months, check: { agrees: Math.abs(a - b) <= 1, bigquery: a, app: b }, note: null }; }
    catch (e) { return { source: 'app', months: local, check: null, note: `BigQuery did not answer (${e instanceof Error ? e.message.slice(0, 200) : e}), so this was worked out in the app.` }; }
  });
  app.post('/warehouse/sync', async (_req, reply) => { if (!warehouse) return bad(reply, 'BigQuery is not configured. Set PROFITDENTAL_BQ_DATASET.', 409); return (await mirror()) ?? warehouse.status(); });

  /* the profit plan */
  app.get('/plan', async () => ({ ...plan(), sample: store.usingSampleBook }));
  app.put('/plan/assumptions', async (req, reply) => {
    const b = PlanAssumptions.safeParse(req.body); if (!b.success) return bad(reply, 'Those figures could not be saved: ' + b.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; '));
    const economics = { ...(store.practice.economics ?? {}) };
    for (const [key, v] of Object.entries(b.data.economics ?? {})) { const w = WORK.find((x) => x.key === key); if (!w) continue;
      if (v === null || (v.minutes === w.minutes && Math.abs(v.costPct - w.costPct) < 1e-9)) delete economics[key]; else economics[key] = v; }   // back at the starting point is no longer the practice's own figure
    store.practice = { ...store.practice, ...(b.data.schedule ? { schedule: b.data.schedule } : {}), economics };
    store.save(); return { ...plan(), sample: store.usingSampleBook };
  });

  /* competitors */
  app.get('/competitors', async () => ({ competitors: store.competitors, analysis: analyseCompetitors(store.practice, store.competitors) }));
  app.post('/competitors', async (req, reply) => {
    const b = CompetitorIn.safeParse(req.body); if (!b.success) return bad(reply, 'A competitor needs at least a name.');
    const c: Competitor = { id: newId('c'), website: '', distanceMiles: 0, rating: 0, reviewCount: 0, services: [], features: [], newPatientOffer: '', postsPerWeek: 0, positioning: '', ...b.data, source: 'you' };
    store.competitors = [...store.competitors.filter((x) => x.source !== 'sample'), c]; store.save(); return c;
  });
  app.put<{ Params: { id: string } }>('/competitors/:id', async (req, reply) => {
    const b = CompetitorIn.partial().safeParse(req.body); const c = store.competitors.find((x) => x.id === req.params.id); if (!b.success || !c) return bad(reply, 'Competitor not found.', 404);
    Object.assign(c, b.data, { source: c.source === 'sample' ? 'you' : c.source }); store.save(); return c;
  });
  app.delete<{ Params: { id: string } }>('/competitors/:id', async (req) => { store.competitors = store.competitors.filter((c) => c.id !== req.params.id); store.save(); return { ok: true }; });
  app.post<{ Params: { id: string } }>('/competitors/:id/research', async (req, reply) => {
    const c = store.competitors.find((x) => x.id === req.params.id); if (!c) return bad(reply, 'Competitor not found.', 404); if (!needAi(reply)) return reply;
    try { const found = await aiCompetitor(store.practice, c.name, c.website); Object.assign(c, found, { id: c.id, distanceMiles: c.distanceMiles, notes: c.notes }); store.save(); return c; } catch (e) { return aiFail(reply, e); }
  });

  /* what patients want */
  app.get('/demand', async () => ({ ...demandView(), sources: store.demandSources }));
  app.post('/demand/research', async (_req, reply) => {
    if (!needAi(reply)) return reply;
    try { const r = await aiDemand(store.practice); const got = new Set(r.signals.map((s) => s.service)); store.setDemand([...r.signals, ...store.demand.filter((s) => !got.has(s.service))], r.sources); store.save(); return { ...demandView(), sources: store.demandSources }; } catch (e) { return aiFail(reply, e); }
  });

  /* grow */
  app.get('/grow', async () => ({ playbooks: PLAYBOOKS, partners: partners(store.practice, store.competitors), events: store.events.filter((e) => e.end >= todayISO()) }));
  app.post('/grow/letter', async (req, reply) => {
    const b = z.object({ partner: z.string(), toName: z.string().max(120).optional() }).safeParse(req.body); const pt = b.success ? partners(store.practice, store.competitors).find((x) => x.key === b.data.partner) : null;
    if (!b.success || !pt) return bad(reply, 'Unknown partner type.'); return { letter: outreachLetter(store.practice, pt, b.data.toName || '') };
  });
  app.post('/grow/events', async (req, reply) => { const e = normalizeEvent((req.body ?? {}) as object, 'you'); if (!e) return bad(reply, 'An event needs a name and a start date.'); store.events = mergeEvents(store.events.filter((x) => x.source !== 'sample'), [e], 'you'); store.save(); return e; });
  app.put<{ Params: { id: string } }>('/grow/events/:id', async (req, reply) => {
    const e = store.events.find((x) => x.id === req.params.id); const b = z.object({ status: z.enum(['watching', 'attending', 'sponsoring', 'hosting', 'skip']) }).safeParse(req.body);
    if (!e || !b.success) return bad(reply, 'Event not found.', 404); e.status = b.data.status; store.save(); return e;
  });
  app.post<{ Params: { id: string } }>('/grow/events/:id/plan', async (req, reply) => {
    const e = store.events.find((x) => x.id === req.params.id); if (!e) return bad(reply, 'Event not found.', 404);
    const made = eventPlan(e, store.practice.name, todayISO()).map((p) => ({ ...buildPiece({ kind: p.kind, topicKey: p.topic, title: p.title, angle: p.angle, pillar: p.pillar, scheduledFor: p.scheduledFor, eventId: e.id }, store.practice), stage: 'idea' as const }));
    store.pieces = [...made, ...store.pieces]; e.postIds = [...e.postIds, ...made.map((m) => m.id)]; store.save(); return { pieces: made };
  });
  app.post('/grow/events/research', async (_req, reply) => {
    if (!needAi(reply)) return reply;
    try { const found = await aiEvents(store.practice, todayISO(), store.events.map((e) => e.name)); store.events = mergeEvents(store.events.filter((e) => e.source !== 'sample'), found, 'ai-research'); store.save(); return { events: store.events, found: found.length }; } catch (e) { return aiFail(reply, e); }
  });

  /* team and pay */
  app.get('/team', async () => { const r = revenue(); return { pay: payBenchmarks(store.practice), research: store.pay, readiness: readiness(), associateModels: ASSOCIATE_MODELS }; });
  app.post('/team/job-post', async (req, reply) => { const b = z.object({ role: z.string() }).safeParse(req.body); if (!b.success) return bad(reply, 'Choose a role.'); return jobPost(store.practice, b.data.role); });
  app.post('/team/pay-research', async (req, reply) => {
    const b = z.object({ role: z.string() }).safeParse(req.body); const row = b.success ? payBenchmarks(store.practice).rows.find((r) => r.role === b.data.role) : null; if (!row) return bad(reply, 'Choose a role.'); if (!needAi(reply)) return reply;
    try { const r = await aiPay(store.practice, row.title, row.role); store.pay[row.role] = r; store.save(); return r; } catch (e) { return aiFail(reply, e); }
  });

  /* the studio */
  const withChecks = (p: Piece) => ({ ...p, checks: checkPiece(p) });
  app.get('/content', async () => ({ pieces: store.pieces.map(withChecks), strategy: view() }));
  app.get('/content/ideas', async () => { const r = revenue(); return { ideas: suggestIdeas(store.practice, store.pieces, view(), demandView(r.m), r.opps, store.events, r.t) }; });
  app.post('/content/ideas/ai', async (_req, reply) => { if (!needAi(reply)) return reply; try { return { ideas: await aiIdeas(store.practice, aiContext(), store.pieces.map((p) => p.title)) }; } catch (e) { return aiFail(reply, e); } });
  app.post('/content/generate', async (req, reply) => {
    const b = Generate.safeParse(req.body); if (!b.success) return bad(reply, 'Choose what to make and a topic.');
    const { useAi, ...g } = b.data; const greq = g as GenerateRequest;
    if (!greq.topicKey && !greq.title) return bad(reply, 'Pick a topic or type your own.');
    let piece = buildPiece(greq, store.practice); let note = '';
    if (useAi && aiStatus().available) { try { piece = await aiPiece(piece, greq, store.practice, aiContext()); } catch (e) { note = `AI writing did not finish (${e instanceof Error ? e.message : e}). This draft is from the built-in library.`; } }
    store.pieces = [piece, ...store.pieces]; store.save(); return { piece: withChecks(piece), note };
  });
  app.put<{ Params: { id: string } }>('/content/:id', async (req, reply) => {
    const p = store.pieces.find((x) => x.id === req.params.id); if (!p) return bad(reply, 'Piece not found.', 404);
    const b = (req.body ?? {}) as Partial<Piece>;
    if (typeof b.title === 'string') p.title = b.title.slice(0, 160);
    if (typeof b.pillar === 'string' && PILLARS.some((x) => x.key === b.pillar)) p.pillar = b.pillar;
    if (b.scheduledFor === null || b.scheduledFor === '') delete p.scheduledFor; else if (typeof b.scheduledFor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.scheduledFor)) p.scheduledFor = b.scheduledFor;
    if (b.stage && ['idea', 'draft'].includes(b.stage)) p.stage = b.stage;   // approval and publishing have their own endpoints
    if (b.social && p.kind === 'social') p.social = b.social;
    if (b.newsletter && p.kind === 'newsletter') p.newsletter = { ...b.newsletter, html: sanitize(b.newsletter.html) };
    if (b.video && p.kind === 'video') p.video = b.video;
    if (b.print && p.kind === 'print') p.print = b.print;
    if (typeof b.mediaUrl === 'string' && b.mediaUrl.startsWith('/media/')) p.mediaUrl = b.mediaUrl;
    if (p.stage === 'ready' && (b.social || b.newsletter || b.video || b.print)) p.stage = 'draft';   // an edit after approval needs approving again
    store.save(); return withChecks(p);
  });
  app.delete<{ Params: { id: string } }>('/content/:id', async (req) => { store.pieces = store.pieces.filter((p) => p.id !== req.params.id); store.save(); return { ok: true }; });
  app.post<{ Params: { id: string } }>('/content/:id/approve', async (req, reply) => {
    const p = store.pieces.find((x) => x.id === req.params.id); if (!p) return bad(reply, 'Piece not found.', 404);
    const checks = checkPiece(p); const blocks = checks.filter((c) => c.level === 'block'); const warns = checks.filter((c) => c.level === 'warn');
    if (blocks.length) return reply.code(422).send({ error: 'Not ready to approve: ' + blocks.map((c) => c.message).join(' '), checks });
    if (warns.length && !(req.body as { acknowledged?: boolean } | null)?.acknowledged) return reply.code(422).send({ error: 'Please read the notes on this piece and confirm you have checked them.', checks, needsAcknowledgement: true });
    p.stage = 'ready'; store.save(); return withChecks(p);
  });
  app.post<{ Params: { id: string } }>('/content/:id/publish', async (req, reply) => {
    const p = store.pieces.find((x) => x.id === req.params.id); if (!p) return bad(reply, 'Piece not found.', 404);
    if (p.stage !== 'ready' && p.stage !== 'posted') return bad(reply, 'Approve this piece before publishing it.', 409);
    const b = z.object({ channel: z.union([Channel, z.enum(['email', 'print'])]), done: z.boolean().optional() }).safeParse(req.body); if (!b.success) return bad(reply, 'Choose where to publish.');
    const { channel, done } = b.data; const at = new Date().toISOString();
    const mark = (mode: 'direct' | 'manual', ref?: string) => { p.published = [...p.published.filter((x) => x.channel !== channel), { channel, at, mode, ...(ref ? { ref } : {}) }]; p.stage = 'posted'; p.postedAt = at; store.save(); };
    if (channel === 'email' || channel === 'print' || done) { mark('manual'); return { result: { mode: 'manual' }, piece: withChecks(p) }; }   // sent, printed or pasted by hand: recorded as done
    try { const result = await publish(p, channel); if (result.mode === 'direct') mark('direct', result.ref); return { result, piece: withChecks(p) }; }
    catch (e) { return bad(reply, `${CHANNELS.find((c) => c.key === channel)?.label ?? channel} did not accept the post: ${e instanceof Error ? e.message : e}`, 502); }
  });
  app.get<{ Params: { id: string } }>('/content/:id/email.html', async (req, reply) => {
    const p = store.pieces.find((x) => x.id === req.params.id); if (!p?.newsletter) return bad(reply, 'Newsletter not found.', 404);
    return reply.type('text/html; charset=utf-8').send(newsletterEmailHtml(store.practice, p.newsletter));
  });
  /* a graphic drawn in the browser, kept so a channel that needs an image URL can fetch it */
  app.post('/media', async (req, reply) => {
    const m = String((req.body as { dataUrl?: string } | null)?.dataUrl || '').match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/); if (!m) return bad(reply, 'Expected a PNG or JPEG image.');
    const buf = Buffer.from(m[2]!, 'base64'); if (buf.length > 6 * 1024 * 1024) return bad(reply, 'That image is larger than 6 MB.', 413);
    mkdirSync(mediaDir, { recursive: true }); const name = `${newId('img')}.${m[1] === 'png' ? 'png' : 'jpg'}`; writeFileSync(join(mediaDir, name), buf); await store.putMedia(name, m[1] === 'png' ? 'image/png' : 'image/jpeg', buf); return { url: `/media/${name}` };
  });
}
