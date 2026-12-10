// Everything the practice has entered or generated, held in memory and written through to its
// system of record: Google Cloud Spanner when it is configured (lib/spanner-store.ts), otherwise
// one JSON file. While the practice is still on sample data the patient book is not stored at
// all: it is rebuilt each day so its dates stay current.
//
// With Spanner:
//   · a save writes only the records that changed, and the request that caused it is not answered
//     until that commit is in (server.ts waits on settled()); a save Spanner refuses is said to the
//     person, kept in memory, and written with the next save
//   · Spanner not reachable at start stops the server: showing a practice its sample data, or an
//     old local copy, in place of its own would be worse than not starting
//   · the tables not applied yet is the one case that falls back to the local file, as on the P360
//     platform, and the practice moves to Spanner by itself once they are applied
//   · another instance's write is picked up within a few seconds (refresh()), so more than one
//     instance can serve a practice
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Practice, PatientBook, Competitor, DemandSignal, LocalEvent, Piece } from './types.js';
import { SAMPLE_PRACTICE, SAMPLE_COMPETITORS, SAMPLE_DEMAND, sampleBook, sampleEvents } from './lib/demo.js';
import type { PayResearch } from './lib/ai.js';
import type { SpannerStore } from './lib/spanner-store.js';
import type { Decision } from './lib/agents.js';

export interface PracticeState { practice: Practice; book: PatientBook | null; competitors: Competitor[]; demand: DemandSignal[]; demandSources: { title: string; url: string }[]; events: LocalEvent[]; pieces: Piece[]; contacted: Record<string, string>; pay: Record<string, PayResearch>;
  /** what the dentist did with each agent's suggestions: only ever added to */
  decisions: Decision[] }
export interface StorageStatus { kind: 'spanner' | 'file'; configured: boolean; connected: boolean; where: string; reason: string | null; lastSavedAt: string | null; lastError: string | null }
interface Log { log(...a: unknown[]): void; error(...a: unknown[]): void }
const REFRESH_MS = 10_000;
const fresh = (): PracticeState => ({ practice: { ...SAMPLE_PRACTICE }, book: null, competitors: SAMPLE_COMPETITORS.map((c) => ({ ...c })), demand: SAMPLE_DEMAND.map((d) => ({ ...d })), demandSources: [], events: sampleEvents(), pieces: [], contacted: {}, pay: {}, decisions: [] });

