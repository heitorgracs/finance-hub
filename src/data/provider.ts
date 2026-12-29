import type { SetupChoices } from '../domain/setup';
import type {
  BenchmarkPoint,
  BudgetBucket,
  CofrinhoSnapshot,
  FinanceState,
  PathPlan,
  MerchantMemoryEntry,
  Tag,
  Transaction,
} from '../domain/types';
import { mergeState } from '../utils/mergeState';
import { applyStateChanges, getStateChanges, isEmptyChange, type StateChanges } from '../utils/stateChanges';
import { createEmptyState } from './defaults';
import { hasDemoAccounts, IS_DEMO } from './demo';
import { DemoDataProvider } from './demoProvider';
import { canKeepCopy, clearCachedState, confirmCopy, readCopy, saveCopy, type CachedCopy } from './localCache';

export type DataMode = 'MOCK' | 'REAL';

export interface B3ImportLog {
  id: string;
  filename: string;
  reportType: string;
  positionsMerged: number;
  dividendsAdded: number;
  importedAt: string;
}

export interface BackendStatus {
  online: boolean;
  mode: DataMode;
  pluggyConfigured: boolean;
  binanceConfigured?: boolean;
  sandbox: boolean;
  b3ImportLogs: B3ImportLog[];
  /** False while nothing was saved: the file of the database does not exist yet. */
  hasDatabase?: boolean;
  /** Whether only this user of the computer opens the files. Null when there is no file yet. */
  filesProtected?: boolean | null;
  /** The service that copies the app's folder to the internet, when there is one. */
  cloudFolder?: string | null;
}

export interface HydrateResult {
  state: FinanceState;
  status: BackendStatus;
}

export interface PluggyItemConnectResult {
  state: FinanceState;
  mode: DataMode;
  addedTransactions: Transaction[];
  classifiedCount: number;
  syncedAt: string;
}

export interface B3ImportResult {
  nextState: FinanceState;
  reportType: string;
  positionsUpdated: number;
  averagePricesUpdated: number;
  dividendsAdded: number;
  /** What the file could not confirm or removed, ready to show to the user. */
  warnings?: string[];
  filename: string;
}

export interface PluggySyncResult {
  nextState: FinanceState;
  addedTransactions: Transaction[];
  classifiedCount: number;
  syncedAt: string;
  /** What could not be updated in this sync, ready to show to the user. */
  warnings?: string[];
}

export interface B3SyncResult {
  nextState: FinanceState;
  updatedPositionsCount: number;
  syncedAt: string;
  warnings?: string[];
}

export interface BenchmarksSyncResult {
  nextState: FinanceState;
  benchmarks: BenchmarkPoint[];
  source: string;
  warnings?: string[];
}

export interface ReclassifyNoiseResult {
  nextState: FinanceState;
  noiseFlaggedCount: number;
  memoryClassifiedCount: number;
  rulesClassifiedCount: number;
}

/** Transaction fields the screens may change. `review: null` clears the pending question. */
export type TransactionPatch = Partial<Omit<Transaction, 'id' | 'review'>> & {
  review?: Transaction['review'] | null;
};

/** The database changed; the screen must take the new state. */
export interface ServerStateEvent {
  server: FinanceState;
  /**
   * State to show given what is on screen. Changes made here and not saved yet are kept,
   * except after a conflict.
   */
  resolve(local: FinanceState, localIsSaved: boolean): FinanceState;
  /** A save was refused because another tab changed the data first. */
  conflict: boolean;
  /** Why the server refused what is being undone on screen, when it was not another tab. */
  reason?: string;
}

/** What the browser can show while the server is off. */
export interface OfflineCopy {
  exists: boolean;
  /** Null when the date is unknown. */
  savedAt: string | null;
}

export interface FinanceDataProvider {
  load(): FinanceState;
  save(state: FinanceState): void;
  /** The same `updateId` in both calls makes them one update in the history. */
  syncPluggy(currentState: FinanceState, selectedMonth: string, updateId?: string): Promise<PluggySyncResult>;
  syncB3(currentState: FinanceState, updateId?: string): Promise<B3SyncResult>;
  resetToSeed(): FinanceState;

