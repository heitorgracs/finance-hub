import type { SetupChoices } from '../domain/setup';
import type {
  BenchmarkPoint,
  BudgetBucket,
  CofrinhoSnapshot,
  FinanceState,
  MerchantMemoryEntry,
  Tag,
  Transaction,
} from '../domain/types';
import { mergeState } from '../utils/mergeState';
import { createEmptyState } from './defaults';
import { hasDemoAccounts, IS_DEMO } from './demo';
import { DemoDataProvider } from './demoProvider';
import { readCachedAt, readCachedState, writeCachedState } from './localCache';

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
  getOfflineCopy?(): OfflineCopy;
  getBackendStatus?(): Promise<BackendStatus>;
  resetToSeedAsync?(): Promise<{ state: FinanceState; mode: DataMode }>;
  createPluggyConnectToken?(itemId?: string): Promise<string>;
  registerPluggyItem?(itemId: string): Promise<PluggyItemConnectResult>;
  deletePluggyItem?(itemId: string): Promise<{ state: FinanceState }>;
  importB3Xlsx?(file: File): Promise<B3ImportResult>;
  syncBenchmarks?(): Promise<BenchmarksSyncResult>;
  reclassifyNoise?(): Promise<ReclassifyNoiseResult>;
  setSaveErrorHandler?(handler: ((error: Error) => void) | null): void;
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
  /** Every row the server changed, including the other half of a transfer. */
  transactions?: Transaction[];
}