export class Store {
  private state: PracticeState = fresh(); private sample: { day: string; book: PatientBook } | null = null;
  private onSpanner = false; private queue: Promise<void> = Promise.resolve(); private pending = false; private failure: Error | null = null;
  private lastSavedAt: string | null = null; private lastError: string | null = null; private checkedAt = 0; private fileHadState = false;
  /** counts every change, for whoever mirrors the practice elsewhere (the BigQuery warehouse) */
  changes = 0;
  private constructor(private file: string | null, private spanner: SpannerStore | null, private log: Log) {
    if (file && existsSync(file)) { try { this.state = { ...this.state, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<PracticeState>) }; this.fileHadState = true; } catch { /* a damaged file starts fresh; the damaged copy is left in place until the next save */ } }
  }
  /** the store, read from its system of record */
  static async open({ file, spanner = null, log = console }: { file: string | null; spanner?: SpannerStore | null; log?: Log }): Promise<Store> {
    const s = new Store(file, spanner, log);
    if (spanner) {
      let ready: boolean;
      try { ready = await spanner.available(); } catch (e) { throw new Error(`Spanner is configured (${spanner.where}) but cannot be reached: ${e instanceof Error ? e.message : e}. The server does not start on a local copy in its place. Check the instance, the database, the credentials and the network; to run without Spanner, unset SPANNER_INSTANCE.`); }
      if (ready) await s.adopt();
    }
    return s;
  }
  /** Spanner becomes the record: what it holds for this practice is read; a practice it does not hold yet is written to it */
  private async adopt() {
    const sp = this.spanner!; const held = await sp.load();
    if (held) { this.state = held; this.sample = null; this.log.log(`[spanner] practice read from ${sp.where}`); }
    else { await sp.sync(this.state); this.log.log(`[spanner] ${this.fileHadState ? 'the practice in the local file was copied' : 'a new practice was written'} to ${sp.where}`); }
    this.onSpanner = true; this.lastSavedAt = new Date().toISOString(); this.checkedAt = Date.now();
  }

  save() {
    this.changes++;
    if (!this.onSpanner) { this.writeFile(); return; }
    this.pending = true; this.queue = this.queue.then(() => this.flush());
  }
  private writeFile() { if (!this.file) return; mkdirSync(dirname(this.file), { recursive: true }); const tmp = this.file + '.tmp'; writeFileSync(tmp, JSON.stringify(this.state)); renameSync(tmp, this.file); this.lastSavedAt = new Date().toISOString(); }
  private async flush() {
    if (!this.pending) return; this.pending = false;   // several saves in a row are one write of what changed
    try { await this.spanner!.sync(this.state); this.failure = null; this.lastError = null; this.lastSavedAt = new Date().toISOString(); this.checkedAt = Date.now(); }
    catch (e) { this.pending = true; this.failure = e instanceof Error ? e : new Error(String(e)); this.lastError = this.failure.message; this.log.error(`[spanner] save failed: ${this.failure.message}`); }
  }
  /** resolves when every save so far is committed; rejects when the last one was refused (it is written with the next save) */
  async settled() { await this.queue; if (this.failure) throw new Error(`Your change is on screen but could not be saved to the database yet (${this.failure.message}). It will be saved with your next change; if this keeps happening, check the Spanner connection in Settings.`); }
  /** before a request: move to Spanner once its tables are applied, and read the practice again when another instance has written */
  async refresh() {
    if (!this.spanner || Date.now() - this.checkedAt < REFRESH_MS) return; this.checkedAt = Date.now();
    try {
      if (!this.onSpanner) { if (await this.spanner.available()) await this.adopt(); return; }
      await this.queue; if (this.pending) { this.queue = this.queue.then(() => this.flush()); return; }
      if (await this.spanner.changedElsewhere()) { const held = await this.spanner.load(); if (held) { this.state = held; this.changes++; } }
    } catch (e) { this.lastError = e instanceof Error ? e.message : String(e); }
  }
  reset() { this.state = fresh(); this.sample = null; this.save(); if (this.onSpanner) this.queue = this.queue.then(() => this.spanner!.clearMedia()).catch((e) => { this.log.error(`[spanner] ${e instanceof Error ? e.message : e}`); }); }
  storage(): StorageStatus {
    if (this.onSpanner) return { kind: 'spanner', configured: true, connected: !this.failure, where: this.spanner!.where, reason: null, lastSavedAt: this.lastSavedAt, lastError: this.lastError };
    return { kind: 'file', configured: !!this.spanner, connected: false, where: this.file ?? 'memory only', reason: this.spanner ? this.spanner.reason() ?? this.lastError : null, lastSavedAt: this.lastSavedAt, lastError: this.lastError };
  }
  /** a picture a post is published with: kept in Spanner too, so any instance can serve it */
  async putMedia(name: string, contentType: string, data: Buffer) { if (this.onSpanner) await this.spanner!.putMedia(name, contentType, data); }
  async getMedia(name: string) { return this.onSpanner ? this.spanner!.getMedia(name) : null; }
  async close() { await this.queue; await this.spanner?.close().catch(() => {}); }

  get practice() { return this.state.practice; }
  set practice(p: Practice) { this.state.practice = p; }
  get usingSampleBook() { return this.state.book === null; }
  book(today: string): PatientBook {
    if (this.state.book) return this.state.book;
    if (!this.sample || this.sample.day !== today) this.sample = { day: today, book: sampleBook(new Date(today + 'T00:00:00Z')) };
    return this.sample.book;
  }
  setBook(b: PatientBook) { this.state.book = b; this.state.contacted = {}; }
  /** a fresh copy of the same practice's book, from its own software: who was already contacted is kept for the patients still in it */
  refreshBook(b: PatientBook) { const known = new Set(b.patients.map((p) => p.id)); this.state.book = b; this.state.contacted = Object.fromEntries(Object.entries(this.state.contacted).filter(([k]) => known.has(k.slice(k.indexOf(':') + 1)))); }
  get competitors() { return this.state.competitors; }
  set competitors(c: Competitor[]) { this.state.competitors = c; }
  get demand() { return this.state.demand; }
  setDemand(d: DemandSignal[], sources: { title: string; url: string }[]) { this.state.demand = d; this.state.demandSources = sources; }
  get demandSources() { return this.state.demandSources; }
  get events() { return this.state.events; }
  set events(e: LocalEvent[]) { this.state.events = e; }
  get pieces() { return this.state.pieces; }
  set pieces(p: Piece[]) { this.state.pieces = p; }
  get contacted() { return this.state.contacted; }
  get pay() { return this.state.pay; }
  get decisions() { return this.state.decisions; }
  addDecision(d: Decision) { this.state.decisions = [...this.state.decisions, d]; }
}
export const defaultStoreFile = () => resolve(process.env.PROFITDENTAL_DATA_DIR || resolve(process.cwd(), '.data'), 'store.json');