  // Optional async backend integration methods
  hydrate?(): Promise<HydrateResult | null>;
  /** The last data this browser saw; null when there is none. */
  getOfflineCopy?(): Promise<CachedCopy | null>;
  getBackendStatus?(): Promise<BackendStatus>;
  resetToSeedAsync?(): Promise<{ state: FinanceState; mode: DataMode }>;
  createPluggyConnectToken?(itemId?: string): Promise<string>;
  registerPluggyItem?(itemId: string): Promise<PluggyItemConnectResult>;
  deletePluggyItem?(itemId: string): Promise<{ state: FinanceState }>;
  importB3Xlsx?(file: File): Promise<B3ImportResult>;
  syncBenchmarks?(): Promise<BenchmarksSyncResult>;
  reclassifyNoise?(): Promise<ReclassifyNoiseResult>;
  /** Called with the first failure of a change, and with null when it is finally saved. */
  setSaveErrorHandler?(handler: ((error: Error | null) => void) | null): void;
  /** Puts back on screen what the database has, after a change it will never accept. */
  undoRefused?(error: Error): Promise<void>;
  setServerStateHandler?(handler: ((event: ServerStateEvent) => void) | null): void;
  patchTransaction?(
    id: string,
    patch: TransactionPatch
  ): Promise<{ state: FinanceState }>;
  bulkUpdateTransactionsApi?(
    ids: string[],
    patch: TransactionPatch,
    merchantMemoryEntry?: MerchantMemoryEntry
  ): Promise<{ updatedCount: number; state: FinanceState }>;
  createTagApi?(tag: Tag): Promise<{ tag: Tag; state: FinanceState }>;
  updateTagApi?(
    id: string,
    patch: Partial<Omit<Tag, 'id'>>
  ): Promise<{ tag: Tag; state: FinanceState }>;
  deleteTagApi?(id: string): Promise<{ state: FinanceState }>;
  createBucketApi?(bucket: BudgetBucket): Promise<{ bucket: BudgetBucket; state: FinanceState }>;
  updateBucketApi?(
    id: string,
    patch: Partial<Omit<BudgetBucket, 'id'>>
  ): Promise<{ bucket: BudgetBucket; state: FinanceState }>;
  deleteBucketApi?(id: string): Promise<{ state: FinanceState }>;
  /** Everything confirmed in the first setup, in one write. */
  applySetupApi?(choices: SetupChoices): Promise<{ state: FinanceState }>;
  savePathApi?(path: PathPlan): Promise<{ state: FinanceState }>;
  updateCofrinhoApi?(
    id: string,
    patch: Partial<Omit<CofrinhoSnapshot, 'id'>>
  ): Promise<{ cofrinho: CofrinhoSnapshot; state: FinanceState }>;
  /** `id` becomes the continuation of `into`. */
  joinCofrinhoApi?(id: string, into: string): Promise<{ state: FinanceState }>;
  separateCofrinhoApi?(id: string): Promise<{ state: FinanceState }>;
}

const OFFLINE_MESSAGE = 'O servidor do Finance Hub está desligado.';

export const OFFLINE_BACKEND_STATUS: BackendStatus = {
  online: false,
  mode: 'MOCK',
  pluggyConfigured: false,
  sandbox: false,
  b3ImportLogs: [],
};

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    if (typeof data?.error === 'string' && data.error.trim()) return data.error;
    if (typeof data?.message === 'string' && data.message.trim()) return data.message;
  } catch {
    // ignore non-json body
  }
  return `${fallback} (HTTP ${res.status})`;
}

/** The server answered and said no. */
class AnswerError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}
const toError = async (res: Response, fallback: string) =>
  new AnswerError(await extractErrorMessage(res, fallback), res.status);
