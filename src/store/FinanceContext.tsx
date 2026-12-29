import type { TagSuggestion } from '../domain/bankCategories';
import { getFirstRoute } from '../domain/goals';
import { applySetup, type SetupChoices } from '../domain/setup';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  BudgetBucket,
  ClassificationRule,
  CofrinhoSnapshot,
  DebtContract,
  FinancialAccount,
  FinanceState,
  PathPlan,
  SetupDraft,
  MerchantMemoryEntry,
  PluggyItemConnection,
  RecurringTemplate,
  RouteId,
  Tag,
  ThemeMode,
  ToastMessage,
  ReserveUse,
  Transaction,
  TransactionFilterPreset as BaseTransactionFilterPreset,
  TransactionType,
  UserPreferences,
  UserSetField,
} from '../domain/types';
import { applyRulesToTransactions } from '../domain/rulesEngine';
import { replacePrimaryTag } from '../domain/replacePrimaryTag';
import { followCofrinhoPair, linkCofrinhoPayment, withCofrinhoPairs } from '../domain/cofrinhoPayments';
import { getLaunchDate, getOwnAmount } from '../domain/recurrences';
import { describeSync } from '../domain/stories/accounts';
import { formatSyncTimestampBR, setRounded } from '../utils/format';
import { normalizeMerchantKey } from '../domain/merchantNormalizer';
import {
  getDaysInMonth,
  getInvoiceMonthForDate,
  round2,
  shiftMonth,
} from '../domain/calculations';
import {
  defaultDataProvider,
  isRefused,
  OFFLINE_BACKEND_STATUS,
  type B3ImportResult,
  type BackendStatus,
  type FinanceDataProvider,
  type OfflineCopy,
  type TransactionPatch,
} from '../data/provider';
import { DEFAULT_BUDGET_BUCKETS } from '../data/defaults';
import { DEMO_MONTH, hasDemoAccounts, IS_DEMO } from '../data/demo';
import { currentMonth, todayIso } from '../domain/localDate';
import { useUpdates, type UpdatesApi } from './useUpdates';

const THEME_STORAGE_KEY = 'fh_theme';
const PRIVACY_STORAGE_KEY = 'fh_privacy';
/** Opening the app again this soon does not read the banks again. */
const SYNC_REST = 30 * 60_000;

const VALID_ROUTES: readonly RouteId[] = [
  'path',
  'closing',
  'days',
  'habits',
  'bills',
  'home',
  'transactions',
  'budget',
  'accounts',
  'invoices',
  'investments',
  'yields',
  'debts',
  'tags',
  'settings',
];

function isValidRoute(value: unknown): value is RouteId {
  return typeof value === 'string' && (VALID_ROUTES as readonly string[]).includes(value);
}

function parseRouteFromHash(hash: string): RouteId | null {
  const cleaned = hash.replace(/^#\/?/, '').split('?')[0].trim();
  return isValidRoute(cleaned) ? cleaned : null;
}

function readInitialRoute(): RouteId {
  if (typeof window === 'undefined') return 'home';
  return parseRouteFromHash(window.location.hash) ?? 'home';
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // ignore
  }
  return 'dark';
}

function readBooleanFlag(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return fallback;
}

export interface TransactionFilterPreset extends BaseTransactionFilterPreset {
  /** Only transactions waiting for the user's answer. */
  needsReview?: boolean;
}

const USER_SET_FIELDS: readonly UserSetField[] = [
  'bucketId',
  'tagIds',
  'isInternalTransfer',
  'isHiddenFromReports',
];

/**
 * Applies a user edit the same way the server does: remembers which fields were set by hand
 * and keeps bucket and cash-flow category coherent with type and internal transfer.
 */
function applyUserPatch(
  tx: Transaction,
  patch: TransactionPatch,
  bucketMap: Map<string, BudgetBucket>
): Transaction {
  const { review, ...fields } = patch;
  const merged: Transaction = { ...tx, ...fields };
  if (review === null) delete merged.review;
  else if (review !== undefined) merged.review = review;

  const touched = USER_SET_FIELDS.filter((field) => patch[field] !== undefined);
  if (touched.length > 0) {
    merged.userSetFields = [...new Set([...(tx.userSetFields ?? []), ...touched])];
  }

  if (typeof fields.amount === 'number') merged.amount = round2(Math.abs(fields.amount));
  if (merged.type === 'INCOME') merged.bucketId = null;

  if (merged.isInternalTransfer) {
    merged.cashFlowCategory = 'INTERNAL';
    return merged;
  }
  if (fields.cashFlowCategory !== undefined) return merged;

  if (merged.type === 'INCOME') {
    if (['INTERNAL', 'CONSUMPTION', 'APORTE'].includes(merged.cashFlowCategory ?? '')) {
      merged.cashFlowCategory = undefined;
    }
  } else if (merged.type === 'EXPENSE') {
    const wasInternal = merged.cashFlowCategory === 'INTERNAL';
    if (wasInternal || fields.type !== undefined || fields.bucketId !== undefined) {
      const bucket = merged.bucketId ? bucketMap.get(merged.bucketId) : undefined;
      if (bucket?.kind === 'INVESTMENT') {
        merged.cashFlowCategory = 'APORTE';
      } else if (
        wasInternal ||
        !merged.cashFlowCategory ||
        merged.cashFlowCategory === 'APORTE'
      ) {
        merged.cashFlowCategory = 'CONSUMPTION';
      }
    }
  }
  return merged;
}

export interface AddTransactionOptions {
  installmentsCount?: number;
  applyRules?: boolean;
  /** Paid straight from this cofrinho: the account keeps its balance. */
  fromCofrinhoId?: string;
}

/** What each answer means for the reports; the bucket and tag only make sense for spending. */
export function getReserveUsePatch(use: ReserveUse) {
  return use === 'SPENDING'
    ? { reserveUse: use, isInternalTransfer: false }
    : { reserveUse: use, isInternalTransfer: true, bucketId: null, tagIds: [] as string[] };
}

export interface SplitPartInput {
  /** Only for money reserved in someone else's cofrinho. */
  reserveUse?: ReserveUse;
  description: string;
  amount: number;
  bucketId: string | null;
  tagIds?: string[];
}

export interface PendingMemorySuggestion {
  merchantKey: string;
  label: string;
  bucketId: string | null;
  tagIds: string[];
  siblingCount: number;
  siblingIds: string[];
  months: string[];
  sourceType: Transaction['type'];
}

export interface PropagationRowOverride {
  bucketId?: string | null;
  tagIds?: string[];
}

export interface FinanceContextValue extends UpdatesApi {
  // Core domain state
  state: FinanceState;

  // UI & navigation state
  activeRoute: RouteId;
  setActiveRoute: (route: RouteId) => void;
  goBack: () => void;
  goForward: () => void;
  navigateToTransactions: (preset?: TransactionFilterPreset) => void;
  selectedMonth: string;
  availableMonths: string[];
  setSelectedMonth: (month: string) => void;
  /** First month when several are seen together; they end in `selectedMonth`. */
  periodStart: string | null;
  setPeriod: (from: string, to: string) => void;
  goToPreviousMonth: () => void;
  goToNextMonth: () => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  privacyMode: boolean;
  togglePrivacyMode: () => void;
  /** False until the stored data has been read; nothing should show numbers before that. */
  isReady: boolean;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  isSyncing: boolean;
  txFilterPreset: TransactionFilterPreset | null;
  setTxFilterPreset: (preset: TransactionFilterPreset | null) => void;
  clearTxFilterPreset: () => void;

  // Transaction mutations
  addTransaction: (
    input: Omit<Transaction, 'id'>,
    options?: AddTransactionOptions
  ) => Transaction[];
  updateTransaction: (id: string, patch: TransactionPatch) => void;
  deleteTransaction: (id: string) => void;
  splitTransaction: (id: string, parts: SplitPartInput[]) => void;
  applyTagSuggestions: (groups: TagSuggestion[]) => void;
  /** Opens the first setup again, or leaves it for later. */
  setSetupStatus: (status: NonNullable<FinanceState['setup']>) => void;
  /** Keeps the answers for later. Null drops them. */
  saveSetupDraft: (draft: SetupDraft | null, status?: NonNullable<FinanceState['setup']>) => void;
  /** Saves every choice of the setup at once. False when nothing was saved. */
  confirmSetup: (choices: SetupChoices) => Promise<boolean>;
  /** Goals and what was agreed about the months. False when nothing was saved. */
  savePath: (path: PathPlan, done?: string) => Promise<boolean>;
  /** Opens Hábitos on the habit of a place. */
  openHabit: (placeKey: string) => void;
  habitPlace: string | null;
  clearHabitPlace: () => void;
  bulkUpdateTransactions: (
    ids: string[],
    patch: TransactionPatch
  ) => void;
  bulkDeleteTransactions: (ids: string[]) => void;
  /** Lets the next sync bring back the bank transactions that were deleted here. */
  restoreDeletedTransactions: () => void;
  toggleInternalTransfer: (id: string) => void;
  toggleHiddenFromReports: (id: string) => void;

  // Recurrences
  addRecurrence: (input: Omit<RecurringTemplate, 'id'>) => RecurringTemplate;
  updateRecurrence: (id: string, patch: Partial<Omit<RecurringTemplate, 'id'>>) => void;
  toggleRecurrence: (id: string) => void;
  /** The user said a suggestion is not a recurrence. */
  dismissRecurrence: (key: string) => void;
  restoreRecurrenceSuggestions: () => void;
  deleteRecurrence: (id: string) => void;
  generateRecurrenceInMonth: (id: string, month?: string) => Transaction | null;
  /** `ids` limits it to these; the bank sends the others. */
  generateAllDueRecurrences: (month?: string, ids?: readonly string[]) => number;

  // Accounts & Connections
  addAccount: (
    input: Omit<FinancialAccount, 'id' | 'lastSyncedAt'> & { createConnection?: boolean }
  ) => FinancialAccount;
  updateAccount: (id: string, patch: Partial<Omit<FinancialAccount, 'id'>>) => void;
  updateCardClosingDay: (accountId: string, closingDay: number, dueDay?: number) => void;
  deleteAccount: (id: string) => void;
  connectMockPluggyInstitution: (
    institutionName: string,
    category?: PluggyItemConnection['category']
  ) => void;

  // Tags
  addTag: (input: Omit<Tag, 'id'>) => Tag;
  updateTag: (id: string, patch: Partial<Omit<Tag, 'id'>>) => void;
  deleteTag: (id: string) => void;

  // Buckets & Preferences
  updateBuckets: (buckets: BudgetBucket[]) => void;
  addBucket: (input: Omit<BudgetBucket, 'id'>) => BudgetBucket;
  updateBucket: (id: string, patch: Partial<Omit<BudgetBucket, 'id'>>) => void;
  deleteBucket: (id: string) => void;
  updateCofrinho: (id: string, patch: Partial<Omit<CofrinhoSnapshot, 'id'>>) => void;
  /** Makes `id` the continuation of `into`. Resolves to false when it could not be saved. */
  joinCofrinho: (id: string, into: string) => Promise<boolean>;
  separateCofrinho: (id: string) => Promise<boolean>;
  resetBucketsToDefault: () => void;
  updatePreferences: (patch: Partial<UserPreferences>) => void;