const REVISION_HEADER = 'X-State-Revision';
const PREVIOUS_REVISION_HEADER = 'X-State-Previous-Revision';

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
  private onSaveError: ((error: Error) => void) | null = null;
  private onServerState: ((event: ServerStateEvent) => void) | null = null;

  /** Last state known to be in the database, and its revision (null if the API has none). */
  private serverState: FinanceState | null = null;
  private revision: string | null = null;
  /** Writes run one at a time, in the order they were made. */
  private queue: Promise<unknown> = Promise.resolve();
  private queueLength = 0;
  /** A save failed, so the screen holds changes the database does not have. */
  private hasUnsavedChanges = false;

  constructor() {
    this.bindUnloadFlush();
  }

  setSaveErrorHandler(handler: ((error: Error) => void) | null): void {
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
      if (document.visibilityState === 'visible') this.checkForServerChanges();
    };

    window.addEventListener('beforeunload', flushOnExit);
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('focus', checkIfVisible);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.flushPendingSave();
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

  /** PUTs the whole state with the revision it is based on. Never throws. */
  private async sendPendingState(): Promise<void> {
    const snapshot = this.pendingState;
    this.pendingState = null;
    if (!snapshot) return;

    try {
      // NOTE: Never pass keepalive: true here — Chromium rejects keepalive bodies > 64 KB.
      const res = await fetch('/api/state', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(this.revision !== null ? { [REVISION_HEADER]: this.revision } : {}),
        },
        body: JSON.stringify(snapshot),
      });
      if (await this.isStaleConflict(res)) {
        await this.reloadServerState({ conflict: true });
        return;
      }
      if (!res.ok) {
        throw new Error(await extractErrorMessage(res, 'Falha ao persistir estado'));
      }
      this.hasUnsavedChanges = false;
      const { codesChanged } = (await res.json().catch(() => ({}))) as { codesChanged?: boolean };
      // What was created here got its code there: read it back
      if (this.trackRevision(res) && !codesChanged) {
        this.serverState = snapshot;
      } else {
        await this.reloadServerState();
      }
    } catch (err) {
      this.hasUnsavedChanges = true;
      const error = err instanceof Error ? err : new Error('Erro de rede ao persistir estado');
      console.warn('[FinanceHub] Falha ao persistir estado:', error.message);
      this.onSaveError?.(error);
    }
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

  private adoptServerState(server: FinanceState, conflict = false): void {
    const base = this.serverState;
    this.serverState = server;
    if (conflict) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.pendingState = null;
      this.hasUnsavedChanges = false;
    } else if (base && this.pendingState) {
      this.pendingState = mergeState(base, this.pendingState, server);
    }
    // Other writes still waiting (the current one counts as 1) are on screen but not in `server`
    const keepLocal =
      !conflict && (this.pendingState !== null || this.queueLength > 1 || this.hasUnsavedChanges);
    writeCachedState(this.pendingState ?? server);
    this.onServerState?.({
      server,
      conflict,
      resolve: (local, localIsSaved) => {
        if (conflict || !base) return server;
        return mergeState(keepLocal || !localIsSaved ? base : local, local, server);
      },
    });
  }

  private async reloadServerState(options: { conflict?: boolean } = {}): Promise<FinanceState> {
    const res = await fetchWithTimeout('/api/state', { method: 'GET' }, 10_000);
    if (!res.ok) {
      throw new Error(await extractErrorMessage(res, 'Falha ao recarregar os dados'));
    }
    const payload = (await res.json()) as StateResponse;
    if (!payload?.state || !Array.isArray(payload.state.accounts)) {
      throw new Error('Resposta inválida do servidor ao recarregar os dados.');
    }
    this.revision = readRevision(res, payload);
    this.adoptServerState(payload.state, options.conflict);
    return payload.state;
  }

  /** Reloads if another tab or a sync changed the database while this tab was away. */
  private checkForServerChanges(): void {
    if (!this.backendOnline || this.queueLength > 0 || this.pendingState) return;
    void this.enqueue(async () => {
      const res = await fetchWithTimeout('/api/state', { method: 'HEAD' }, 5000);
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
    if (!res.ok) throw new Error(await extractErrorMessage(res, errorMessage));
    const data = (await res.json()) as T;

    let state = data.state ?? data.nextState ?? null;
    if (!state && this.serverState && data.transactions) {
      const changed = new Map(data.transactions.map((tx) => [tx.id, tx]));
      const known = new Set(this.serverState.transactions.map((tx) => tx.id));
      state = {
        ...this.serverState,
        transactions: [
          ...data.transactions.filter((tx) => !known.has(tx.id)),
          ...this.serverState.transactions.map((tx) => changed.get(tx.id) ?? tx),
        ],
      };
    }

    if (this.trackRevision(res) && state) {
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
        await fetch(url, init),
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
    const res = await fetch(url, init);
    return this.enqueue(() => this.settleWrite<T>(res, errorMessage));
  }

  load(): FinanceState {
    if (this.demo) return this.demo.load();
    const cached = readCachedState();
    return cached && !hasDemoAccounts(cached) ? cached : createEmptyState();
  }

  getOfflineCopy(): OfflineCopy {
    const cached = this.demo ? null : readCachedState();
    return { exists: cached !== null && !hasDemoAccounts(cached), savedAt: readCachedAt() };
  }

  async hydrate(): Promise<HydrateResult | null> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return null;
    }

    try {
      const healthRes = await fetchWithTimeout('/api/health', { method: 'GET' }, 1800);
      if (!healthRes.ok) {
        this.backendOnline = false;
        return null;
      }

      const health = (await healthRes.json()) as HealthResponse;
      if (!health?.ok) {
        this.backendOnline = false;
        return null;
      }

      const stateRes = await fetchWithTimeout('/api/state', { method: 'GET' }, 5000);
      if (!stateRes.ok) {
        this.backendOnline = false;
        return null;
      }

      const payload = (await stateRes.json()) as StateResponse;
      if (!payload?.state || !Array.isArray(payload.state.accounts)) {
        this.backendOnline = false;
        return null;
      }

      this.backendOnline = true;
      this.serverState = payload.state;
      this.revision = readRevision(stateRes, payload);
      this.hasUnsavedChanges = false;
      writeCachedState(payload.state);

      return {
        state: payload.state,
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
      const res = await fetchWithTimeout('/api/state', { method: 'GET' }, 3000);
      if (!res.ok) {
        this.backendOnline = false;
        return OFFLINE_BACKEND_STATUS;
      }
      const payload = (await res.json()) as StateResponse;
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
      this.backendOnline = false;
      return OFFLINE_BACKEND_STATUS;
    }
  }

  save(state: FinanceState): void {
    // Offline, the copy stays as the database was: what is changed here is not saved.
    if (this.backendOnline || this.demo) writeCachedState(state);

    if (!this.backendOnline || typeof window === 'undefined' || typeof fetch === 'undefined') {
      return;
    }

    this.pendingState = state;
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