/** Sending it again would give the same answer. Without the password, or too soon, it would not. */
export const isRefused = (error: unknown): error is AnswerError =>
  error instanceof AnswerError && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface HealthResponse {
  ok: boolean;
  mode: DataMode;
  pluggyConfigured: boolean;
  sandbox: boolean;
}

interface StateResponse {
  state: FinanceState;
  mode: DataMode;
  pluggyConfigured: boolean;
  binanceConfigured?: boolean;
  sandbox: boolean;
  b3ImportLogs?: B3ImportLog[];
  hasDatabase?: boolean;
  filesProtected?: boolean | null;
  cloudFolder?: string | null;
  revision?: number | string;
}

interface WriteResponse {
  state?: FinanceState;
  nextState?: FinanceState;
  /** What each write of this request changed, instead of the whole state. */
  changes?: StateChanges[];
}

/** The server is on this computer, but it may be busy, or have many years of data to send. */
const HEALTH_TIMEOUT_MS = 8_000;
const STATE_TIMEOUT_MS = 60_000;
/** The copy for when the server is off waits for a pause in the changes. */
const COPY_DELAY_MS = 5_000;
/** Waits between the attempts to save again; the last one repeats. */
const RETRY_MS = [2_000, 5_000, 15_000, 30_000];

const REVISION_HEADER = 'X-State-Revision';
const PREVIOUS_REVISION_HEADER = 'X-State-Previous-Revision';
/** The database has a password, maybe created in another tab. */
const ENCRYPTED_HEADER = 'X-Data-Encrypted';

/** Asks the server to answer only with what changed. */
const askChanges = (init: RequestInit): RequestInit => ({
  ...init,
  headers: { ...(init.headers as Record<string, string> | undefined), 'X-State-Reply': 'changes' },
});

/** Null when the changes do not fit the state: it has to be read again. */
const applyAll = (state: FinanceState, changes: StateChanges[]): FinanceState | null =>
  changes.reduce<FinanceState | null>((acc, change) => acc && applyStateChanges(acc, change), state);

function readRevision(res: Response, payload: StateResponse): string | null {
  return res.headers.get(REVISION_HEADER) ?? (payload.revision?.toString() || null);
}

export class ApiFinanceDataProvider implements FinanceDataProvider {
  /** Stands in for the server in the test suites; null in the real app. */
  private readonly demo = IS_DEMO ? new DemoDataProvider() : null;
  private backendOnline = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingState: FinanceState | null = null;
  private unloadListenerBound = false;
  private onSaveError: ((error: Error | null) => void) | null = null;
  private onServerState: ((event: ServerStateEvent) => void) | null = null;

