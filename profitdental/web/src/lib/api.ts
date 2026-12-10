// The app's one door to the server, and the shapes it answers with. Types come straight from
// the API's own source so the two cannot drift.
import type { Practice, Piece, Opportunity, RevenueMetrics, Competitor, LocalEvent, ChannelKey, Kind, PrintFormat } from '../../../api/src/types';
import type { CompetitorAnalysis, DemandView } from '../../../api/src/lib/market';
import type { Playbook, Partner } from '../../../api/src/lib/grow';
import type { PayBenchmark, Readiness } from '../../../api/src/lib/team';
import type { StrategyView, Pillar, ChannelInfo } from '../../../api/src/lib/content';
import type { Check } from '../../../api/src/lib/templates';
import type { Idea } from '../../../api/src/lib/ideas';
import type { ChannelStatus, PublishResult } from '../../../api/src/lib/publish';
import type { PayResearch } from '../../../api/src/lib/ai';
import type { Service } from '../../../api/src/lib/services';
import type { StorageStatus } from '../../../api/src/store';
import type { WarehouseStatus } from '../../../api/src/lib/warehouse';
import type { TrendMonth } from '../../../api/src/lib/revenue';
import type { Plan as PlanCore, ChairPlan, ItemEconomics, Signal, Staffing, Move, Schedule } from '../../../api/src/lib/plan';
import type { Organization, Action, SeatReport, SeatKey, Stage, Kpi, What, Decision, AgentSettings } from '../../../api/src/lib/agents';
import type { ProviderStatus, Answered, AgentAnswer, PanelVoice } from '../../../api/src/lib/ai';
import type { LedgerStatus, LedgerEvent } from '../../../api/src/lib/centauri';
import type { AuthPublic, User } from '../../../api/src/lib/auth';
import type { FloorView, RoomView, SupplyLine, SupplierLine, MachineLine, WeekDemand, DemandForecast, SupplyState, MachineState } from '../../../api/src/lib/floor';
import type { RoomKind, SupplyItem, Machine } from '../../../api/src/types';
import type { PmsSystem, SyncStatus, ReadColumns } from '../../../api/src/lib/pms';

export type { Practice, Piece, Opportunity, RevenueMetrics, Competitor, LocalEvent, ChannelKey, Kind, PrintFormat, CompetitorAnalysis, DemandView, Playbook, Partner, PayBenchmark, Readiness, StrategyView, Pillar, ChannelInfo, Check, Idea, ChannelStatus, PublishResult, PayResearch, Service, StorageStatus, WarehouseStatus, TrendMonth };
export type PieceC = Piece & { checks: Check[] };
export type { ChairPlan, ItemEconomics, Signal, Staffing, Move, Schedule };
export type Plan = PlanCore & { sample: boolean };
export type { Action, SeatReport, SeatKey, Stage, Kpi, What, Decision, AgentSettings, ProviderStatus, Answered, AgentAnswer, PanelVoice, LedgerStatus, LedgerEvent, User };
export type { RoomView, SupplyLine, SupplierLine, MachineLine, WeekDemand, DemandForecast, SupplyState, MachineState, RoomKind, SupplyItem, Machine };
export type Floor = FloorView & { sampleBook: boolean; roomKinds: { key: RoomKind; name: string; icon: string; plain: string }[]; work: { key: string; name: string }[] };
export type SupplyIn = Partial<Omit<SupplyItem, 'id' | 'onOrder'>>; export type MachineIn = Partial<Omit<Machine, 'id'>>;
export interface Pms { systems: PmsSystem[]; connection: NonNullable<Practice['pms']> | null; sampleBook: boolean; openDental: SyncStatus; bridge: { configured: boolean }; tried: string }
export type PmsImport = Pms & { counts: Record<string, number>; skipped: Record<string, number>; columns: Record<string, ReadColumns | undefined>; matchedByName: number; notes: string[] };
export type Agents = Organization & { stages: { key: Stage; name: string; plain: string }[]; kpis: { key: Kpi; name: string; plain: string }[]; answers: Record<Stage, What[]>; record: Decision[]; recorded: number; sample: boolean };
export type Session = AuthPublic & { user: User | null };
export interface Status { ai: { available: boolean; model: string; reason?: string; providers: ProviderStatus[]; last: Answered | null }; channels: ChannelStatus[]; sampleBook: boolean; samplePractice: boolean; storage: StorageStatus; warehouse: WarehouseStatus; ledger: LedgerStatus; signIn: { mode: 'off' | 'firebase' | 'locked'; reason: string | null }; connector: boolean }
export interface Catalog { services: Service[]; features: { key: string; name: string; plain: string }[]; pillars: Pillar[]; channels: ChannelInfo[]; topics: { key: string; title: string; pillar: string }[]; printFormats: { key: PrintFormat; label: string; size: string; use: string }[]; kinds: Record<Kind, string>; importColumns: Record<string, string> }
export interface Trends { source: 'bigquery' | 'app'; months: TrendMonth[]; check: { agrees: boolean; bigquery: number; app: number } | null; note: string | null }
export interface Today {
  date: string; tip: { text: string; seasonal: boolean }; metrics: RevenueMetrics; totalExpected: number;
  moves: { key: string; title: string; plain: string; expected: number; patients: number; action: string }[];
  market: { finding: CompetitorAnalysis['findings'][number] | null; angle: string | null; focus: DemandView['rows'][number] | null; toAdd: DemandView['rows'][number] | null };
  content: { glance: StrategyView['glance']; gaps: { name: string; gap: number }[]; dueThisWeek: { id: string; title: string; kind: Kind; stage: string; date: string }[]; waiting: number };
  events: LocalEvent[]; hiring: Readiness;
  agents: { waiting: number; todo: number; conflicts: number; worth: number; top: { id: string; seat: SeatKey; title: string; value: number; reason: string }[] };
  floor: { headline: string; orderNow: number; orderNowCost: number; machines: number; sample: boolean };
  plan: { headline: string; moves: Move[]; chairs: { provider: string; label: string; pct: number; open: number; state: 'open' | 'tight' | 'full' }[] };
}