  // Auto-Classification Rules
  addRule: (input: Omit<ClassificationRule, 'id'>) => ClassificationRule;
  updateRule: (id: string, patch: Partial<Omit<ClassificationRule, 'id'>>) => void;
  toggleRule: (id: string) => void;
  deleteRule: (id: string) => void;
  previewRulesBatch: () => { updatedCount: number; matchedCount: number };
  runRulesBatch: () => { updatedCount: number; matchedCount: number };

  // Debts
  addDebt: (input: Omit<DebtContract, 'id'>) => DebtContract;
  updateDebt: (id: string, patch: Partial<Omit<DebtContract, 'id'>>) => void;
  payDebtInstallment: (id: string) => void;
  payOffDebt: (id: string) => void;
  deleteDebt: (id: string) => void;

  // Sync & Reset
  syncPluggy: () => Promise<void>;
  syncB3: () => Promise<void>;
  syncAll: () => Promise<void>;
  resetDemoData: () => void;
  /** False whenever the app holds real data, so the reset is never offered over it. */
  canResetDemo: boolean;
  /** Set while the server is off: what the browser can still show. */
  offlineCopy: OfflineCopy | null;
  reconnect: () => Promise<boolean>;

  // Backend & Real Integrations (Pluggy + B3 .xlsx)
  backendStatus: BackendStatus;
  refreshBackendStatus: () => Promise<void>;
  createPluggyConnectToken: (itemId?: string) => Promise<string>;
  connectPluggyItem: (itemId: string) => Promise<void>;
  disconnectPluggyItem: (itemId: string) => Promise<void>;
  importB3Xlsx: (file: File) => Promise<B3ImportResult>;
  syncBenchmarks: () => Promise<void>;
  reclassifyNoise: () => Promise<void>;

  // Smart Classification Memory
  pendingMemorySuggestion: PendingMemorySuggestion | null;
  dismissMemorySuggestion: () => void;
  applyMerchantMemoryToSiblings: (
    merchantKey: string,
    bucketId: string | null,
    tagIds: string[],
    selectedIds?: string[],
    perRowOverrides?: Record<string, PropagationRowOverride>,
    sourceType?: TransactionType
  ) => number;
}