  /** Last state known to be in the database, and its revision (null if the API has none). */
  private serverState: FinanceState | null = null;
  private revision: string | null = null;
  /** Writes run one at a time, in the order they were made. */
  private queue: Promise<unknown> = Promise.resolve();
  private queueLength = 0;
  /** A save failed, so the screen holds changes the database does not have. */
  private hasUnsavedChanges = false;
  /** Failures in a row of the change that is waiting. */
  private failures = 0;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.bindUnloadFlush();
  }

  setSaveErrorHandler(handler: ((error: Error | null) => void) | null): void {
    this.onSaveError = handler;
  }

  setServerStateHandler(handler: ((event: ServerStateEvent) => void) | null): void {
    this.onServerState = handler;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    this.queueLength += 1;
    const run = this.queue.then(task).finally(() => {
      this.queueLength -= 1;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private bindUnloadFlush(): void {
    if (this.unloadListenerBound || typeof window === 'undefined') return;
    this.unloadListenerBound = true;

    const flushOnExit = () => {
      if (!this.backendOnline || !this.pendingState) return;
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      // The page may be gone in a moment: send now instead of waiting in the queue
      const save = this.sendPendingState();
      this.queue = Promise.all([this.queue, save]);
    };

    const checkIfVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (this.failures > 0) void this.flushPendingSave();
      else this.checkForServerChanges();
    };

    window.addEventListener('beforeunload', flushOnExit);
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('focus', checkIfVisible);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        void this.flushPendingSave();
        if (this.copyTimer) void this.updateCopy();
      }
      else checkIfVisible();
    });
  }

  private flushPendingSave(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.pendingState || !this.backendOnline) return Promise.resolve();
    return this.enqueue(() => this.sendPendingState());
  }

  private scheduleCopy(): void {
    if (this.demo) return;
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => void this.updateCopy(), COPY_DELAY_MS);
  }

  /** Keeps what the database has, for when the server is off. It never passes through the screen. */
  private async updateCopy(): Promise<void> {
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = null;
    if (!canKeepCopy() || this.revision === null) return;
    try {
      if (await confirmCopy(this.revision)) return;
      const res = await fetchWithTimeout('/api/state', { method: 'GET' }, STATE_TIMEOUT_MS);
      if (res.headers.has(ENCRYPTED_HEADER)) return clearCachedState();
      const revision = res.headers.get(REVISION_HEADER);
      if (res.ok && revision !== null) await saveCopy(await res.blob(), revision);
    } catch {
      // The copy there is has its own date
    }
  }

  /** PUTs what changed over the revision the screen has. Never throws. */
  private async sendPendingState(): Promise<void> {
    const snapshot = this.pendingState;
    this.pendingState = null;
    if (!snapshot) return;

    // Without a revision there is nothing to say the changes are about
    const base = this.revision === null ? null : this.serverState;
    const changes = base && getStateChanges(base, snapshot);
    if (changes && isEmptyChange(changes)) {
      this.markSaved();
      return;
    }

    try {
      // NOTE: Never pass keepalive: true here — Chromium rejects keepalive bodies > 64 KB.
      const res = await fetch('/api/state', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-State-Reply': 'changes',
          ...(this.revision !== null ? { [REVISION_HEADER]: this.revision } : {}),
        },
        body: JSON.stringify(changes ? { changes } : snapshot),
      });
      if (await this.isStaleConflict(res)) {
        await this.reloadServerState({ conflict: true });
        return;
      }
      if (!res.ok) throw await toError(res, 'Falha ao persistir estado');
      this.markSaved();
      const data = (await res.json().catch(() => ({}))) as WriteResponse & { codesChanged?: boolean };
      const isCurrent = this.trackRevision(res);
      // What was created here got its code there: read it back
      const stored = data.codesChanged ? base && data.changes && applyAll(base, data.changes) : snapshot;
      if (!isCurrent || !stored) {
        await this.reloadServerState();
      } else if (data.codesChanged) {
        this.adoptServerState(stored);
      } else {
        this.serverState = stored;
        this.scheduleCopy();
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Erro de rede ao persistir estado');
      console.warn('[FinanceHub] Falha ao persistir estado:', error.message);
      this.hasUnsavedChanges = true;
      // What is on screen since then already includes this change
      this.pendingState ??= snapshot;
      if (isRefused(error)) {
        await this.reloadServerState({ conflict: true, reason: error.message }).catch(() => this.retryLater(error));
        return;
      }
      this.retryLater(error);
    }
  }

  /** The change stays waiting until the database has it. */
  private retryLater(error: Error): void {
    const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
    this.failures += 1;
    if (this.failures === 1) this.onSaveError?.(error);
    // A newer change has its own timer
    this.saveTimer ??= setTimeout(() => void this.flushPendingSave(), wait);
  }

  private markSaved(): void {
    this.hasUnsavedChanges = false;
    if (this.failures > 0) this.onSaveError?.(null);
    this.failures = 0;
  }

  async undoRefused(error: Error): Promise<void> {
    await this.enqueue(() => this.reloadServerState({ conflict: true, reason: error.message }));
  }

  private async isStaleConflict(res: Response): Promise<boolean> {
    if (res.status !== 409) return false;
    const body = (await res
      .clone()
      .json()
      .catch(() => null)) as { code?: string } | null;
    return body?.code === 'STALE_STATE';
  }

  /**
   * Adopts the revision of a write made by this tab. Returns false when the database had
   * already moved past what this tab knew: the revision is then left alone, so that
   * whole-state saves keep being refused until the state is reloaded.
   */
  private trackRevision(res: Response): boolean {
    const next = res.headers.get(REVISION_HEADER);
    if (next === null || next === this.revision) return true;
    const previous = res.headers.get(PREVIOUS_REVISION_HEADER);
    if (this.revision !== null && previous !== this.revision) return false;
    this.revision = next;
    return true;
  }

  private adoptServerState(server: FinanceState, conflict = false, reason?: string): void {
    const base = this.serverState;
    this.serverState = server;
    if (conflict) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.pendingState = null;
      this.hasUnsavedChanges = false;
      this.failures = 0;
    } else if (base && this.pendingState) {
      this.pendingState = mergeState(base, this.pendingState, server);
    }
    // Other writes still waiting (the current one counts as 1) are on screen but not in `server`
    const keepLocal =
      !conflict && (this.pendingState !== null || this.queueLength > 1 || this.hasUnsavedChanges);
    this.scheduleCopy();
    this.onServerState?.({
      server,
      conflict,
      reason,
      resolve: (local, localIsSaved) => {
        if (conflict || !base) return server;
        return mergeState(keepLocal || !localIsSaved ? base : local, local, server);
      },
    });
  }

  private async reloadServerState(options: { conflict?: boolean; reason?: string } = {}): Promise<FinanceState> {
    const res = await fetchWithTimeout('/api/state', { method: 'GET' }, STATE_TIMEOUT_MS);
    if (!res.ok) {
      throw new Error(await extractErrorMessage(res, 'Falha ao recarregar os dados'));
    }
    const payload = (await res.json()) as StateResponse;
    if (!payload?.state || !Array.isArray(payload.state.accounts)) {
      throw new Error('Resposta inválida do servidor ao recarregar os dados.');
    }
    this.revision = readRevision(res, payload);
    this.adoptServerState(payload.state, options.conflict, options.reason);
    return payload.state;
  }

  /** Reloads if another tab or a sync changed the database while this tab was away. */
  private checkForServerChanges(): void {
    if (!this.backendOnline || this.queueLength > 0 || this.pendingState) return;
    void this.enqueue(async () => {
      const res = await fetchWithTimeout('/api/state', { method: 'HEAD' }, HEALTH_TIMEOUT_MS);
      const current = res.ok ? res.headers.get(REVISION_HEADER) : null;
      if (current !== null && current !== this.revision) await this.reloadServerState();
    }).catch((err: unknown) => {
      console.warn('[FinanceHub] Não foi possível conferir se os dados mudaram:', err);
    });
  }

  /**
   * Reads the answer of a write and brings `serverState` up to date. Returns the body and
   * the state the database holds now. Must run inside the queue.
   */
  private async settleWrite<T extends WriteResponse>(
    res: Response,
    errorMessage: string
  ): Promise<{ data: T; state: FinanceState }> {
    if (!res.ok) throw await toError(res, errorMessage);
    const data = (await res.json()) as T;

    const base = this.serverState;
    const isCurrent = this.trackRevision(res);
    const state = data.state ?? data.nextState ?? (base && data.changes ? applyAll(base, data.changes) : null);
    if (isCurrent && state) {
      this.adoptServerState(state);
      return { data, state };
    }
    return { data, state: await this.reloadServerState() };
  }

  /** Quick write: waits for the ones before it and holds the ones after it. */
  private async write<T extends object>(
    url: string,
    init: RequestInit,
    errorMessage: string
  ): Promise<T & { state: FinanceState }> {
    void this.flushPendingSave();
    return this.enqueue(async () => {
      const { data, state } = await this.settleWrite<T & WriteResponse>(
        await fetch(url, askChanges(init)),
        errorMessage
      );
      return { ...data, state };
    });
  }

  /**
   * Sync or import, which can take a minute: edits made meanwhile are not held back, since
   * the server applies the result over the state it has at the end.
   */
  private async runSync<T extends WriteResponse>(
    url: string,
    init: RequestInit,
    errorMessage: string
  ): Promise<{ data: T; state: FinanceState }> {
    await this.flushPendingSave();
    await this.queue;
    const res = await fetch(url, askChanges(init));
    return this.enqueue(() => this.settleWrite<T>(res, errorMessage));
  }

  load(): FinanceState {
    if (this.demo) return this.demo.load();
    // The copy is only for when the server does not answer: see `getOfflineCopy`
    return createEmptyState();
  }

  async getOfflineCopy(): Promise<CachedCopy | null> {
    const copy = this.demo ? null : await readCopy();
    return copy && !hasDemoAccounts(copy.state) ? copy : null;
  }

  async hydrate(): Promise<HydrateResult | null> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return null;
    }
    // After the writes already on their way, so that none is missing from what is read
    return this.enqueue(() => this.readDatabase());
  }

  private async readDatabase(): Promise<HydrateResult | null> {
    try {
      const healthRes = await fetchWithTimeout('/api/health', { method: 'GET' }, HEALTH_TIMEOUT_MS);
      if (!healthRes.ok) {
        this.backendOnline = false;
        return null;
      }

      const health = (await healthRes.json()) as HealthResponse;
      if (!health?.ok) {
        this.backendOnline = false;
        return null;
      }

      const stateRes = await fetchWithTimeout('/api/state', { method: 'GET' }, STATE_TIMEOUT_MS);
      if (!stateRes.ok) {
        this.backendOnline = false;
        return null;
      }

      const payload = (await stateRes.json()) as StateResponse;
      if (!payload?.state || !Array.isArray(payload.state.accounts)) {
        this.backendOnline = false;
        return null;
      }

      if (stateRes.headers.has(ENCRYPTED_HEADER)) clearCachedState();
      const base = this.serverState;
      const waiting = this.pendingState;
      this.backendOnline = true;
      this.serverState = payload.state;
      this.revision = readRevision(stateRes, payload);
      this.hasUnsavedChanges = false;
      this.scheduleCopy();
      // The server went away before the last change was saved
      const state = base && waiting ? mergeState(base, waiting, payload.state) : payload.state;
      this.pendingState = null;
      if (state !== payload.state) this.save(state);

      return {
        state,
        status: {
          online: true,
          mode: payload.mode ?? health.mode ?? 'MOCK',
          pluggyConfigured: Boolean(payload.pluggyConfigured ?? health.pluggyConfigured),
          binanceConfigured: Boolean(payload.binanceConfigured),
          sandbox: Boolean(payload.sandbox ?? health.sandbox),
          b3ImportLogs: Array.isArray(payload.b3ImportLogs) ? payload.b3ImportLogs : [],
          hasDatabase: payload.hasDatabase,
          filesProtected: payload.filesProtected,
          cloudFolder: payload.cloudFolder,
        },
      };
    } catch {
      this.backendOnline = false;
      return null;
    }
  }

  async getBackendStatus(): Promise<BackendStatus> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return OFFLINE_BACKEND_STATUS;
    }

    try {
      const res = await fetchWithTimeout('/api/status', { method: 'GET' }, HEALTH_TIMEOUT_MS);
      // One answer missing is no reason to stop saving: `hydrate` is what decides that
      if (!res.ok) return OFFLINE_BACKEND_STATUS;
      const payload = (await res.json()) as Omit<StateResponse, 'state'>;
      // Saving stays off until hydrate() has loaded the real data: a page that opened
      // offline would otherwise write its placeholder state over the database.
      return {
        online: true,
        mode: payload.mode ?? 'MOCK',
        pluggyConfigured: Boolean(payload.pluggyConfigured),
        binanceConfigured: Boolean(payload.binanceConfigured),
        sandbox: Boolean(payload.sandbox),
        b3ImportLogs: Array.isArray(payload.b3ImportLogs) ? payload.b3ImportLogs : [],
          hasDatabase: payload.hasDatabase,
          filesProtected: payload.filesProtected,
          cloudFolder: payload.cloudFolder,
      };
    } catch {
      return OFFLINE_BACKEND_STATUS;
    }
  }

  save(state: FinanceState): void {
    this.demo?.save(state);

    if (!this.backendOnline || typeof window === 'undefined' || typeof fetch === 'undefined') {
      return;
    }

    this.pendingState = state;
    this.failures = 0;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }

    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushPendingSave();
    }, 100);
  }

  async syncPluggy(
    currentState: FinanceState,
    selectedMonth: string,
    updateId?: string
  ): Promise<PluggySyncResult> {
    if (!this.backendOnline) {
      if (this.demo) return this.demo.syncPluggy(currentState, selectedMonth);
      throw new Error(OFFLINE_MESSAGE);
    }

    const { data, state } = await this.runSync<PluggySyncResult>(
      '/api/sync/pluggy',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedMonth, updateId }),
      },
      'Falha ao sincronizar Pluggy'
    );
    return { ...data, nextState: state };
  }

  async syncB3(currentState: FinanceState, updateId?: string): Promise<B3SyncResult> {
    if (!this.backendOnline) {
      if (this.demo) return this.demo.syncB3(currentState);
      throw new Error(OFFLINE_MESSAGE);
    }

    const { data, state } = await this.runSync<B3SyncResult>(
      '/api/sync/b3',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updateId }),
      },
      'Falha ao sincronizar B3'
    );
    return { ...data, nextState: state };
  }

  resetToSeed(): FinanceState {
    if (!this.demo) throw new Error(OFFLINE_MESSAGE);
    return this.demo.resetToSeed();
  }

  async resetToSeedAsync(): Promise<{ state: FinanceState; mode: DataMode }> {
    if (!this.backendOnline) {
      return { state: this.resetToSeed(), mode: 'MOCK' };
    }

    // Everything is about to be replaced: a save still waiting has no purpose
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.pendingState = null;
    this.hasUnsavedChanges = false;
    this.failures = 0;

    const data = await this.write<{ state: FinanceState; mode?: DataMode }>(
      '/api/state/reset-demo',
      { method: 'POST' },
      'Falha ao resetar dados demo'
    );
    return { state: data.state, mode: data.mode ?? 'MOCK' };
  }

  async createPluggyConnectToken(itemId?: string): Promise<string> {
    const res = await fetch('/api/pluggy/connect-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(itemId ? { itemId } : {}),
    });

    if (!res.ok) {
      throw new Error(
        await extractErrorMessage(res, 'Não foi possível gerar o token Pluggy Connect')
      );
    }

    const data = (await res.json()) as { accessToken?: string };
    if (!data.accessToken) {
      throw new Error('Resposta inválida do servidor: accessToken ausente.');
    }
    return data.accessToken;
  }

  async registerPluggyItem(itemId: string): Promise<PluggyItemConnectResult> {
    const { data, state } = await this.runSync<PluggyItemConnectResult>(
      '/api/pluggy/items',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId }),
      },
      'Não foi possível registrar a conexão Pluggy'
    );
    return { ...data, state };
  }

  async deletePluggyItem(itemId: string): Promise<{ state: FinanceState }> {
    const { state } = await this.runSync<{ state: FinanceState }>(
      `/api/pluggy/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
      'Não foi possível desconectar a instituição'
    );
    return { state };
  }

  async importB3Xlsx(file: File): Promise<B3ImportResult> {
    const formData = new FormData();
    formData.append('file', file);
    const { data, state } = await this.runSync<B3ImportResult>(
      '/api/b3/import',
      { method: 'POST', body: formData },
      'Não foi possível importar a planilha B3'
    );
    return { ...data, nextState: state };
  }

  async syncBenchmarks(): Promise<BenchmarksSyncResult> {
    const { data, state } = await this.runSync<BenchmarksSyncResult>(
      '/api/benchmarks/sync',
      { method: 'POST', headers: { 'Content-Type': 'application/json' } },
      'Não foi possível sincronizar CDI oficial'
    );
    return { ...data, nextState: state };
  }

  async reclassifyNoise(): Promise<ReclassifyNoiseResult> {
    const { data, state } = await this.runSync<ReclassifyNoiseResult>(
      '/api/transactions/reclassify-noise',
      { method: 'POST', headers: { 'Content-Type': 'application/json' } },
      'Não foi possível reclassificar transações'
    );
    return { ...data, nextState: state };
  }

  async patchTransaction(
    id: string,
    patch: TransactionPatch
  ): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      `/api/transactions/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      'Falha ao salvar alteração da transação'
    );
  }

  async bulkUpdateTransactionsApi(
    ids: string[],
    patch: TransactionPatch,
    merchantMemoryEntry?: MerchantMemoryEntry
  ): Promise<{ updatedCount: number; state: FinanceState }> {
    return this.write<{ updatedCount: number }>(
      '/api/transactions/bulk-update',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids,
          patch,
          ...(merchantMemoryEntry ? { merchantMemoryEntry } : {}),
        }),
      },
      'Falha ao salvar atualização em lote'
    );
  }

  async createTagApi(tag: Tag): Promise<{ tag: Tag; state: FinanceState }> {
    return this.write<{ tag: Tag }>(
      '/api/tags',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tag),
      },
      'Falha ao criar tag no banco local'
    );
  }

  async updateTagApi(
    id: string,
    patch: Partial<Omit<Tag, 'id'>>
  ): Promise<{ tag: Tag; state: FinanceState }> {
    return this.write<{ tag: Tag }>(
      `/api/tags/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      'Falha ao atualizar tag no banco local'
    );
  }

  async deleteTagApi(id: string): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      `/api/tags/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      'Falha ao excluir tag no banco local'
    );
  }

  async createBucketApi(
    bucket: BudgetBucket
  ): Promise<{ bucket: BudgetBucket; state: FinanceState }> {
    return this.write<{ bucket: BudgetBucket }>(
      '/api/buckets',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bucket),
      },
      'Falha ao criar balde no banco local'
    );
  }

  async updateBucketApi(
    id: string,
    patch: Partial<Omit<BudgetBucket, 'id'>>
  ): Promise<{ bucket: BudgetBucket; state: FinanceState }> {
    return this.write<{ bucket: BudgetBucket }>(
      `/api/buckets/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      'Falha ao atualizar balde no banco local'
    );
  }

  async deleteBucketApi(id: string): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      `/api/buckets/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      'Falha ao excluir balde no banco local'
    );
  }

  async updateCofrinhoApi(
    id: string,
    patch: Partial<Omit<CofrinhoSnapshot, 'id'>>
  ): Promise<{ cofrinho: CofrinhoSnapshot; state: FinanceState }> {
    return this.write<{ cofrinho: CofrinhoSnapshot }>(
      `/api/cofrinhos/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      'Falha ao atualizar cofrinho no banco local'
    );
  }

  async applySetupApi(choices: SetupChoices): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      '/api/setup',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(choices) },
      'Falha ao gravar as escolhas'
    );
  }

  async savePathApi(path: PathPlan): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      '/api/path',
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(path) },
      'Falha ao gravar os destinos'
    );
  }

  async joinCofrinhoApi(id: string, into: string): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      `/api/cofrinhos/${encodeURIComponent(id)}/join`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ into }) },
      'Falha ao juntar os cofrinhos'
    );
  }

  async separateCofrinhoApi(id: string): Promise<{ state: FinanceState }> {
    return this.write<{ state?: FinanceState }>(
      `/api/cofrinhos/${encodeURIComponent(id)}/separate`,
      { method: 'POST' },
      'Falha ao separar o cofrinho'
    );
  }
}

export const defaultDataProvider: FinanceDataProvider = new ApiFinanceDataProvider();
