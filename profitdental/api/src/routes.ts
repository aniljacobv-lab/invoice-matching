// Every endpoint the app calls. Thin: each one reads the store, runs an engine from lib/ and
// answers. AI endpoints answer 409 with a plain reason when no model is connected.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod/v4';
import type { Store } from './store.js';
import type { Piece, Competitor, LocalEvent, ChannelKey, Practice, Floor, Machine, SupplyItem } from './types.js';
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
import { aiStatus, aiPiece, aiIdeas, aiCompetitor, aiDemand, aiEvents, aiPay, aiAsk, aiPanel, AiError } from './lib/ai.js';
import { channelStatuses, publish } from './lib/publish.js';
import { importBook, IMPORT_COLUMNS } from './lib/importer.js';
import { suggestions, organize, decide, settingsOf, effective, SEATS, STAGES, KPIS, ANSWERS, type Organization } from './lib/agents.js';
import { NO_LEDGER, type Ledger } from './lib/centauri.js';
import { PMS_SYSTEMS, fromExports, createOpenDentalSync, type OpenDentalConfig, type PullResult, type PmsKey, type PmsVia } from './lib/pms.js';
import { timingSafeEqual } from 'node:crypto';
import { floorView, floorBrief, floorOf, ROOM_KINDS, type FloorView } from './lib/floor.js';
import type { McpTool } from './lib/mcp.js';
import type { AuthPublic } from './lib/auth.js';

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

const SeatStage = z.enum(['shadow', 'prepare', 'recommend', 'delegated', 'exceptions']);
const AgentSettingsIn = z.object({ stages: z.partialRecord(z.enum(SEATS.filter((s) => s.key !== 'chief').map((s) => s.key) as [string, ...string[]]), SeatStage), priorities: z.array(z.enum(KPIS.map((k) => k.key) as [string, ...string[]])).max(3),
  note: z.string().max(300), floor: z.number().int().min(50).max(95), limit: z.number().min(0).max(100000) }).partial();
const DecideIn = z.object({ action: z.string().min(3).max(200), what: z.enum(['approved', 'adjusted', 'skipped', 'done', 'undone', 'shadow', 'used', 'unused']), reason: z.string().max(400).optional(), note: z.string().max(400).optional(), worked: z.boolean().nullable().optional() });

const Room = z.enum(ROOM_KINDS.map((r) => r.key) as [Machine['room'], ...Machine['room'][]]); const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const WorkKeys = z.array(z.string().max(40)).max(20);
const SupplyIn = z.object({ name: z.string().min(1).max(80), where: Room, unit: z.string().min(1).max(30), onHand: z.number().min(0).max(1e6), par: z.number().min(0).max(1e6), packSize: z.number().min(1).max(1e5), packCost: z.number().min(0).max(1e6),
  supplier: z.string().min(1).max(80), leadDays: z.number().int().min(0).max(120), perVisit: z.number().min(0).max(100), uses: z.record(z.string().max(40), z.number().min(0).max(100)), madeToOrder: z.boolean() });
const MachineIn = z.object({ name: z.string().min(1).max(80), room: Room, uses: WorkKeys, serviceEveryMonths: z.number().int().min(0).max(120), lastService: Day, status: z.enum(['working', 'down']), note: z.string().max(300) });

const NO_WAREHOUSE: WarehouseStatus = { configured: false, connected: false, where: '', syncing: false, lastSyncAt: null, lastError: null, tables: [] };