/** Removes rows and remembers those that came from the bank, so that a sync does not add them again. */
function withoutTransactions(state: FinanceState, ids: ReadonlySet<string>) {
  const deleted = state.transactions.flatMap((tx) =>
    ids.has(tx.id) && tx.pluggyTransactionId ? [tx.pluggyTransactionId] : []
  );
  return {
    transactions: state.transactions.filter((tx) => !ids.has(tx.id)),
    ...(deleted.length > 0
      ? {
          deletedPluggyTransactionIds: [
            ...new Set([...(state.deletedPluggyTransactionIds ?? []), ...deleted]),
          ],
        }
      : {}),
  };
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

interface FinanceProviderProps {
  children: React.ReactNode;
  provider?: FinanceDataProvider;
}

export function FinanceProvider({
  children,
  provider = defaultDataProvider,
}: FinanceProviderProps) {
  const [state, setState] = useState<FinanceState>(() => provider.load());
  const [activeRoute, setActiveRouteState] = useState<RouteId>(readInitialRoute);
  const [selectedMonth, setSelectedMonth] = useState<string>(IS_DEMO ? DEMO_MONTH : currentMonth());
  const [period, storePeriod] = useState<{ from: string; to: string } | null>(null);
  // Choosing a month anywhere leaves the period
  const periodStart = period?.to === selectedMonth ? period.from : null;
  useEffect(() => {
    storePeriod((prev) => (prev?.to === selectedMonth ? prev : null));
  }, [selectedMonth]);
  const setPeriod = useCallback((from: string, to: string) => {
    storePeriod(from < to ? { from, to } : null);
    setSelectedMonth(to);
  }, []);
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [privacyMode, setPrivacyMode] = useState<boolean>(() =>
    readBooleanFlag(PRIVACY_STORAGE_KEY, false)
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [txFilterPreset, setTxFilterPreset] = useState<TransactionFilterPreset | null>(
    null
  );
  const [backendStatus, setBackendStatus] = useState<BackendStatus>(OFFLINE_BACKEND_STATUS);
  const updatesApi = useUpdates(backendStatus.online, isSyncing);
  const [pendingMemorySuggestion, setPendingMemorySuggestion] =
    useState<PendingMemorySuggestion | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  // Before any screen writes an amount
  setRounded(state.preferences.roundTotals ?? false);

  const backendOnlineRef = useRef(backendStatus.online);
  backendOnlineRef.current = backendStatus.online;

  const activeRouteRef = useRef(activeRoute);
  activeRouteRef.current = activeRoute;

  /** States that need no whole-state save: already in the database, or sent by a granular call. */
  const savedStatesRef = useRef(new WeakSet<FinanceState>());
  const lastServerStateRef = useRef<FinanceState | null>(null);
  const hydrationCompleteRef = useRef(!provider.hydrate);
  const [isReady, setIsReady] = useState(!provider.hydrate);
  /** The server did not answer: only the copy kept by the browser, if any, can be shown. */
  const [offlineCopy, setOfflineCopy] = useState<OfflineCopy | null>(null);
  const isOfflineRef = useRef(false);

  // Sync activeRoute with browser History API (#/<route>) so MB4/MB5 and Alt+Arrows work natively
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // The address may have changed between the first render and now
    const initial = parseRouteFromHash(window.location.hash) ?? activeRouteRef.current;
    if (initial !== activeRouteRef.current) setActiveRouteState(initial);
    window.history.replaceState({ route: initial }, '', `#/${initial}`);

    const handlePopState = (event: PopStateEvent) => {
      const stateRoute = (event.state as { route?: unknown } | null)?.route;
      const next = isValidRoute(stateRoute)
        ? stateRoute
        : parseRouteFromHash(window.location.hash) ?? 'home';
      setActiveRouteState(next);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Opened without an address: the first screen is the one the user chose, known only with the data
  const hasNoAddress = useRef(typeof window !== 'undefined' && parseRouteFromHash(window.location.hash) === null);
  useLayoutEffect(() => {
    if (!isReady || !hasNoAddress.current) return;
    hasNoAddress.current = false;
    const first = getFirstRoute(stateRef.current);
    if (activeRouteRef.current !== 'home' || first === 'home') return;
    setActiveRouteState(first);
    window.history.replaceState({ route: first }, '', `#/${first}`);
  }, [isReady]);

  // Before the first paint with the data, so that no amount shows by accident
  const hasOpened = useRef(false);
  useLayoutEffect(() => {
    if (!isReady || hasOpened.current) return;
    hasOpened.current = true;
    if (stateRef.current.preferences.startHidden) setPrivacyMode(true);
  }, [isReady]);

  /** Changes the state without a whole-state save, unless it was already waiting for one. */
  const setSavedState = useCallback((update: (prev: FinanceState) => FinanceState) => {
    setState((prev) => {
      const next = update(prev);
      if (savedStatesRef.current.has(prev)) savedStatesRef.current.add(next);
      return next;
    });
  }, []);

  /** Shows a state that came from the server, unless the provider has already announced it. */
  const showServerState = useCallback((next: FinanceState) => {
    if (lastServerStateRef.current === next) return;
    savedStatesRef.current.add(next);
    setState(next);
  }, []);

  /** Reads the database. Returns false, and shows the offline notice, when the server is off. */
  const connect = useCallback(async (): Promise<boolean> => {
    if (!provider.hydrate) return true;
    const result = await provider.hydrate().catch(() => null);
    const isFirst = !hydrationCompleteRef.current;
    // Only when nothing was read yet: what is on screen is never older than the copy
    const copy = result || IS_DEMO ? null : ((await provider.getOfflineCopy?.().catch(() => null)) ?? null);
    hydrationCompleteRef.current = true;
    if (result) {
      isOfflineRef.current = false;
      setOfflineCopy(null);
      showServerState(result.state);
      setBackendStatus(result.status);
      if (hasDemoAccounts(result.state)) setSelectedMonth(DEMO_MONTH);
    } else if (!IS_DEMO) {
      isOfflineRef.current = true;
      if (isFirst && copy) showServerState(copy.state);
      setOfflineCopy((prev) => prev ?? (isFirst
        ? { exists: copy !== null, savedAt: copy?.savedAt ?? null }
        // What is on screen came from the server until now
        : { exists: true, savedAt: new Date().toISOString() }));
    }
    setIsReady(true);
    return result !== null;
  }, [provider, showServerState]);

  useEffect(() => {
    void connect();
  }, [connect]);

  // The page often opens a few seconds before the server is up
  const isOffline = offlineCopy !== null;
  useEffect(() => {
    if (!isOffline) return;
    const timer = window.setInterval(() => void connect(), 4000);
    return () => window.clearInterval(timer);
  }, [isOffline, connect]);

  // Persist domain state changes to provider (localStorage + PUT /api/state when online)
  useEffect(() => {
    // Offline changes must not overwrite the database when the server comes back
    if (!hydrationCompleteRef.current || isOfflineRef.current) {
      return;
    }
    if (savedStatesRef.current.has(state)) return;
    savedStatesRef.current.add(state);
    provider.save(state);
  }, [provider, state]);

  // Sync theme to DOM attribute & localStorage
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRIVACY_STORAGE_KEY, String(privacyMode));
    } catch {
      // ignore
    }
  }, [privacyMode]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = makeId('toast');
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  // Surface any background PUT /api/state failures as explicit error toasts
  useEffect(() => {
    if (!provider.setSaveErrorHandler) return;
    provider.setSaveErrorHandler((err) => {
      pushToast(
        err
          ? {
              title: 'A última alteração ainda não foi salva',
              description: `Vou tentar de novo sozinho; não feche o app. ${err.message}`,
              variant: 'error',
            }
          : { title: 'Alteração salva', variant: 'success' }
      );
    });
    return () => {
      provider.setSaveErrorHandler?.(null);
    };
  }, [provider, pushToast]);

  useEffect(() => {
    if (!provider.setServerStateHandler) return;
    provider.setServerStateHandler(({ server, resolve, conflict, reason }) => {
      lastServerStateRef.current = server;
      setState((prev) => {
        const localIsSaved = savedStatesRef.current.has(prev);
        const next = resolve(prev, localIsSaved);
        if (localIsSaved || conflict) savedStatesRef.current.add(next);
        return next;
      });
      if (conflict) {
        pushToast({
          title: reason ? 'A alteração não foi aceita' : 'Os dados mudaram em outra aba',
          description: reason
            ? `${reason} A tela voltou ao que está salvo.`
            : 'Atualizei a tela; refaça a última alteração.',
          variant: 'warning',
        });
      }
    });
    return () => {
      provider.setServerStateHandler?.(null);
    };
  }, [provider, pushToast]);

  /** A quick write failed: the change goes with the next whole save, unless it can never be accepted. */
  const recoverWrite = useCallback(
    (err: unknown) => {
      if (isRefused(err) && provider.undoRefused) {
        void provider.undoRefused(err).catch(() => setState((prev) => ({ ...prev })));
        return;
      }
      // A new object is a state not known as saved
      setState((prev) => ({ ...prev }));
    },
    [provider]
  );

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const togglePrivacyMode = useCallback(() => {
    setPrivacyMode((prev) => !prev);
  }, []);

  const goToPreviousMonth = useCallback(() => {
    setSelectedMonth((prev) => shiftMonth(prev, -1));
  }, []);

  const goToNextMonth = useCallback(() => {
    setSelectedMonth((prev) => shiftMonth(prev, 1));
  }, []);

  const setActiveRoute = useCallback((next: RouteId) => {
    if (next === activeRouteRef.current) return;
    setActiveRouteState(next);
    if (typeof window !== 'undefined') {
      window.history.pushState({ route: next }, '', `#/${next}`);
    }
  }, []);

  const goBack = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.back();
    }
  }, []);

  const goForward = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.forward();
    }
  }, []);

  const navigateToTransactions = useCallback(
    (preset?: TransactionFilterPreset) => {
      if (preset?.month) {
        setSelectedMonth(preset.month);
      }
      setTxFilterPreset(preset ?? null);
      setActiveRoute('transactions');
    },
    [setActiveRoute]
  );

  const [habitPlace, setHabitPlace] = useState<string | null>(null);
  const clearHabitPlace = useCallback(() => setHabitPlace(null), []);
  const openHabit = useCallback(
    (placeKey: string) => {
      setHabitPlace(placeKey);
      setActiveRoute('habits');
    },
    [setActiveRoute]
  );

  const clearTxFilterPreset = useCallback(() => {
    setTxFilterPreset(null);
  }, []);

  // -------------------------------------------------------------------------
  // Transactions CRUD
  // -------------------------------------------------------------------------

  const addTransaction = useCallback(
    (
      input: Omit<Transaction, 'id'>,
      options?: AddTransactionOptions
    ): Transaction[] => {
      const current = stateRef.current;
      const count = Math.max(1, Math.min(48, options?.installmentsCount ?? 1));
      const account = current.accounts.find((a) => a.id === input.accountId);
      const isCard = account?.type === 'CREDIT_CARD';
      const bucket = current.buckets.find((b) => b.id === input.bucketId);

      const resolvedCategory =
        input.cashFlowCategory ??
        (input.isInternalTransfer || input.type === 'TRANSFER'
          ? 'INTERNAL'
          : input.type === 'EXPENSE' && bucket?.kind === 'INVESTMENT'
            ? 'APORTE'
            : input.type === 'EXPENSE'
              ? 'CONSUMPTION'
              : undefined);

      const groupId = count > 1 ? makeId('inst') : undefined;
      const baseMonth = input.date.slice(0, 7);
      const baseDay = Number(input.date.slice(8, 10)) || 1;
      const baseInvoiceMonth =
        input.invoiceMonth || (account ? getInvoiceMonthForDate(input.date, account) : baseMonth);

      let created: Transaction[] = Array.from({ length: count }, (_, idx) => {
        const targetMonth = shiftMonth(baseMonth, idx);
        const maxDay = getDaysInMonth(targetMonth);
        const day = Math.min(baseDay, maxDay);
        const date = `${targetMonth}-${String(day).padStart(2, '0')}`;
        const invoiceMonth = isCard ? shiftMonth(baseInvoiceMonth, idx) : undefined;
        const description =
          count > 1 && !input.description.includes(`(${idx + 1}/${count})`)
            ? `${input.description} (${idx + 1}/${count})`
            : input.description;

        return {
          ...input,
          id: makeId('tx'),
          amount: round2(Math.abs(input.amount)),
          description,
          date,
          invoiceMonth,
          cashFlowCategory: resolvedCategory,
          installment:
            count > 1 && groupId
              ? { current: idx + 1, total: count, groupId }
              : input.installment,
        };
      });

      const cofrinho = current.cofrinhos?.find((c) => c.id === options?.fromCofrinhoId);
      if (cofrinho) created = created.flatMap((tx) => linkCofrinhoPayment(tx, cofrinho, makeId('tx')));

      if (options?.applyRules) {
        created = applyRulesToTransactions(created, current.rules, current.buckets).transactions;
      }

      setState((prev) => {
        const nextAccounts = prev.accounts.map((acc) => {
          if (acc.id !== input.accountId || acc.type === 'CREDIT_CARD' || cofrinho) return acc;
          const first = created[0];
          if (!first) return acc;
          const delta = first.type === 'INCOME' ? first.amount : -first.amount;
          return {
            ...acc,
            availableBalance: round2(acc.availableBalance + delta),
          };
        });

        const nextTransactions = [...created, ...prev.transactions].sort(
          (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
        );

        return {
          ...prev,
          accounts: nextAccounts,
          transactions: nextTransactions,
        };
      });

      pushToast({
        title:
          count > 1
            ? `${count} parcelas lançadas`
            : 'Transação adicionada',
        description: input.description,
        variant: 'success',
      });

      return created;
    },
    [pushToast]
  );

  const dismissMemorySuggestion = useCallback(() => {
    setPendingMemorySuggestion(null);
  }, []);

  const applyMerchantMemoryToSiblings = useCallback(
    (
      merchantKey: string,
      bucketId: string | null,
      tagIds: string[],
      selectedIds?: string[],
      perRowOverrides?: Record<string, PropagationRowOverride>,
      sourceType?: TransactionType
    ): number => {
      if (!merchantKey) return 0;
      const current = stateRef.current;
      const allowedIds = selectedIds ? new Set(selectedIds) : null;

      const resolvedByTxId = new Map<
        string,
        { bucketId?: string | null; tagIds?: string[] }
      >();
      let sampleDescription = merchantKey;

      for (const tx of current.transactions) {
        if (tx.isInternalTransfer || tx.isHiddenFromReports) continue;
        if (sourceType && tx.type !== sourceType) continue;
        if (allowedIds && !allowedIds.has(tx.id)) continue;
        if (normalizeMerchantKey(tx.description) !== merchantKey) continue;

        const override = perRowOverrides?.[tx.id];
        const nextBucketId =
          tx.type === 'INCOME'
            ? null
            : override && 'bucketId' in override
              ? (override.bucketId ?? null)
              : bucketId !== null
                ? bucketId
                : tx.bucketId;
        const nextTagIds =
          override && override.tagIds !== undefined
            ? [...override.tagIds]
            : tagIds.length > 0
              ? replacePrimaryTag(tx.tagIds, ...tagIds)
              : tx.tagIds;
        const bucketChanged = nextBucketId !== tx.bucketId;
        const tagsChanged =
          nextTagIds.length !== tx.tagIds.length ||
          nextTagIds.some((t, i) => tx.tagIds[i] !== t);

        if (bucketChanged || tagsChanged) {
          // Only what changes counts as a manual choice for this transaction
          resolvedByTxId.set(tx.id, {
            ...(bucketChanged ? { bucketId: nextBucketId } : {}),
            ...(tagsChanged ? { tagIds: nextTagIds } : {}),
          });
          sampleDescription = tx.description;
        }
      }

      const targetIds = Array.from(resolvedByTxId.keys());
      const useGranularApi =
        backendOnlineRef.current &&
        Boolean(provider.bulkUpdateTransactionsApi) &&
        targetIds.length > 0;

      const applyChange = useGranularApi ? setSavedState : setState;
      if (targetIds.length > 0) {
        applyChange((prev) => {
          const bucketMap = new Map(prev.buckets.map((b) => [b.id, b]));
          const nextTransactions = prev.transactions.map((tx) => {
            const resolved = resolvedByTxId.get(tx.id);
            return resolved ? applyUserPatch(tx, resolved, bucketMap) : tx;
          });

          return {
            ...prev,
            transactions: nextTransactions,
          };
        });
      }

      setPendingMemorySuggestion(null);

      if (useGranularApi && provider.bulkUpdateTransactionsApi) {
        // Group IDs by identical (bucketId, tagIds) so per-row overrides persist cleanly
        const groups = new Map<
          string,
          { ids: string[]; patch: { bucketId?: string | null; tagIds?: string[] } }
        >();
        for (const [txId, resolved] of resolvedByTxId.entries()) {
          const key = JSON.stringify(resolved);
          const existing = groups.get(key);
          if (existing) {
            existing.ids.push(txId);
          } else {
            groups.set(key, { ids: [txId], patch: resolved });
          }
        }

        const memoryEntry: MerchantMemoryEntry = {
          merchantKey,
          ...(sourceType ? { transactionType: sourceType } : {}),
          sampleDescription,
          bucketId,
          tagIds: [...tagIds],
          updatedAt: new Date().toISOString(),
        };

        const groupList = Array.from(groups.values());
        void (async () => {
          for (let idx = 0; idx < groupList.length; idx += 1) {
            const grp = groupList[idx];
            await provider.bulkUpdateTransactionsApi!(
              grp.ids,
              grp.patch,
              idx === 0 ? memoryEntry : undefined
            );
          }
        })().catch(recoverWrite);
      }

      if (targetIds.length > 0) {
        pushToast({
          title: `${targetIds.length} ${targetIds.length === 1 ? 'transação atualizada' : 'transações atualizadas'}`,
          description: 'Classificação replicada pela memória automática.',
          variant: 'success',
        });
      }
      return targetIds.length;
    },
    [provider, pushToast]
  );

  const updateTransaction = useCallback(
    (id: string, patch: TransactionPatch) => {
      const current = stateRef.current;
      const existing = current.transactions.find((t) => t.id === id);

      const nextType = patch.type ?? existing?.type;
      const sanitizedPatch: TransactionPatch =
        nextType === 'INCOME' && patch.bucketId !== undefined
          ? { ...patch, bucketId: null }
          : patch;

      // The answer to a pending question is about this transaction only: a 13th salary must
      // not teach the app to tag every salary from the same employer.
      const isClassificationPatch =
        sanitizedPatch.review === undefined &&
        (sanitizedPatch.bucketId !== undefined || sanitizedPatch.tagIds !== undefined);

      let suggestionCandidate: PendingMemorySuggestion | null = null;
      let memoryEntryToUpsert: MerchantMemoryEntry | null = null;

      if (existing && isClassificationPatch) {
        const mergedBucketId =
          nextType === 'INCOME'
            ? null
            : sanitizedPatch.bucketId !== undefined
              ? sanitizedPatch.bucketId
              : existing.bucketId;
        const mergedTagIds =
          sanitizedPatch.tagIds !== undefined ? sanitizedPatch.tagIds : existing.tagIds;
        const isReportable =
          !(sanitizedPatch.isInternalTransfer ?? existing.isInternalTransfer) &&
          !(sanitizedPatch.isHiddenFromReports ?? existing.isHiddenFromReports);

        if (isReportable && (mergedBucketId !== null || mergedTagIds.length > 0)) {
          const merchantKey = normalizeMerchantKey(
            sanitizedPatch.description ?? existing.description
          );
          if (merchantKey.length >= 3) {
            memoryEntryToUpsert = {
              merchantKey,
              transactionType: nextType,
              sampleDescription: sanitizedPatch.description ?? existing.description,
              bucketId: mergedBucketId,
              tagIds: [...mergedTagIds],
              updatedAt: new Date().toISOString(),
            };

            const matchingSiblings = current.transactions.filter((tx) => {
              if (tx.id === id || tx.isInternalTransfer || tx.isHiddenFromReports) {
                return false;
              }
              if (tx.type !== nextType) return false;
              if (normalizeMerchantKey(tx.description) !== merchantKey) return false;
              const bucketDiffers =
                tx.type !== 'INCOME' &&
                mergedBucketId !== null &&
                tx.bucketId !== mergedBucketId;
              const tagsDiffer =
                mergedTagIds.length > 0 &&
                (tx.tagIds.length !== mergedTagIds.length ||
                  mergedTagIds.some((t, i) => tx.tagIds[i] !== t));
              return bucketDiffers || tagsDiffer;
            });

            if (matchingSiblings.length > 0) {
              const months = Array.from(
                new Set(
                  matchingSiblings
                    .map((tx) => tx.date.slice(0, 7))
                    .filter((m) => /^\d{4}-\d{2}$/.test(m))
                )
              ).sort();

              suggestionCandidate = {
                merchantKey,
                label: (sanitizedPatch.description ?? existing.description).slice(0, 40),
                bucketId: mergedBucketId,
                tagIds: [...mergedTagIds],
                siblingCount: matchingSiblings.length,
                siblingIds: matchingSiblings.map((tx) => tx.id),
                months,
                sourceType: nextType ?? existing.type,
              };
            }
          }
        }
      }

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.patchTransaction);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => {
        const bucketMap = new Map(prev.buckets.map((b) => [b.id, b]));
        const nextTransactions = prev.transactions.map((tx) => {
          return tx.id === id ? applyUserPatch(tx, sanitizedPatch, bucketMap) : tx;
        });

        let nextMemory = prev.merchantMemory;
        if (memoryEntryToUpsert) {
          const list = Array.isArray(prev.merchantMemory) ? [...prev.merchantMemory] : [];
          const existingIdx = list.findIndex(
            (m) =>
              m.merchantKey === memoryEntryToUpsert!.merchantKey &&
              (m.transactionType === memoryEntryToUpsert!.transactionType ||
                (!m.transactionType && !memoryEntryToUpsert!.transactionType))
          );
          if (existingIdx >= 0) {
            list[existingIdx] = memoryEntryToUpsert;
          } else {
            list.unshift(memoryEntryToUpsert);
          }
          nextMemory = list;
        }

        return {
          ...prev,
          transactions: followCofrinhoPair(nextTransactions, new Set([id])).sort(
            (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
          ),
          ...(nextMemory !== undefined ? { merchantMemory: nextMemory } : {}),
        };
      });

      if (useGranularApi && provider.patchTransaction) {
        void provider.patchTransaction(id, sanitizedPatch).catch(recoverWrite);
      }

      if (suggestionCandidate) {
        setPendingMemorySuggestion(suggestionCandidate);
      }
    },
    [provider, pushToast]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      setState((prev) => {
        const target = prev.transactions.find((t) => t.id === id);
        const nextAccounts = target && !target.cofrinhoPairId
          ? prev.accounts.map((acc) => {
              // The bank's own balance does not change because a row was deleted here
              if (acc.id !== target.accountId || acc.type === 'CREDIT_CARD' || target.pluggyTransactionId) {
                return acc;
              }
              const reverseDelta =
                target.type === 'INCOME' ? -target.amount : target.amount;
              return {
                ...acc,
                availableBalance: round2(acc.availableBalance + reverseDelta),
              };
            })
          : prev.accounts;

        return {
          ...prev,
          accounts: nextAccounts,
          ...withoutTransactions(prev, withCofrinhoPairs(prev.transactions, new Set([id]))),
        };
      });

      pushToast({
        title: 'Transação excluída',
        variant: 'info',
      });
    },
    [pushToast]
  );

  const splitTransaction = useCallback(
    (id: string, parts: SplitPartInput[]) => {
      if (parts.length < 2) return;

      setState((prev) => {
        const original = prev.transactions.find((t) => t.id === id);
        if (!original) return prev;
        const bucketMap = new Map(prev.buckets.map((b) => [b.id, b]));

        const splitRows: Transaction[] = parts.map((part, idx) => {
          const bucket = part.bucketId ? bucketMap.get(part.bucketId) : undefined;
          const cashFlowCategory =
            original.isInternalTransfer
              ? 'INTERNAL'
              : original.type === 'EXPENSE' && bucket?.kind === 'INVESTMENT'
                ? 'APORTE'
                : original.type === 'EXPENSE'
                  ? 'CONSUMPTION'
                  : original.cashFlowCategory;

          const row: Transaction = {
            ...original,
            code: undefined,
            cofrinhoPairId: undefined,
            id: `${id}-split-${idx + 1}-${Date.now().toString(36)}`,
            description: part.description.trim() || `${original.description} (${idx + 1}/${parts.length})`,
            amount: round2(Math.abs(part.amount)),
            bucketId: part.bucketId,
            tagIds: part.tagIds ?? [...original.tagIds],
            cashFlowCategory,
            splitParentId: original.id,
          };
          if (!part.reserveUse) return row;
          // A renamed part must still be known as a movement of that cofrinho
          const { description, amount, type, date } = original;
          return applyUserPatch(
            { ...row, pluggyOriginal: original.pluggyOriginal ?? { description, amount, type, date } },
            getReserveUsePatch(part.reserveUse),
            bucketMap
          );
        });

        const remaining = prev.transactions.filter((t) => t.id !== id);
        return {
          ...prev,
          transactions: [...splitRows, ...remaining].sort(
            (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
          ),
        };
      });

      pushToast({
        title: `Transação dividida em ${parts.length} partes`,
        variant: 'success',
      });
    },
    [pushToast]
  );

  const bulkUpdateTransactions = useCallback(
    (ids: string[], patch: TransactionPatch) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.bulkUpdateTransactionsApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => {
        const bucketMap = new Map(prev.buckets.map((b) => [b.id, b]));
        return {
          ...prev,
          transactions: prev.transactions.map((tx) => {
            return idSet.has(tx.id) ? applyUserPatch(tx, patch, bucketMap) : tx;
          }),
        };
      });

      if (useGranularApi && provider.bulkUpdateTransactionsApi) {
        void provider.bulkUpdateTransactionsApi(ids, patch).catch(recoverWrite);
      }

      pushToast({
        title: `${ids.length} transações atualizadas`,
        variant: 'success',
      });
    },
    [provider, pushToast]
  );

  const setSetupStatus = useCallback((setup: NonNullable<FinanceState['setup']>) => {
    setState((prev) => ({ ...prev, setup }));
  }, []);

  const saveSetupDraft = useCallback((draft: SetupDraft | null, setup?: NonNullable<FinanceState['setup']>) => {
    setState((prev) => {
      const { setupDraft: _, ...rest } = prev;
      return { ...rest, ...(draft ? { setupDraft: draft } : {}), ...(setup ? { setup } : {}) };
    });
  }, []);

  const confirmSetup = useCallback(
    async (choices: SetupChoices): Promise<boolean> => {
      try {
        if (backendOnlineRef.current && provider.applySetupApi) {
          showServerState((await provider.applySetupApi(choices)).state);
        } else {
          setState(applySetup(stateRef.current, choices, makeId));
        }
        pushToast({ title: 'Escolhas gravadas', variant: 'success' });
        return true;
      } catch (err) {
        pushToast({
          title: 'Nada foi gravado',
          description: err instanceof Error ? err.message : 'Tente de novo.',
          variant: 'error',
        });
        return false;
      }
    },
    [provider, pushToast, showServerState]
  );

  const applyTagSuggestions = useCallback(
    (groups: TagSuggestion[]) => {
      const known = new Map(stateRef.current.transactions.map((tx) => [tx.id, tx]));
      // A bucket already chosen stays
      const changes = groups.flatMap(({ tagId, bucketId, transactionIds }) => {
        const ids = transactionIds.filter((id) => known.has(id));
        const free = ids.filter((id) => bucketId && !known.get(id)!.bucketId);
        const kept = ids.filter((id) => !free.includes(id));
        return [
          { ids: free, patch: { tagIds: [tagId], bucketId } as TransactionPatch },
          { ids: kept, patch: { tagIds: [tagId] } as TransactionPatch },
        ].filter((change) => change.ids.length > 0);
      });
      const patches = new Map(changes.flatMap(({ ids, patch }) => ids.map((id) => [id, patch] as const)));
      if (patches.size === 0) return;

      const save = backendOnlineRef.current ? provider.bulkUpdateTransactionsApi?.bind(provider) : undefined;
      (save ? setSavedState : setState)((prev) => {
        const bucketMap = new Map(prev.buckets.map((b) => [b.id, b]));
        return {
          ...prev,
          transactions: prev.transactions.map((tx) => {
            const patch = patches.get(tx.id);
            return patch ? applyUserPatch(tx, patch, bucketMap) : tx;
          }),
        };
      });
      const done = () =>
        pushToast({
          title: patches.size === 1 ? '1 gasto classificado' : `${patches.size} gastos classificados`,
          variant: 'success',
        });
      if (!save) return done();
      void Promise.all(changes.map(({ ids, patch }) => save(ids, patch))).then(done, recoverWrite);
    },
    [provider, pushToast]
  );

  const bulkDeleteTransactions = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);

      setState((prev) => ({ ...prev, ...withoutTransactions(prev, withCofrinhoPairs(prev.transactions, idSet)) }));

      pushToast({
        title: `${ids.length} transações excluídas`,
        variant: 'info',
      });
    },
    [pushToast]
  );

  const restoreDeletedTransactions = useCallback(() => {
    setState((prev) => ({ ...prev, deletedPluggyTransactionIds: [] }));
    pushToast({
      title: 'Lançamentos liberados',
      description: 'Os dos últimos 90 dias voltam na próxima sincronização.',
      variant: 'success',
    });
  }, [pushToast]);

  const toggleInternalTransfer = useCallback(
    (id: string) => {
      const existing = stateRef.current.transactions.find((t) => t.id === id);
      if (!existing) return;
      const becameInternal = !existing.isInternalTransfer;
      updateTransaction(id, {
        isInternalTransfer: becameInternal,
        // The choice also answers "is this Pix mine?"
        ...(existing.review === 'OWNER_TRANSFER_UNPAIRED' ? { review: null } : {}),
      });

      pushToast({
        title: becameInternal
          ? 'Marcada como transferência interna'
          : 'Transferência interna removida',
        description: becameInternal
          ? 'Excluída dos totais de receitas e despesas.'
          : 'Voltou a compor o fluxo de caixa do período.',
        variant: 'info',
      });
    },
    [pushToast, updateTransaction]
  );

  const toggleHiddenFromReports = useCallback(
    (id: string) => {
      const existing = stateRef.current.transactions.find((t) => t.id === id);
      if (!existing) return;
      const becameHidden = !existing.isHiddenFromReports;
      updateTransaction(id, { isHiddenFromReports: becameHidden });

      pushToast({
        title: becameHidden ? 'Ocultada dos relatórios' : 'Visível nos relatórios',
        variant: 'info',
      });
    },
    [pushToast, updateTransaction]
  );

  // -------------------------------------------------------------------------
  // Recurrences
  // -------------------------------------------------------------------------

  const addRecurrence = useCallback(
    (input: Omit<RecurringTemplate, 'id'>): RecurringTemplate => {
      const created: RecurringTemplate = {
        ...input,
        id: makeId('rec'),
        amount: round2(Math.abs(input.amount)),
      };

      setState((prev) => ({
        ...prev,
        recurrences: [created, ...prev.recurrences],
      }));

      pushToast({
        title: 'Recorrência criada',
        description: created.description,
        variant: 'success',
      });

      return created;
    },
    [pushToast]
  );

  const updateRecurrence = useCallback(
    (id: string, patch: Partial<Omit<RecurringTemplate, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        recurrences: prev.recurrences.map((r) =>
          r.id === id ? { ...r, ...patch } : r
        ),
      }));
    },
    []
  );

  const toggleRecurrence = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      recurrences: prev.recurrences.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  }, []);

  const dismissRecurrence = useCallback((key: string) => {
    setState((prev) => ({
      ...prev,
      dismissedRecurrences: [...new Set([...(prev.dismissedRecurrences ?? []), key])],
    }));
  }, []);

  const restoreRecurrenceSuggestions = useCallback(() => {
    setState((prev) => ({ ...prev, dismissedRecurrences: [] }));
  }, []);

  const deleteRecurrence = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        recurrences: prev.recurrences.filter((r) => r.id !== id),
      }));
      pushToast({ title: 'Recorrência removida', variant: 'info' });
    },
    [pushToast]
  );

  const generateRecurrenceInMonth = useCallback(
    (id: string, monthOverride?: string): Transaction | null => {
      const targetMonth = monthOverride ?? selectedMonth;
      const current = stateRef.current;
      const rec = current.recurrences.find((r) => r.id === id);
      if (!rec) return null;

      const date = getLaunchDate(targetMonth);
      const account = current.accounts.find((a) => a.id === rec.accountId);
      const isCard = account?.type === 'CREDIT_CARD';

      const created: Transaction = {
        id: makeId('tx'),
        accountId: rec.accountId,
        description: rec.description,
        amount: getOwnAmount(rec),
        type: rec.type,
        date,
        invoiceMonth: isCard ? getInvoiceMonthForDate(date, account) : undefined,
        bucketId: rec.bucketId,
        tagIds: [...rec.tagIds],
        isInternalTransfer: false,
        isHiddenFromReports: false,
        cashFlowCategory:
          rec.cashFlowCategory ??
          (rec.type === 'EXPENSE' ? 'CONSUMPTION' : undefined),
        recurrenceId: rec.id,
      };

      setState((prev) => ({
        ...prev,
        transactions: [created, ...prev.transactions].sort(
          (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
        ),
        recurrences: prev.recurrences.map((r) =>
          r.id === id ? { ...r, lastGeneratedMonth: targetMonth } : r
        ),
      }));

      pushToast({
        title: 'Recorrência lançada no mês',
        description: rec.description,
        variant: 'success',
      });

      return created;
    },
    [selectedMonth, pushToast]
  );

  const generateAllDueRecurrences = useCallback(
    (monthOverride?: string, ids?: readonly string[]): number => {
      const targetMonth = monthOverride ?? selectedMonth;
      const current = stateRef.current;

      const due = current.recurrences.filter(
        (rec) => rec.enabled && rec.lastGeneratedMonth !== targetMonth && (!ids || ids.includes(rec.id))
      );

      if (due.length === 0) {
        pushToast({
          title: 'Todas as recorrências ativas já foram lançadas neste mês',
          variant: 'info',
        });
        return 0;
      }

      const date = getLaunchDate(targetMonth);
      const createdTxs: Transaction[] = due.map((rec) => {
        const account = current.accounts.find((a) => a.id === rec.accountId);
        const isCard = account?.type === 'CREDIT_CARD';

        return {
          id: makeId('tx'),
          accountId: rec.accountId,
          description: rec.description,
          amount: getOwnAmount(rec),
          type: rec.type,
          date,
          invoiceMonth: isCard ? getInvoiceMonthForDate(date, account) : undefined,
          bucketId: rec.bucketId,
          tagIds: [...rec.tagIds],
          isInternalTransfer: false,
          isHiddenFromReports: false,
          cashFlowCategory:
            rec.cashFlowCategory ??
            (rec.type === 'EXPENSE' ? 'CONSUMPTION' : undefined),
          recurrenceId: rec.id,
        };
      });

      const dueIds = new Set(due.map((r) => r.id));

      setState((prev) => ({
        ...prev,
        transactions: [...createdTxs, ...prev.transactions].sort(
          (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
        ),
        recurrences: prev.recurrences.map((r) =>
          dueIds.has(r.id) ? { ...r, lastGeneratedMonth: targetMonth } : r
        ),
      }));

      pushToast({
        title: `${createdTxs.length} recorrências lançadas`,
        variant: 'success',
      });

      return createdTxs.length;
    },
    [selectedMonth, pushToast]
  );

  // -------------------------------------------------------------------------
  // Accounts & Connections
  // -------------------------------------------------------------------------

  const addAccount = useCallback(
    (
      input: Omit<FinancialAccount, 'id' | 'lastSyncedAt'> & {
        createConnection?: boolean;
      }
    ): FinancialAccount => {
      const { createConnection, ...accountFields } = input;
      const now = new Date().toISOString();
      const connectionId = createConnection ? makeId('conn') : accountFields.itemId;

      const created: FinancialAccount = {
        ...accountFields,
        id: makeId('acc'),
        itemId: connectionId,
        lastSyncedAt: now,
      };

      setState((prev) => {
        const nextConnections = createConnection
          ? [
              ...prev.connections,
              {
                id: connectionId,
                connectorId: 250 + prev.connections.length,
                institutionName: created.institutionName,
                category: 'BANK' as const,
                status: 'UPDATED' as const,
                lastSyncedAt: now,
                brandColor: created.accentColor ?? '#8B8B86',
              },
            ]
          : prev.connections;

        return {
          ...prev,
          connections: nextConnections,
          accounts: [...prev.accounts, created],
        };
      });

      pushToast({
        title: 'Conta adicionada',
        description: `${created.institutionName} — ${created.name}`,
        variant: 'success',
      });

      return created;
    },
    [pushToast]
  );

  const updateAccount = useCallback(
    (id: string, patch: Partial<Omit<FinancialAccount, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        accounts: prev.accounts.map((acc) =>
          acc.id === id ? { ...acc, ...patch } : acc
        ),
      }));
    },
    []
  );

  const updateCardClosingDay = useCallback(
    (accountId: string, closingDay: number, dueDay?: number) => {
      const clampedClosing = Math.max(1, Math.min(28, Math.round(closingDay)));
      const clampedDue =
        typeof dueDay === 'number'
          ? Math.max(1, Math.min(28, Math.round(dueDay)))
          : undefined;

      setState((prev) => ({
        ...prev,
        accounts: prev.accounts.map((acc) =>
          acc.id === accountId
            ? {
                ...acc,
                closingDay: clampedClosing,
                cardDaysSource: 'USER',
                ...(clampedDue !== undefined ? { dueDay: clampedDue } : {}),
              }
            : acc
        ),
      }));

      pushToast({
        title: 'Fechamento do cartão atualizado',
        description: `Novo dia de fechamento: dia ${clampedClosing}.`,
        variant: 'success',
      });
    },
    [pushToast]
  );

  const deleteAccount = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        accounts: prev.accounts.filter((a) => a.id !== id),
      }));
      pushToast({ title: 'Conta removida', variant: 'info' });
    },
    [pushToast]
  );

  const connectMockPluggyInstitution = useCallback(
    (
      institutionName: string,
      category: PluggyItemConnection['category'] = 'BANK'
    ) => {
      const now = new Date().toISOString();
      const connId = makeId('conn');
      const digits = String(Math.floor(1000 + Math.random() * 8999));

      const newConn: PluggyItemConnection = {
        id: connId,
        connectorId: 230 + Math.floor(Math.random() * 50),
        institutionName,
        category,
        status: 'UPDATED',
        lastSyncedAt: now,
        brandColor: '#8B8B86',
      };

      const newAccount: FinancialAccount = {
        id: makeId('acc'),
        itemId: connId,
        pluggyAccountId: `plg-acc-${digits}`,
        institutionName,
        name: category === 'BROKERAGE' ? `Conta Corretora ${institutionName}` : `Conta ${institutionName}`,
        type: 'CHECKING',
        maskedNumber: `•••• ${digits}`,
        availableBalance: 2350.0,
        reservesBalance: 0,
        reservesCount: 0,
        accentColor: '#8B8B86',
        lastSyncedAt: now,
      };

      setState((prev) => ({
        ...prev,
        connections: [...prev.connections, newConn],
        accounts: [...prev.accounts, newAccount],
      }));

      pushToast({
        title: `${institutionName} conectado via Open Finance`,
        description: 'Conta sincronizada em modo simulação Pluggy.',
        variant: 'success',
      });
    },
    [pushToast]
  );

  // -------------------------------------------------------------------------
  // Tags CRUD
  // -------------------------------------------------------------------------

  const addTag = useCallback(
    (input: Omit<Tag, 'id'>): Tag => {
      const created: Tag = {
        id: makeId('tag'),
        name: input.name.trim(),
        color: input.color,
        ...(input.scope ? { scope: input.scope } : {}),
        ...(input.note ? { note: input.note } : {}),
      };

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.createTagApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => ({
        ...prev,
        tags: [...prev.tags, created],
      }));

      if (useGranularApi && provider.createTagApi) {
        void provider.createTagApi(created).catch(recoverWrite);
      }

      pushToast({
        title: `Tag "${created.name}" criada`,
        variant: 'success',
      });

      return created;
    },
    [provider, pushToast]
  );

  const updateTag = useCallback(
    (id: string, patch: Partial<Omit<Tag, 'id'>>) => {
      const normalizedPatch: Partial<Omit<Tag, 'id'>> = {
        ...patch,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      };

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.updateTagApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => ({
        ...prev,
        tags: prev.tags.map((t) =>
          t.id === id
            ? {
                ...t,
                ...normalizedPatch,
              }
            : t
        ),
      }));

      if (useGranularApi && provider.updateTagApi) {
        void provider.updateTagApi(id, normalizedPatch).catch(recoverWrite);
      }

      pushToast({ title: 'Tag atualizada', variant: 'success' });
    },
    [provider, pushToast]
  );

  const deleteTag = useCallback(
    (id: string) => {
      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.deleteTagApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => ({
        ...prev,
        tags: prev.tags.filter((t) => t.id !== id),
        transactions: prev.transactions.map((tx) =>
          tx.tagIds.includes(id)
            ? { ...tx, tagIds: tx.tagIds.filter((tid) => tid !== id) }
            : tx
        ),
        recurrences: prev.recurrences.map((rec) =>
          rec.tagIds.includes(id)
            ? { ...rec, tagIds: rec.tagIds.filter((tid) => tid !== id) }
            : rec
        ),
        rules: prev.rules.map((rule) =>
          rule.action.addTagId === id
            ? { ...rule, action: { ...rule.action, addTagId: undefined } }
            : rule
        ),
      }));

      if (useGranularApi && provider.deleteTagApi) {
        void provider.deleteTagApi(id).catch(recoverWrite);
      }

      pushToast({ title: 'Tag excluída', variant: 'info' });
    },
    [provider, pushToast]
  );

  // -------------------------------------------------------------------------
  // Buckets & Preferences
  // -------------------------------------------------------------------------

  const updateBuckets = useCallback((buckets: BudgetBucket[]) => {
    setState((prev) => ({
      ...prev,
      buckets,
    }));
  }, []);

  const addBucket = useCallback(
    (input: Omit<BudgetBucket, 'id'>): BudgetBucket => {
      const refIncome = stateRef.current.preferences.referenceMonthlyIncome || 0;
      const targetPercent = Math.max(0, Math.min(100, round2(input.targetPercent)));
      const targetAmount =
        input.targetAmount !== undefined
          ? Math.max(0, round2(input.targetAmount))
          : refIncome > 0
            ? round2((refIncome * targetPercent) / 100)
            : undefined;

      const created: BudgetBucket = {
        id: makeId('bucket'),
        name: input.name.trim(),
        kind: input.kind,
        color: input.color,
        targetPercent,
        ...(targetAmount !== undefined ? { targetAmount } : {}),
      };

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.createBucketApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => ({
        ...prev,
        buckets: [...prev.buckets, created],
      }));

      if (useGranularApi && provider.createBucketApi) {
        void provider.createBucketApi(created).catch(recoverWrite);
      }

      pushToast({
        title: `Balde "${created.name}" criado`,
        description:
          created.kind === 'INVESTMENT'
            ? `Meta de investimento · ${created.targetPercent}% da renda`
            : `Meta de consumo · ${created.targetPercent}% da renda`,
        variant: 'success',
      });

      return created;
    },
    [provider, pushToast]
  );

  const updateBucket = useCallback(
    (id: string, patch: Partial<Omit<BudgetBucket, 'id'>>) => {
      const normalizedPatch: Partial<Omit<BudgetBucket, 'id'>> = {
        ...patch,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.targetPercent !== undefined
          ? { targetPercent: Math.max(0, Math.min(100, round2(patch.targetPercent))) }
          : {}),
        ...(patch.targetAmount !== undefined
          ? { targetAmount: Math.max(0, round2(patch.targetAmount)) }
          : {}),
      };

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.updateBucketApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => {
        const prevBucket = prev.buckets.find((b) => b.id === id);
        const nextBuckets = prev.buckets.map((b) => {
          if (b.id !== id) return b;
          const nextPercent = normalizedPatch.targetPercent ?? b.targetPercent;
          const computedAmount =
            normalizedPatch.targetAmount !== undefined
              ? normalizedPatch.targetAmount
              : normalizedPatch.targetPercent !== undefined &&
                  prev.preferences.referenceMonthlyIncome > 0
                ? round2((prev.preferences.referenceMonthlyIncome * nextPercent) / 100)
                : b.targetAmount;
          return {
            ...b,
            ...normalizedPatch,
            ...(computedAmount !== undefined ? { targetAmount: computedAmount } : {}),
          };
        });

        const nextKind = normalizedPatch.kind ?? prevBucket?.kind;
        const kindChanged = prevBucket && nextKind && nextKind !== prevBucket.kind;
        const nextTransactions = kindChanged
          ? prev.transactions.map((tx) => {
              if (tx.bucketId !== id || tx.type !== 'EXPENSE' || tx.isInternalTransfer) {
                return tx;
              }
              if (nextKind === 'INVESTMENT') {
                return { ...tx, cashFlowCategory: 'APORTE' as const };
              }
              if (tx.cashFlowCategory === 'APORTE') {
                return { ...tx, cashFlowCategory: 'CONSUMPTION' as const };
              }
              return tx;
            })
          : prev.transactions;

        return {
          ...prev,
          buckets: nextBuckets,
          transactions: nextTransactions,
        };
      });

      if (useGranularApi && provider.updateBucketApi) {
        void provider.updateBucketApi(id, normalizedPatch).catch(recoverWrite);
      }

      pushToast({ title: 'Balde atualizado', variant: 'success' });
    },
    [provider, pushToast]
  );

  const deleteBucket = useCallback(
    (id: string) => {
      if (stateRef.current.buckets.length <= 1) {
        pushToast({
          title: 'Ação bloqueada',
          description: 'O orçamento precisa manter pelo menos um balde.',
          variant: 'warning',
        });
        return;
      }

      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.deleteBucketApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => {
        if (prev.buckets.length <= 1) return prev;
        return {
          ...prev,
          buckets: prev.buckets.filter((b) => b.id !== id),
          transactions: prev.transactions.map((tx) => {
            if (tx.bucketId !== id) return tx;
            const nextCashFlow =
              tx.type === 'EXPENSE' &&
              tx.cashFlowCategory === 'APORTE' &&
              !tx.isInternalTransfer
                ? ('CONSUMPTION' as const)
                : tx.cashFlowCategory;
            return { ...tx, bucketId: null, cashFlowCategory: nextCashFlow };
          }),
          recurrences: prev.recurrences.map((rec) =>
            rec.bucketId === id ? { ...rec, bucketId: null } : rec
          ),
          rules: prev.rules.map((rule) =>
            rule.action.setBucketId === id
              ? { ...rule, action: { ...rule.action, setBucketId: undefined } }
              : rule
          ),
          merchantMemory: (prev.merchantMemory ?? []).map((m) =>
            m.bucketId === id ? { ...m, bucketId: null } : m
          ),
        };
      });

      if (useGranularApi && provider.deleteBucketApi) {
        void provider.deleteBucketApi(id).catch(recoverWrite);
      }

      pushToast({ title: 'Balde removido', variant: 'info' });
    },
    [provider, pushToast]
  );

  /** Only what a change to a cofrinho touches, so that other edits still being saved are kept. */
  const showCofrinhos = useCallback(
    ({ state: next }: { state: FinanceState }) =>
      setSavedState((prev) => ({ ...prev, cofrinhos: next.cofrinhos, accounts: next.accounts })),
    [setSavedState]
  );

  const updateCofrinho = useCallback(
    (id: string, patch: Partial<Omit<CofrinhoSnapshot, 'id'>>) => {
      const useGranularApi =
        backendOnlineRef.current && Boolean(provider.updateCofrinhoApi);
      const applyChange = useGranularApi ? setSavedState : setState;
      applyChange((prev) => {
        const list = Array.isArray(prev.cofrinhos) ? [...prev.cofrinhos] : [];
        const idx = list.findIndex((c) => c.id === id);
        if (idx < 0) return prev;
        const prevItem = list[idx];
        const nextBalance =
          patch.currentBalance !== undefined
            ? Math.max(0, round2(patch.currentBalance))
            : prevItem.currentBalance;
        const nextCdi =
          patch.cdiPercent !== undefined
            ? Math.max(0, round2(patch.cdiPercent))
            : prevItem.cdiPercent;
        list[idx] = {
          ...prevItem,
          ...patch,
          currentBalance: nextBalance,
          ...(nextCdi !== undefined ? { cdiPercent: nextCdi } : {}),
          lastUpdatedDate:
            patch.lastUpdatedDate ??
            (patch.currentBalance !== undefined ? todayIso() : prevItem.lastUpdatedDate),
        };
        const ownList = list.filter((c) => !c.excludeFromTotals && !c.closed);
        const ownTotal = round2(
          ownList.reduce((sum, c) => sum + c.currentBalance, 0)
        );
        const nextAccounts = prev.accounts.map((acc) =>
          acc.type === 'CHECKING' && acc.institutionName === 'Mercado Pago'
            ? { ...acc, reservesBalance: ownTotal, reservesCount: ownList.length }
            : acc
        );
        return {
          ...prev,
          accounts: nextAccounts,
          cofrinhos: list,
        };
      });

      if (useGranularApi && provider.updateCofrinhoApi) {
        void provider.updateCofrinhoApi(id, patch).then(showCofrinhos).catch(recoverWrite);
      }

      pushToast({ title: 'Cofrinho atualizado', variant: 'success' });
    },
    [provider, pushToast, showCofrinhos]
  );

  const savePath = useCallback(
    async (path: PathPlan, done = 'Destinos gravados'): Promise<boolean> => {
      try {
        if (backendOnlineRef.current && provider.savePathApi) showServerState((await provider.savePathApi(path)).state);
        else setState((prev) => ({ ...prev, path }));
        pushToast({ title: done, variant: 'success' });
        return true;
      } catch (err) {
        pushToast({
          title: 'Nada foi gravado',
          description: err instanceof Error ? err.message : 'Tente de novo.',
          variant: 'error',
        });
        return false;
      }
    },
    [provider, pushToast, showServerState]
  );

  const changeCofrinhos = useCallback(
    async (send: (() => Promise<{ state: FinanceState }>) | undefined, done: string): Promise<boolean> => {
      try {
        if (!send || !backendOnlineRef.current) throw new Error('O servidor do app está desligado.');
        showCofrinhos(await send());
        pushToast({ title: done, variant: 'success' });
        return true;
      } catch (err) {
        pushToast({
          title: 'Nada foi mudado',
          description: err instanceof Error ? err.message : 'Erro ao salvar o cofrinho.',
          variant: 'error',
        });
        return false;
      }
    },
    [pushToast, showCofrinhos]
  );
  const joinCofrinho = useCallback(
    (id: string, into: string) =>
      changeCofrinhos(provider.joinCofrinhoApi && (() => provider.joinCofrinhoApi!(id, into)), 'Cofrinhos juntados'),
    [provider, changeCofrinhos]
  );
  const separateCofrinho = useCallback(
    (id: string) =>
      changeCofrinhos(provider.separateCofrinhoApi && (() => provider.separateCofrinhoApi!(id)), 'Cofrinhos separados'),
    [provider, changeCofrinhos]
  );

  const resetBucketsToDefault = useCallback(() => {
    setState((prev) => {
      const income = prev.preferences.referenceMonthlyIncome;
      const keptIds = new Set(DEFAULT_BUDGET_BUCKETS.map((b) => b.id));
      const isGone = (bucketId: string | null | undefined) =>
        Boolean(bucketId) && !keptIds.has(bucketId as string);

      return {
        ...prev,
        buckets: DEFAULT_BUDGET_BUCKETS.map((b) => ({
          ...b,
          targetAmount: income > 0 ? round2((income * b.targetPercent) / 100) : undefined,
        })),
        transactions: prev.transactions.map((tx) => {
          if (!isGone(tx.bucketId)) return tx;
          const wasAporte =
            tx.type === 'EXPENSE' &&
            tx.cashFlowCategory === 'APORTE' &&
            !tx.isInternalTransfer;
          return {
            ...tx,
            bucketId: null,
            cashFlowCategory: wasAporte ? ('CONSUMPTION' as const) : tx.cashFlowCategory,
          };
        }),
        recurrences: prev.recurrences.map((rec) =>
          isGone(rec.bucketId) ? { ...rec, bucketId: null } : rec
        ),
        rules: prev.rules.map((rule) =>
          isGone(rule.action.setBucketId)
            ? { ...rule, action: { ...rule.action, setBucketId: undefined } }
            : rule
        ),
        merchantMemory: (prev.merchantMemory ?? []).map((m) =>
          isGone(m.bucketId) ? { ...m, bucketId: null } : m
        ),
      };
    });

    pushToast({
      title: 'Metas restauradas para o padrão',
      description: '30% Fixos · 15% Conforto · 15% Metas · 10% Prazeres · 5% Conhecimento · 25% Liberdade',
      variant: 'info',
    });
  }, [pushToast]);

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setState((prev) => {
      const nextPrefs = { ...prev.preferences, ...patch };
      // Keep targetAmount synced with referenceMonthlyIncome when in PERCENT mode
      const nextBuckets =
        patch.referenceMonthlyIncome !== undefined &&
        nextPrefs.budgetMode === 'PERCENT'
          ? prev.buckets.map((b) => ({
              ...b,
              targetAmount: round2(
                (nextPrefs.referenceMonthlyIncome * b.targetPercent) / 100
              ),
            }))
          : prev.buckets;

      return {
        ...prev,
        preferences: nextPrefs,
        buckets: nextBuckets,
      };
    });
  }, []);

  // -------------------------------------------------------------------------
  // Auto-Classification Rules
  // -------------------------------------------------------------------------

  const addRule = useCallback(
    (input: Omit<ClassificationRule, 'id'>): ClassificationRule => {
      const created: ClassificationRule = {
        ...input,
        id: makeId('rule'),
      };

      setState((prev) => ({
        ...prev,
        rules: [...prev.rules, created].sort((a, b) => a.priority - b.priority),
      }));

      pushToast({
        title: 'Regra criada',
        description: created.name,
        variant: 'success',
      });

      return created;
    },
    [pushToast]
  );

  const updateRule = useCallback(
    (id: string, patch: Partial<Omit<ClassificationRule, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        rules: prev.rules
          .map((r) => (r.id === id ? { ...r, ...patch } : r))
          .sort((a, b) => a.priority - b.priority),
      }));
    },
    []
  );

  const toggleRule = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  }, []);

  const deleteRule = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        rules: prev.rules.filter((r) => r.id !== id),
      }));
      pushToast({ title: 'Regra removida', variant: 'info' });
    },
    [pushToast]
  );

  const previewRulesBatch = useCallback(() => {
    const current = stateRef.current;
    const result = applyRulesToTransactions(
      current.transactions,
      current.rules,
      current.buckets
    );
    return {
      updatedCount: result.updatedCount,
      matchedCount: result.matches.length,
    };
  }, []);

  const runRulesBatch = useCallback(() => {
    const current = stateRef.current;
    const result = applyRulesToTransactions(
      current.transactions,
      current.rules,
      current.buckets
    );

    if (result.updatedCount > 0) {
      setState((prev) => ({
        ...prev,
        transactions: result.transactions,
      }));
    }

    pushToast({
      title:
        result.updatedCount > 0
          ? `${result.updatedCount} transações classificadas`
          : 'Nenhuma transação pendente para estas regras',
      description:
        result.updatedCount > 0
          ? `${result.matches.length} correspondências avaliadas pelas regras ativas.`
          : 'Todas as transações compatíveis já estavam classificadas.',
      variant: result.updatedCount > 0 ? 'success' : 'info',
    });

    return {
      updatedCount: result.updatedCount,
      matchedCount: result.matches.length,
    };
  }, [pushToast]);

  // -------------------------------------------------------------------------
  // Debts CRUD
  // -------------------------------------------------------------------------

  const addDebt = useCallback(
    (input: Omit<DebtContract, 'id'>): DebtContract => {
      const created: DebtContract = {
        ...input,
        id: makeId('debt'),
        originalAmount: round2(Math.abs(input.originalAmount)),
        remainingBalance: round2(Math.abs(input.remainingBalance)),
        monthlyInstallment: round2(Math.abs(input.monthlyInstallment)),
      };

      setState((prev) => ({
        ...prev,
        debts: [created, ...prev.debts],
      }));

      pushToast({
        title: 'Contrato de dívida adicionado',
        description: created.name,
        variant: 'success',
      });

      return created;
    },
    [pushToast]
  );

  const updateDebt = useCallback(
    (id: string, patch: Partial<Omit<DebtContract, 'id'>>) => {
      setState((prev) => ({
        ...prev,
        debts: prev.debts.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      }));
    },
    []
  );

  const payDebtInstallment = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        debts: prev.debts.map((d) => {
          if (d.id !== id || d.status === 'PAID_OFF') return d;
          const nextPaid = Math.min(d.totalInstallments, d.paidInstallments + 1);
          const remainingInstallments = Math.max(0, d.totalInstallments - nextPaid);
          const nextBalance =
            remainingInstallments === 0
              ? 0
              : round2(Math.max(0, d.remainingBalance - d.monthlyInstallment));
          const nextStatus =
            nextBalance <= 0 || nextPaid >= d.totalInstallments
              ? ('PAID_OFF' as const)
              : ('ACTIVE' as const);
          const nextDueMonth = shiftMonth(d.nextDueDate.slice(0, 7), 1);
          const dueDay = d.nextDueDate.slice(8, 10) || '15';

          return {
            ...d,
            paidInstallments: nextPaid,
            remainingBalance: nextBalance,
            status: nextStatus,
            nextDueDate: `${nextDueMonth}-${dueDay}`,
          };
        }),
      }));

      pushToast({
        title: 'Parcela registrada como paga',
        variant: 'success',
      });
    },
    [pushToast]
  );

  const payOffDebt = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        debts: prev.debts.map((d) =>
          d.id === id
            ? {
                ...d,
                paidInstallments: d.totalInstallments,
                remainingBalance: 0,
                status: 'PAID_OFF',
              }
            : d
        ),
      }));

      pushToast({
        title: 'Dívida quitada!',
        description: 'Saldo devedor zerado no seu patrimônio líquido.',
        variant: 'success',
      });
    },
    [pushToast]
  );

  const deleteDebt = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        debts: prev.debts.filter((d) => d.id !== id),
      }));

      pushToast({ title: 'Contrato de dívida removido', variant: 'info' });
    },
    [pushToast]
  );

  // -------------------------------------------------------------------------
  // Pluggy / B3 Sync, Real Integrations & Demo Reset
  // -------------------------------------------------------------------------

  const refreshBackendStatus = useCallback(async () => {
    if (!backendOnlineRef.current && provider.hydrate) {
      await connect();
      return;
    }
    if (!provider.getBackendStatus) return;
    const status = await provider.getBackendStatus();
    // Reads the data again, or shows that the server is off
    if (!status.online && provider.hydrate && (await connect())) return;
    setBackendStatus(status);
  }, [connect, provider]);

  const createPluggyConnectToken = useCallback(
    async (itemId?: string): Promise<string> => {
      if (!provider.createPluggyConnectToken) {
        throw new Error('Provedor atual não suporta Pluggy Connect.');
      }
      return provider.createPluggyConnectToken(itemId);
    },
    [provider]
  );

  const connectPluggyItem = useCallback(
    async (itemId: string): Promise<void> => {
      if (!provider.registerPluggyItem) {
        throw new Error('Provedor atual não suporta conexão Pluggy.');
      }
      setIsSyncing(true);
      try {
        const result = await provider.registerPluggyItem(itemId);
        showServerState(result.state);
        setBackendStatus((prev) => ({
          ...prev,
          online: true,
          mode: result.mode,
        }));
        if (result.mode === 'REAL') {
          setSelectedMonth(currentMonth());
        }
        pushToast({
          title: 'Instituição conectada via Pluggy',
          description: `${result.addedTransactions.length} lançamentos sincronizados${
            result.classifiedCount > 0
              ? ` (${result.classifiedCount} classificados automaticamente)`
              : ''
          }.`,
          variant: 'success',
        });
        // A new database has no CDI, and savings cannot be estimated without it. If it fails, the
        // connection still stands and the button in Investimentos stays there.
        if (result.state.benchmarks.length === 0 && provider.syncBenchmarks) {
          await provider.syncBenchmarks().then((r) => showServerState(r.nextState), () => undefined);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao conectar instituição.';
        pushToast({
          title: 'Falha ao conectar Pluggy',
          description: msg,
          variant: 'error',
        });
        throw err;
      } finally {
        setIsSyncing(false);
      }
    },
    [provider, pushToast]
  );

  const disconnectPluggyItem = useCallback(
    async (itemId: string): Promise<void> => {
      if (!provider.deletePluggyItem) return;
      setIsSyncing(true);
      try {
        const result = await provider.deletePluggyItem(itemId);
        showServerState(result.state);
        pushToast({
          title: 'Conexão desconectada',
          description: 'A instituição e seus dados vinculados foram removidos.',
          variant: 'info',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao desconectar instituição.';
        pushToast({
          title: 'Falha ao desconectar',
          description: msg,
          variant: 'error',
        });
      } finally {
        setIsSyncing(false);
      }
    },
    [provider, pushToast]
  );

  const importB3Xlsx = useCallback(
    async (file: File): Promise<B3ImportResult> => {
      if (!provider.importB3Xlsx) {
        throw new Error('Backend local necessário para importar planilhas B3 (.xlsx).');
      }
      setIsSyncing(true);
      try {
        const result = await provider.importB3Xlsx(file);
        showServerState(result.nextState);
        await refreshBackendStatus();
        pushToast({
          title: 'Planilha B3 importada',
          description: [
            `${result.positionsUpdated} posições, ${result.averagePricesUpdated} preços médios e ${result.dividendsAdded} proventos atualizados.`,
            ...(result.warnings ?? []),
          ].join(' '),
          variant: result.warnings?.length ? 'warning' : 'success',
        });
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao processar planilha B3.';
        pushToast({
          title: 'Falha na importação B3',
          description: msg,
          variant: 'error',
        });
        throw err;
      } finally {
        setIsSyncing(false);
      }
    },
    [provider, pushToast, refreshBackendStatus]
  );

  const syncBenchmarks = useCallback(async () => {
    if (!provider.syncBenchmarks) return;
    setIsSyncing(true);
    try {
      const result = await provider.syncBenchmarks();
      showServerState(result.nextState);
      pushToast({
        title: 'CDI e cotações atualizados',
        description: [`${result.benchmarks.length} meses de CDI do Banco Central.`, ...(result.warnings ?? [])].join(' '),
        variant: result.warnings?.length ? 'warning' : 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar CDI oficial.';
      pushToast({
        title: 'Falha ao buscar CDI oficial',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [provider, pushToast]);

  const reclassifyNoise = useCallback(async () => {
    if (!provider.reclassifyNoise) return;
    setIsSyncing(true);
    try {
      const result = await provider.reclassifyNoise();
      showServerState(result.nextState);
      pushToast({
        title: 'Reclassificação concluída',
        description: `${result.noiseFlaggedCount} ruídos filtrados · ${result.memoryClassifiedCount} via memória · ${result.rulesClassifiedCount} via regras.`,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao reclassificar transações.';
      pushToast({
        title: 'Falha na reclassificação',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [provider, pushToast]);

  const syncPluggy = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const result = await provider.syncPluggy(stateRef.current, selectedMonth);
      showServerState(result.nextState);
      if (result.warnings?.length) {
        pushToast({
          title: 'Sincronização parcial',
          description: result.warnings.join(' '),
          variant: 'warning',
        });
        return;
      }
      pushToast({
        title: 'Dados lidos da Pluggy',
        description: describeSync(result.addedTransactions.length, result.nextState.connections, formatSyncTimestampBR),
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar Pluggy.';
      pushToast({
        title: 'Erro na sincronização Pluggy',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, provider, selectedMonth, pushToast]);

  const syncB3 = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const result = await provider.syncB3(stateRef.current);
      showServerState(result.nextState);
      if (result.warnings?.length) {
        pushToast({
          title: 'Sincronização parcial',
          description: result.warnings.join(' '),
          variant: 'warning',
        });
        return;
      }
      pushToast({
        title: 'Cotações B3 atualizadas',
        description: `${result.updatedPositionsCount} ativos atualizados com sucesso.`,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar B3.';
      pushToast({
        title: 'Erro na sincronização B3',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, provider, pushToast]);

  const syncAll = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const updateId = crypto.randomUUID();
      const pluggyRes = await provider.syncPluggy(stateRef.current, selectedMonth, updateId);
      const b3Res = await provider.syncB3(pluggyRes.nextState, updateId);
      showServerState(b3Res.nextState);
      const warnings = [...new Set([...(pluggyRes.warnings ?? []), ...(b3Res.warnings ?? [])])];
      if (warnings.length > 0) {
        pushToast({
          title: 'Sincronização parcial',
          description: warnings.join(' '),
          variant: 'warning',
        });
        return;
      }
      pushToast({
        title: 'Dados lidos da Pluggy',
        description: describeSync(pluggyRes.addedTransactions.length, b3Res.nextState.connections, formatSyncTimestampBR),
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar conexões.';
      pushToast({
        title: 'Erro na sincronização',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, provider, selectedMonth, pushToast]);

  // Once per opening, unless the banks were read a moment ago
  const hasLooked = useRef(false);
  useEffect(() => {
    if (!isReady || !backendStatus.online || hasLooked.current) return;
    hasLooked.current = true;
    const { preferences, connections, setup } = stateRef.current;
    if (!preferences.syncOnOpen || connections.length === 0 || setup === 'PENDING' || backendStatus.mode !== 'REAL') return;
    const last = Math.max(0, ...connections.map((c) => Date.parse(c.lastSyncedAt) || 0));
    if (Date.now() - last > SYNC_REST) void syncAll();
  }, [isReady, backendStatus.online, backendStatus.mode, syncAll]);

  const resetDemoData = useCallback(() => {
    if (backendStatus.online && provider.resetToSeedAsync) {
      void provider
        .resetToSeedAsync()
        .then((res) => {
          showServerState(res.state);
          setBackendStatus((prev) => ({
            ...prev,
            mode: res.mode,
            b3ImportLogs: [],
          }));
          setSelectedMonth(DEMO_MONTH);
          setTxFilterPreset(null);
          pushToast({
            title: 'Dados demo restaurados',
            description: 'Base fictícia de 12 meses reiniciada no SQLite local.',
            variant: 'info',
          });
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Erro ao resetar dados demo.';
          pushToast({
            title: 'Erro ao restaurar dados demo',
            description: msg,
            variant: 'error',
          });
        });
      return;
    }

    const fresh = provider.resetToSeed();
    setState(fresh);
    setSelectedMonth(IS_DEMO ? DEMO_MONTH : currentMonth());
    setTxFilterPreset(null);
    pushToast({
      title: 'Dados demo restaurados',
      description: 'Base fictícia de 12 meses reiniciada para o estado original.',
      variant: 'info',
    });
  }, [backendStatus.online, provider, pushToast]);

  const canResetDemo =
    backendStatus.mode !== 'REAL' && hasDemoAccounts(state);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    months.add(currentMonth());
    months.add(selectedMonth);
    for (const tx of state.transactions) {
      const m = tx.date.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) months.add(m);
      if (tx.invoiceMonth && /^\d{4}-\d{2}$/.test(tx.invoiceMonth)) {
        months.add(tx.invoiceMonth);
      }
    }
    return Array.from(months).sort();
  }, [state.transactions, selectedMonth]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      activeRoute,
      setActiveRoute,
      goBack,
      goForward,
      navigateToTransactions,
      selectedMonth,
      availableMonths,
      setSelectedMonth,
      periodStart,
      setPeriod,
      goToPreviousMonth,
      goToNextMonth,
      theme,
      setTheme,
      toggleTheme,
      privacyMode,
      togglePrivacyMode,
      isReady,
      toasts,
      pushToast,
      dismissToast,
      isSyncing,
      txFilterPreset,
      setTxFilterPreset,
      clearTxFilterPreset,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      splitTransaction,
      applyTagSuggestions,
      setSetupStatus,
      saveSetupDraft,
      confirmSetup,
      savePath,
      openHabit,
      habitPlace,
      clearHabitPlace,
      bulkUpdateTransactions,
      bulkDeleteTransactions,
      toggleInternalTransfer,
      toggleHiddenFromReports,
      addRecurrence,
      updateRecurrence,
      toggleRecurrence,
      dismissRecurrence,
      restoreRecurrenceSuggestions,
      deleteRecurrence,
      generateRecurrenceInMonth,
      generateAllDueRecurrences,
      addAccount,
      updateAccount,
      updateCardClosingDay,
      deleteAccount,
      connectMockPluggyInstitution,
      addTag,
      updateTag,
      deleteTag,
      updateBuckets,
      addBucket,
      updateBucket,
      deleteBucket,
      updateCofrinho,
      joinCofrinho,
      separateCofrinho,
      resetBucketsToDefault,
      updatePreferences,
      addRule,
      updateRule,
      toggleRule,
      deleteRule,
      previewRulesBatch,
      runRulesBatch,
      addDebt,
      updateDebt,
      payDebtInstallment,
      payOffDebt,
      deleteDebt,
      syncPluggy,
      syncB3,
      syncAll,
      resetDemoData,
      canResetDemo,
      offlineCopy,
      reconnect: connect,
      ...updatesApi,
      restoreDeletedTransactions,
      backendStatus,
      refreshBackendStatus,
      createPluggyConnectToken,
      connectPluggyItem,
      disconnectPluggyItem,
      importB3Xlsx,
      syncBenchmarks,
      reclassifyNoise,
      pendingMemorySuggestion,
      dismissMemorySuggestion,
      applyMerchantMemoryToSiblings,
    }),
    [
      state,
      activeRoute,
      setActiveRoute,
      goBack,
      goForward,
      updatesApi,
      navigateToTransactions,
      selectedMonth,
      periodStart,
      setPeriod,
      availableMonths,
      goToPreviousMonth,
      goToNextMonth,
      theme,
      setTheme,
      toggleTheme,
      privacyMode,
      togglePrivacyMode,
      isReady,
      toasts,
      pushToast,
      dismissToast,
      isSyncing,
      txFilterPreset,
      clearTxFilterPreset,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      splitTransaction,
      applyTagSuggestions,
      setSetupStatus,
      saveSetupDraft,
      confirmSetup,
      savePath,
      openHabit,
      habitPlace,
      clearHabitPlace,
      bulkUpdateTransactions,
      bulkDeleteTransactions,
      toggleInternalTransfer,
      toggleHiddenFromReports,
      addRecurrence,
      updateRecurrence,
      toggleRecurrence,
      dismissRecurrence,
      restoreRecurrenceSuggestions,
      deleteRecurrence,
      generateRecurrenceInMonth,
      generateAllDueRecurrences,
      addAccount,
      updateAccount,
      updateCardClosingDay,
      deleteAccount,
      connectMockPluggyInstitution,
      addTag,
      updateTag,
      deleteTag,
      updateBuckets,
      addBucket,
      updateBucket,
      deleteBucket,
      updateCofrinho,
      joinCofrinho,
      separateCofrinho,
      resetBucketsToDefault,
      updatePreferences,
      addRule,
      updateRule,
      toggleRule,
      deleteRule,
      previewRulesBatch,
      runRulesBatch,
      addDebt,
      updateDebt,
      payDebtInstallment,
      payOffDebt,
      deleteDebt,
      syncPluggy,
      syncB3,
      syncAll,
      resetDemoData,
      canResetDemo,
      offlineCopy,
      connect,
      restoreDeletedTransactions,
      backendStatus,
      refreshBackendStatus,
      createPluggyConnectToken,
      connectPluggyItem,
      disconnectPluggyItem,
      importB3Xlsx,
      syncBenchmarks,
      reclassifyNoise,
      pendingMemorySuggestion,
      dismissMemorySuggestion,
      applyMerchantMemoryToSiblings,
    ]
  );

  return (
    <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
  );
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error('useFinance must be used within a FinanceProvider');
  }
  return ctx;
}