export class ApiError extends Error { constructor(message: string, readonly status: number, readonly body: Record<string, unknown>) { super(message); } }
/* when sign-in is on, a request refused for an expired sign-in is renewed once and sent again; if that fails the app shows the sign-in screen */
let renewer: (() => Promise<boolean>) | null = null; let onSignedOut: (() => void) | null = null;
export const sessionHooks = (h: { renew: (() => Promise<boolean>) | null; signedOut: (() => void) | null }) => { renewer = h.renew; onSignedOut = h.signedOut; };
async function call<T>(method: string, url: string, body?: unknown, again = true): Promise<T> {
  const res = await fetch('/api' + url, { method, credentials: 'same-origin', ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 && data.signIn === true && url !== '/session') {
    if (again && renewer && (await renewer().catch(() => false))) return call<T>(method, url, body, false);
    onSignedOut?.();
  }
  if (!res.ok) throw new ApiError(typeof data.error === 'string' ? data.error : `Something went wrong (${res.status}).`, res.status, data);
  return data as T;
}
export const api = {
  session: () => call<Session>('GET', '/session'),
  openSession: (idToken: string) => call<{ user: User }>('POST', '/session', { idToken }),
  closeSession: () => call<{ ok: true }>('DELETE', '/session'),
  agents: () => call<Agents>('GET', '/agents'),
  decide: (d: { action: string; what: What; reason?: string; note?: string; worked?: boolean | null }) => call<Agents & { decision: Decision }>('POST', '/agents/decide', d),
  agentSettings: (s: Partial<AgentSettings>) => call<Agents>('PUT', '/agents/settings', s),
  agentLedger: (action: string) => call<{ status: LedgerStatus; subject?: string; events: LedgerEvent[] }>('GET', `/agents/ledger?action=${encodeURIComponent(action)}`),
  ask: (question: string) => call<{ question: string; answer: AgentAnswer; by: Answered | null }>('POST', '/agents/ask', { question }),
  askPanel: (question: string) => call<{ question: string; voices: PanelVoice[]; best: string | null }>('POST', '/agents/ask', { question, panel: true }),
  pms: () => call<Pms>('GET', '/pms'),
  syncOpenDental: () => call<Pms>('POST', '/pms/opendental/sync', {}),
  pmsExports: (system: string, files: Record<string, string>) => call<PmsImport>('POST', '/pms/exports', { system, files }),
  floor: () => call<Floor>('GET', '/floor'),
  clearFloor: () => call<Floor>('POST', '/floor/clear', {}),
  addSupply: (s: SupplyIn) => call<Floor>('POST', '/floor/supplies', s),
  saveSupply: (id: string, s: SupplyIn) => call<Floor>('PUT', `/floor/supplies/${id}`, s),
  removeSupply: (id: string) => call<Floor>('DELETE', `/floor/supplies/${id}`),
  supplyOrdered: (id: string, packs: number) => call<Floor>('POST', `/floor/supplies/${id}/ordered`, { packs }),
  supplyReceived: (id: string, qty?: number) => call<Floor>('POST', `/floor/supplies/${id}/received`, qty === undefined ? {} : { qty }),
  supplierOrdered: (supplier: string) => call<Floor & { ordered: { id: string; name: string; packs: number; cost: number }[] }>('POST', '/floor/suppliers/ordered', { supplier }),
  addMachine: (m: MachineIn) => call<Floor>('POST', '/floor/machines', m),
  saveMachine: (id: string, m: MachineIn) => call<Floor>('PUT', `/floor/machines/${id}`, m),
  removeMachine: (id: string) => call<Floor>('DELETE', `/floor/machines/${id}`),
  status: () => call<Status>('GET', '/status'),
  catalog: () => call<Catalog>('GET', '/catalog'),
  practice: () => call<Practice>('GET', '/practice'),
  savePractice: (p: Partial<Practice>) => call<Practice>('PUT', '/practice', p),
  reset: () => call<{ ok: true }>('POST', '/reset', {}),
  today: () => call<Today>('GET', '/today'),
  revenue: () => call<{ metrics: RevenueMetrics; opportunities: Opportunity[]; totalExpected: number; sample: boolean }>('GET', '/revenue'),
  trends: () => call<Trends>('GET', '/trends'),
  plan: () => call<Plan>('GET', '/plan'),
  savePlanFigures: (f: { schedule?: Schedule; economics?: Record<string, { minutes: number; costPct: number } | null> }) => call<Plan>('PUT', '/plan/assumptions', f),
  syncWarehouse: () => call<WarehouseStatus>('POST', '/warehouse/sync', {}),
  contacted: (key: string, patientId: string, contacted: boolean) => call('POST', '/revenue/contacted', { key, patientId, contacted }),
  importPatients: (files: Record<string, string>) => call<{ counts: Record<string, number>; skipped: Record<string, number> }>('POST', '/patients/import', files),
  competitors: () => call<{ competitors: Competitor[]; analysis: CompetitorAnalysis }>('GET', '/competitors'),
  addCompetitor: (c: Partial<Competitor>) => call<Competitor>('POST', '/competitors', c),
  removeCompetitor: (id: string) => call('DELETE', `/competitors/${id}`),
  researchCompetitor: (id: string) => call<Competitor>('POST', `/competitors/${id}/research`, {}),
  demand: () => call<DemandView & { sources: { title: string; url: string }[] }>('GET', '/demand'),
  researchDemand: () => call<DemandView & { sources: { title: string; url: string }[] }>('POST', '/demand/research', {}),
  grow: () => call<{ playbooks: Playbook[]; partners: Partner[]; events: LocalEvent[] }>('GET', '/grow'),
  letter: (partner: string, toName: string) => call<{ letter: string }>('POST', '/grow/letter', { partner, toName }),
  addEvent: (e: Partial<LocalEvent>) => call<LocalEvent>('POST', '/grow/events', e),
  eventStatus: (id: string, status: LocalEvent['status']) => call<LocalEvent>('PUT', `/grow/events/${id}`, { status }),
  planEvent: (id: string) => call<{ pieces: Piece[] }>('POST', `/grow/events/${id}/plan`, {}),
  researchEvents: () => call<{ events: LocalEvent[]; found: number }>('POST', '/grow/events/research', {}),
  team: () => call<{ pay: { rows: PayBenchmark[]; adjustment: string }; research: Record<string, PayResearch>; readiness: Readiness[]; associateModels: { name: string; how: string; good: string; watch: string }[] }>('GET', '/team'),
  jobPost: (role: string) => call<{ title: string; body: string; questions: string[]; payNote: string }>('POST', '/team/job-post', { role }),
  researchPay: (role: string) => call<PayResearch>('POST', '/team/pay-research', { role }),
  content: () => call<{ pieces: PieceC[]; strategy: StrategyView }>('GET', '/content'),
  ideas: () => call<{ ideas: Idea[] }>('GET', '/content/ideas'),
  aiIdeas: () => call<{ ideas: { title: string; angle: string; pillar: string; kind: Kind; why: string }[] }>('POST', '/content/ideas/ai', {}),
  generate: (req: { kind: Kind; topicKey?: string; title?: string; angle?: string; pillar?: string; channels?: ChannelKey[]; format?: PrintFormat; scheduledFor?: string; eventId?: string; useAi?: boolean }) => call<{ piece: PieceC; note: string }>('POST', '/content/generate', req),
  savePiece: (id: string, patch: Omit<Partial<Piece>, 'scheduledFor'> & { scheduledFor?: string | null }) => call<PieceC>('PUT', `/content/${id}`, patch),
  deletePiece: (id: string) => call('DELETE', `/content/${id}`),
  approve: (id: string, acknowledged: boolean) => call<PieceC>('POST', `/content/${id}/approve`, { acknowledged }),
  publish: (id: string, channel: string, done = false) => call<{ result: PublishResult; piece: PieceC }>('POST', `/content/${id}/publish`, { channel, done }),
  uploadMedia: (dataUrl: string) => call<{ url: string }>('POST', '/media', { dataUrl }),
};
export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
export const shortDate = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