export async function routes(app: FastifyInstance, store: Store, mediaDir: string, { warehouse = null, mirror = async () => null, ledger = null, expose, auth = null, connector = false, pms = {} }: { pms?: { openDental?: OpenDentalConfig | null; fetchFn?: typeof fetch; bridgeToken?: string; everyHours?: number }; warehouse?: Warehouse | null; mirror?: () => Promise<WarehouseStatus | null>; ledger?: Ledger | null; expose?: (v: { tools: McpTool[] }) => void; auth?: AuthPublic | null; connector?: boolean } = {}) {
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
  /* the practice's agents: every engine's suggestions as one ranked list, set against the record of what the dentist decided */
  let keptOrg: { key: string; org: Organization } | null = null;
  const org = () => { const r = revenue(); if (keptOrg?.key !== r.key) { const v = view(); const d = demandView(r.m);
    keptOrg = { key: r.key, org: organize(suggestions({ practice: store.practice, plan: plan(), opps: r.opps, competitors: analyseCompetitors(store.practice, store.competitors), demand: d, view: v, ideas: suggestIdeas(store.practice, store.pieces, v, d, r.opps, store.events, r.t), pieces: store.pieces, events: store.events, partners: partners(store.practice, store.competitors), today: r.t, floor: floor() }), store.decisions, settingsOf(store.practice), r.t) }; }
    return keptOrg.org; };
  /* the practice map: rooms, machines and the shelf set against twelve weeks of expected work */
  let keptFloor: { key: string; floor: FloorView } | null = null;
  const floor = () => { const r = revenue(); if (keptFloor?.key !== r.key) { const p = plan(); keptFloor = { key: r.key, floor: floorView(store.practice, r.book, r.t, p.economics, p.chairs, { toCall: r.opps.reduce((s, o) => s + o.patients, 0), newPatientWaitDays: store.practice.nextNewPatientSlotDays }) }; } return keptFloor.floor; };
  const agentsView = () => { const o = org(); return { ...o, stages: STAGES, kpis: KPIS, answers: ANSWERS, record: effective(store.decisions).slice(-40).reverse(), recorded: store.decisions.length, sample: store.usingSampleBook }; };
  /** everything a model may know when it writes: the month's plan, the market, and aggregate practice numbers */
  const aiContext = () => { const r = revenue(); const comp = analyseCompetitors(store.practice, store.competitors); const d = demandView(r.m);
    return `${strategyBrief(view())}\n\nLOCAL MARKET: what sets this practice apart: ${comp.angles.join(' ') || 'not yet known'}. Services local patients want most that this practice offers: ${d.focus.map((x) => x.name).join(', ') || 'unknown'}.\n\n${aggregateForAI(r.book, store.practice, r.t)}\n\n${planBrief(plan())}\n\n${floorBrief(floor())}\n\n${org().digest}\n\nTODAY: ${r.t}.`; };

  app.get('/status', async () => ({ ai: aiStatus(), channels: channelStatuses(), sampleBook: store.usingSampleBook, samplePractice: store.practice.sample, storage: store.storage(), warehouse: warehouse?.status() ?? NO_WAREHOUSE, ledger: ledger ? await ledger.status() : NO_LEDGER, signIn: { mode: auth?.mode ?? 'off', reason: auth?.reason ?? null }, connector }));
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
      agents: (() => { const o = org(); return { waiting: o.ask.length, todo: o.todo.length + o.handled.length, conflicts: o.conflicts.length, worth: o.worth, top: o.ask.slice(0, 3).map((a) => ({ id: a.id, seat: a.seat, title: a.title, value: a.value, reason: a.reason })) }; })(),
      floor: (() => { const f = floor(); return { headline: f.headline, orderNow: f.supply.lines.filter((l) => l.state === 'out' || l.state === 'now').length, orderNowCost: f.supply.orderNowCost, machines: f.machines.filter((m) => m.state !== 'ok').length, sample: f.sample }; })(),
      plan: { headline: p.headline, moves: p.moves.slice(0, 3), chairs: p.chairs.map((c) => ({ provider: c.provider, label: c.label, pct: c.pct, open: c.open, state: c.state })) } };
  });

  /* the practice's own software: Open Dental through its API, Dentrix and Dentrix Ascend through their exports or the office bridge */
  const SystemKey = z.enum(['opendental', 'dentrix', 'ascend', 'other']); const Files = z.object({ patients: z.string().min(1), visits: z.string().optional(), plans: z.string().optional(), appointments: z.string().optional() });
  const BookIn = z.object({ patients: z.array(z.object({ id: z.string().min(1), firstName: z.string(), lastName: z.string(), dob: Day, phone: z.string(), email: z.string(), insurance: z.string().nullable(), benefitMax: z.number().optional(), benefitRemaining: z.number().optional(), memberPlan: z.boolean(), doNotContact: z.boolean().optional() })).min(1),
    visits: z.array(z.object({ patientId: z.string(), date: Day, codes: z.array(z.object({ code: z.string(), fee: z.number() })) })), plans: z.array(z.object({ id: z.string(), patientId: z.string(), code: z.string(), fee: z.number(), proposedOn: Day, status: z.enum(['proposed', 'scheduled', 'completed', 'declined']) })), appointments: z.array(z.object({ patientId: z.string(), date: Day, type: z.string() })) });
  const takeBook = (system: PmsKey, via: PmsVia, r: Pick<PullResult, 'book' | 'counts' | 'skipped' | 'notes'>) => { store.refreshBook(r.book); store.practice = { ...store.practice, pms: { system, via, at: new Date().toISOString(), counts: r.counts, skipped: r.skipped, notes: r.notes.slice(0, 12) } }; store.save(); };
  const odSync = createOpenDentalSync(pms.openDental ?? null, (r) => takeBook('opendental', 'api', r), { ...(pms.fetchFn ? { fetchFn: pms.fetchFn } : {}), everyHours: pms.everyHours ?? 0, log: { error: (...a) => app.log.error(a.join(' ')) } });
  app.addHook('onClose', async () => { odSync.stop(); await odSync.done(); });
  const bridgeToken = (pms.bridgeToken ?? '').trim(); const bridgeOk = (h: string | undefined) => { const got = Buffer.from((h ?? '').replace(/^Bearer\s+/i, '')), want = Buffer.from(bridgeToken); return bridgeToken.length >= 16 && got.length === want.length && timingSafeEqual(got, want); };
  const pmsView = () => ({ systems: PMS_SYSTEMS, connection: store.practice.pms ?? null, sampleBook: store.usingSampleBook, openDental: odSync.status(), bridge: { configured: bridgeToken.length >= 16 }, tried: 'None of these connections has been run against a real Open Dental, Dentrix or Dentrix Ascend system yet. Check the first counts against your own software before relying on them.' });
  app.get('/pms', async () => pmsView());
  app.post('/pms/opendental/sync', async (_req, reply) => {
    const s = odSync.status(); if (!s.configured) return bad(reply, 'Open Dental is not connected. Set OPENDENTAL_DEVELOPER_KEY and OPENDENTAL_CUSTOMER_KEY on the server.', 409);
    if (!odSync.start()) return bad(reply, 'A read from Open Dental is already running.', 409); return pmsView();
  });
  app.post('/pms/exports', async (req, reply) => {
    const b = z.object({ system: SystemKey, files: Files }).safeParse(req.body); if (!b.success) return bad(reply, 'Choose your practice software and at least the patient list.');
    const r = fromExports(b.data.files); if (!r.book.patients.length) return reply.code(400).send({ error: 'No patients could be read from that file.', columns: r.columns, notes: r.notes });
    takeBook(b.data.system, 'exports', r); return { counts: r.counts, skipped: r.skipped, columns: r.columns, matchedByName: r.matchedByName, notes: r.notes, ...pmsView() };
  });
  /** from the bridge on an office computer: closed unless PROFITDENTAL_BRIDGE_TOKEN is set, and it answers with counts only */
  app.post('/pms/push', async (req, reply) => {
    if (!bridgeToken) return bad(reply, 'The bridge is not switched on. Set PROFITDENTAL_BRIDGE_TOKEN on the server.', 404); if (!bridgeOk(req.headers.authorization)) return bad(reply, 'The bridge token is not right.', 401);
    const b = z.object({ system: SystemKey, files: Files.optional(), book: BookIn.optional(), notes: z.array(z.string().max(300)).max(12).optional() }).safeParse(req.body); if (!b.success || (!b.data.files && !b.data.book)) return bad(reply, 'Send the practice software’s name and either its export files or a patient book.');
    if (b.data.files) { const r = fromExports(b.data.files); if (!r.book.patients.length) return reply.code(400).send({ error: 'No patients could be read from that file.', columns: r.columns, notes: r.notes }); takeBook(b.data.system, 'bridge', r); return { counts: r.counts, skipped: r.skipped, notes: r.notes }; }
    const book = b.data.book!; const known = new Set(book.patients.map((p) => p.id)); const kept = { patients: book.patients, visits: book.visits.filter((v) => known.has(v.patientId)), plans: book.plans.filter((p) => known.has(p.patientId)), appointments: book.appointments.filter((a) => known.has(a.patientId)) };
    const counts = { patients: kept.patients.length, visits: kept.visits.length, plans: kept.plans.length, appointments: kept.appointments.length };
    const skipped = { patients: 0, visits: book.visits.length - kept.visits.length, plans: book.plans.length - kept.plans.length, appointments: book.appointments.length - kept.appointments.length };
    takeBook(b.data.system, 'bridge', { book: kept as PullResult['book'], counts, skipped, notes: b.data.notes ?? [] }); return { counts, skipped, notes: b.data.notes ?? [] };
  });

  /* the practice map. The first change turns the sample shelf into the practice's own. */
  const floorOut = () => ({ ...floor(), sampleBook: store.usingSampleBook, roomKinds: ROOM_KINDS, work: WORK.map((w) => ({ key: w.key, name: w.name })) });
  const ownFloor = (): Floor => { const f = floorOf(store.practice, todayISO()); return { machines: f.machines.map((m) => ({ ...m })), supplies: f.supplies.map((s) => ({ ...s })) }; };
  const keepFloor = (f: Floor) => { store.practice = { ...store.practice, floor: { machines: f.machines, supplies: f.supplies } }; store.save(); return floorOut(); };
  const cleanUses = (u: Record<string, number>) => Object.fromEntries(Object.entries(u).filter(([k, n]) => n > 0 && WORK.some((w) => w.key === k)));
  const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  app.get('/floor', async () => floorOut());
  app.post('/floor/clear', async () => keepFloor({ machines: [], supplies: [] }));
  app.post('/floor/supplies', async (req, reply) => {
    const b = SupplyIn.partial({ perVisit: true, uses: true, madeToOrder: true, par: true, leadDays: true }).safeParse(req.body); if (!b.success) return bad(reply, 'A supply needs a name, where it is kept, a unit, how many are on the shelf, the pack size and cost, and a supplier.');
    const f = ownFloor(); f.supplies.push({ id: newId('s'), par: 0, leadDays: 5, perVisit: 0, ...b.data, uses: cleanUses(b.data.uses ?? {}) }); return keepFloor(f);
  });
  app.put<{ Params: { id: string } }>('/floor/supplies/:id', async (req, reply) => {
    const b = SupplyIn.partial().safeParse(req.body); const f = ownFloor(); const s = f.supplies.find((x) => x.id === req.params.id); if (!s) return bad(reply, 'Supply not found.', 404); if (!b.success) return bad(reply, 'Check the numbers: none can be below zero, and a pack holds at least one.');
    Object.assign(s, b.data, b.data.uses ? { uses: cleanUses(b.data.uses) } : {}); return keepFloor(f);
  });
  app.delete<{ Params: { id: string } }>('/floor/supplies/:id', async (req) => { const f = ownFloor(); f.supplies = f.supplies.filter((s) => s.id !== req.params.id); return keepFloor(f); });
  /* ordered: the delivery is expected after the supplier's usual days, and the forecast counts it from then */
  const order = (s: SupplyItem, packs: number, t: string) => { s.onOrder = { qty: Math.round(packs * s.packSize + (s.onOrder?.qty ?? 0)), due: addDays(t, s.leadDays), orderedOn: t }; };
  app.post<{ Params: { id: string } }>('/floor/supplies/:id/ordered', async (req, reply) => {
    const b = z.object({ packs: z.number().int().min(1).max(10000) }).safeParse(req.body); const f = ownFloor(); const s = f.supplies.find((x) => x.id === req.params.id); if (!s) return bad(reply, 'Supply not found.', 404); if (!b.success) return bad(reply, 'Say how many packs were ordered.');
    order(s, b.data.packs, todayISO()); return keepFloor(f);
  });
  app.post<{ Params: { id: string } }>('/floor/supplies/:id/received', async (req, reply) => {
    const b = z.object({ qty: z.number().min(0).max(1e6).optional() }).safeParse(req.body ?? {}); const f = ownFloor(); const s = f.supplies.find((x) => x.id === req.params.id); if (!s) return bad(reply, 'Supply not found.', 404); if (!b.success) return bad(reply, 'Say how many arrived.');
    const got = b.data.qty ?? s.onOrder?.qty; if (got === undefined) return bad(reply, 'Nothing is on order for this. Say how many arrived.'); s.onHand = Math.round((s.onHand + got) * 100) / 100; delete s.onOrder; return keepFloor(f);
  });
  /** one supplier's whole order as the map suggests it: everything due today, and what falls due within two weeks */
  app.post('/floor/suppliers/ordered', async (req, reply) => {
    const b = z.object({ supplier: z.string().min(1).max(80) }).safeParse(req.body); if (!b.success) return bad(reply, 'Choose a supplier.');
    const due = floor().supply.lines.filter((l) => l.supplier === b.data.supplier && (l.state === 'out' || l.state === 'now' || l.state === 'soon') && l.orderPacks > 0); if (!due.length) return bad(reply, 'Nothing from this supplier needs ordering yet.', 409);
    const f = ownFloor(); const t = todayISO(); for (const l of due) { const s = f.supplies.find((x) => x.id === l.id); if (s) order(s, l.orderPacks, t); }
    return { ordered: due.map((l) => ({ id: l.id, name: l.name, packs: l.orderPacks, cost: l.orderCost })), ...keepFloor(f) };
  });
  app.post('/floor/machines', async (req, reply) => {
    const b = MachineIn.partial({ uses: true, serviceEveryMonths: true, lastService: true, status: true, note: true }).safeParse(req.body); if (!b.success) return bad(reply, 'A machine needs a name and a room.');
    const f = ownFloor(); f.machines.push({ id: newId('m'), uses: ['all'], serviceEveryMonths: 0, status: 'working', ...b.data }); return keepFloor(f);
  });
  app.put<{ Params: { id: string } }>('/floor/machines/:id', async (req, reply) => {
    const b = MachineIn.partial().safeParse(req.body); const f = ownFloor(); const m = f.machines.find((x) => x.id === req.params.id); if (!m) return bad(reply, 'Machine not found.', 404); if (!b.success) return bad(reply, 'Check the service dates and the room.');
    Object.assign(m, b.data); return keepFloor(f);
  });
  app.delete<{ Params: { id: string } }>('/floor/machines/:id', async (req) => { const f = ownFloor(); f.machines = f.machines.filter((m) => m.id !== req.params.id); return keepFloor(f); });

  /* the agents: what they ask, what is on the list, the record, and how much each one does on its own */
  app.get('/agents', async () => agentsView());
  app.post('/agents/decide', async (req, reply) => {
    const b = DecideIn.safeParse(req.body); if (!b.success) return bad(reply, 'That answer could not be read.');
    const r = decide({ ...b.data, by: (req as { user?: { email?: string } }).user?.email }, org(), store.decisions); if ('error' in r) return bad(reply, r.error, 409);
    store.addDecision(r.decision); store.save(); void ledger?.decision(r.decision);
    return { decision: r.decision, ...agentsView() };
  });
  app.put('/agents/settings', async (req, reply) => {
    const b = AgentSettingsIn.safeParse(req.body); if (!b.success) return bad(reply, 'Those settings could not be read: ' + b.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; '));
    const cur = settingsOf(store.practice);
    store.practice = { ...store.practice, agents: { ...cur, ...b.data, stages: { ...cur.stages, ...(b.data.stages ?? {}) } } as Practice['agents'] }; store.save();
    return agentsView();
  });
  app.get('/agents/record', async (req) => { const q = (req.query ?? {}) as { action?: string }; const all = [...store.decisions].reverse(); return { decisions: (q.action ? all.filter((d) => d.action === q.action) : all).slice(0, 500), total: store.decisions.length }; });
  /* the same record as Centauri holds it: when each answer was true and when it was learned, and what was believed at a date */
  app.get('/agents/ledger', async (req, reply) => {
    if (!ledger) return { status: NO_LEDGER, events: [] };
    const q = (req.query ?? {}) as { action?: string; at?: string }; const status = await ledger.status(); if (!q.action) return { status, events: [] };
    try { const subject = ledger.subjectOf('decision', q.action); return { status, subject, events: await ledger.history(subject), ...(q.at ? { asof: await ledger.asof(subject, q.at) } : {}) }; } catch (e) { return bad(reply, e instanceof Error ? e.message : String(e), 502); }
  });

  /* what an assistant on the connector may read: the same views the screens show, as text, totals only */
  const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
  const head = () => `${store.practice.name}, ${store.practice.city}, ${store.practice.state}${store.usingSampleBook ? ' · SAMPLE DATA: the built-in demonstration practice, not a real one' : ''} · as of ${todayISO()}`;
  const none = { type: 'object', properties: {}, additionalProperties: false };
  const lim = (v: unknown, d: number, max: number) => Math.max(1, Math.min(max, Math.round(Number(v)) || d));
  expose?.({ tools: [
    { name: 'practice_overview', title: 'Practice overview', description: 'Start here. The practice, its team, the headline of the Profit plan, how many decisions are waiting for the dentist and the three most important.', inputSchema: none,
      run: () => { const o = org(), p = plan(), pr = store.practice; return [head(), `Team: ${pr.dentists} dentist(s), ${pr.hygienists} hygienist(s), ${pr.operatories} treatment rooms. Google rating ${pr.rating} from ${pr.reviewCount} reviews.`, p.headline,
        `${o.ask.length} suggestion(s) wait for a decision (about ${usd(o.worth)} in all), ${o.todo.length + o.handled.length} on the to-do list, ${o.conflicts.length} disagreement(s) between agents.`,
        ...o.ask.slice(0, 3).map((a, i) => `${i + 1}. ${a.title} (${SEATS.find((s) => s.key === a.seat)!.title}${a.value ? ', about ' + usd(a.value) : ''}). ${a.reason}.`)].join('\n'); } },
    { name: 'decisions_waiting', title: 'Decisions waiting', description: 'What the agents are asking the dentist to decide, most important first, each with why, what it is worth, why it is ranked there, whether another agent disagrees and what was decided before.',
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 30 }, seat: { type: 'string', enum: SEATS.map((s) => s.key) } }, additionalProperties: false },
      run: (a) => { const o = org(); const list = o.ask.filter((x) => !a.seat || x.seat === a.seat).slice(0, lim(a.limit, 10, 30)); return [head(), ...list.map((x, i) => [`${i + 1}. ${x.title} [${SEATS.find((s) => s.key === x.seat)!.title}]`, `   Why: ${x.why}`, `   Ranked here because: ${x.reason}. ${x.guardrailWhy}`,
        ...x.conflicts.map((c) => `   Disagrees with: ${c.title}. ${c.note}`), ...x.precedents.map((p) => `   Before (${p.day}): ${p.said}`)].join('\n'))].join('\n') || 'Nothing is waiting.'; } },
    { name: 'profit_plan', title: 'Profit plan', description: 'Open chair time for the next four weeks, what each kind of work earns per chair-hour, what to promote, hold and hire for.', inputSchema: none,
      run: () => { const p = plan(); return [head(), p.headline, ...p.chairs.map((c) => `${c.label}: ${Math.round(c.pct)}% booked, ${Math.round(c.open)} of ${Math.round(c.capacity)} hours open. Waiting patients who fit are worth about ${usd(c.fitProfit)}.`),
        'Profit per chair-hour: ' + p.economics.slice(0, 8).map((e) => `${e.name} ${usd(e.perHour)}`).join('; ') + '.', ...p.signals.filter((x) => x.signal !== 'steady').map((x) => `${x.signal === 'push' ? 'Promote' : 'Hold'} ${x.name}: ${x.why}`), ...p.staffing.map((x) => `${x.title}: ${x.headline} ${x.lines.join(' ')}`),
        'How it is worked out: ' + p.assumptions.join(' ')].join('\n'); } },
    { name: 'agent_seats', title: 'The agents', description: 'Each agent: what it watches, how much it does on its own, how many suggestions it has open, and how often the dentist has taken its suggestions.', inputSchema: none,
      run: () => [head(), ...org().seats.map((s) => `${s.title} (${STAGES.find((x) => x.key === s.stage)!.name}): ${s.watches} Open: ${s.open}. ${s.learned.note}`)].join('\n') },
    { name: 'decision_record', title: 'Decision record', description: 'What the dentist decided about past suggestions, newest first: approved, changed, not taken, done, and whether it worked.',
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false },
      run: (a) => { const rec = effective(store.decisions).slice(-lim(a.limit, 20, 100)).reverse(); return [head(), ...(rec.length ? rec.map((d) => `${d.day} · ${SEATS.find((s) => s.key === d.seat)?.title ?? d.seat} · ${d.title}: ${d.what}${d.what === 'done' && d.worked != null ? (d.worked ? ' (it worked)' : ' (it did not work)') : ''}${d.reason ? ' · ' + d.reason : ''}${d.note ? ' · ' + d.note : ''}`) : ['No decisions recorded yet.'])].join('\n'); } },
    { name: 'patient_lists', title: 'Patient lists', description: 'The outreach lists as counts and expected dollars: overdue cleanings, treatment never booked, benefits about to expire and the rest. Never a name.', inputSchema: none,
      run: () => { const r = revenue(); return [head(), `Active patients: ${r.m.activePatients}.`, ...r.opps.map((o) => `${o.title}: ${o.patients} patients, about ${usd(o.expected)} expected. ${o.assumption}`)].join('\n'); } },
    { name: 'local_market', title: 'Local market', description: 'How the practice compares with the practices nearby, and what patients in the area are looking for.', inputSchema: none,
      run: () => { const c = analyseCompetitors(store.practice, store.competitors), d = demandView(); return [head(), `Reviews: ranked ${c.standing.reviewRank} of ${c.standing.of} nearby by number of reviews, ${c.standing.ratingRank} by rating.`, ...c.findings.map((f) => `${f.severity}: ${f.title}. ${f.detail} Suggested: ${f.action}`),
        'What sets it apart: ' + (c.angles.join(' ') || 'not yet known'), 'Patients nearby look for (and it offers): ' + d.focus.map((x) => `${x.name} (interest ${x.interest}, ${x.trendPct >= 0 ? '+' : ''}${x.trendPct}% in a year)`).join('; '), 'Worth looking at adding: ' + (d.toAdd.map((x) => x.name).join('; ') || 'nothing stands out'), `Demand figures: ${d.source}.`].join('\n'); } },
    { name: 'practice_floor', title: 'Rooms, machines and supplies', description: 'The practice map in numbers: chair hours expected against staffed hours for the next twelve weeks, what needs ordering today and from which supplier, what each supplier will cost, and machines that are down or due a service. Never a patient.', inputSchema: none,
      run: () => { const f = floor(); return [head(), f.sample ? 'The shelf and machines are the built-in sample until the practice enters its own.' : '', floorBrief(f), `How the forecast is made: ${f.demand.method.join(' ')}`].filter(Boolean).join('\n'); } },
    { name: 'marketing_calendar', title: 'Marketing calendar', description: 'This month of posts, videos, newsletters and print: what is planned, what waits for approval, what is published and which themes are short.', inputSchema: none,
      run: () => { const v = view(); return [head(), `This month: ${v.glance.planned} planned, ${v.glance.inProduction} in the works, ${v.glance.published} published.`, ...v.mix.map((m) => `${m.name}: ${m.count} of ${m.target}${m.gap > 0 ? ` (${m.gap} short)` : ''}`), ...store.pieces.slice(0, 15).map((p) => `${p.stage}: ${p.title} (${KIND_LABEL[p.kind]}${p.scheduledFor ? ', ' + p.scheduledFor : ''})`)].join('\n'); } },
  ] });

  /* a question to the agents: one answer from the first connected model, or every connected model side by side */
  app.post('/agents/ask', async (req, reply) => {
    const b = z.object({ question: z.string().min(3).max(600), panel: z.boolean().optional() }).safeParse(req.body); if (!b.success) return bad(reply, 'Type a question first.');
    if (!needAi(reply)) return reply;
    try { return b.data.panel ? { question: b.data.question, ...(await aiPanel(store.practice, aiContext(), b.data.question)) } : { question: b.data.question, ...(await aiAsk(store.practice, aiContext(), b.data.question)) }; } catch (e) { return aiFail(reply, e); }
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
