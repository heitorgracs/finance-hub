import 'dotenv/config';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import type {
  BudgetBucket,
  BucketKind,
  CofrinhoSnapshot,
  FinanceState,
  PathPlan,
  MerchantMemoryEntry,
  Tag,
  TagScope,
  Transaction,
  UserSetField,
} from '../src/domain/types.ts';
import { getInvoiceMonthForDate, getThirdPartyDeposits, isThirdPartyWithdrawal } from '../src/domain/calculations.ts';
import { linkKnownPairs, releaseBrokenPairs } from '../src/domain/ownTransfers.ts';
import { followCofrinhoPair } from '../src/domain/cofrinhoPayments.ts';
import { applyStateChanges, isSame, isStateChanges, type StateChanges } from '../src/utils/stateChanges.ts';
import { normalizeMerchantKey } from '../src/domain/merchantNormalizer.ts';
import { applySetup, BILL_KINDS, SetupError, type BillKind, type SetupChoices } from '../src/domain/setup.ts';
import { parsePath, PathError } from '../src/domain/goals.ts';
import {
  addB3ImportLog,
  closeDb,
  clearMockDataForRealTransition,
  deletePluggyItemRecord,
  getDataMode,
  getDb,
  getDbPath,
  hasDatabaseFile,
  keep,
  listAuditLogs,
  listB3ImportLogs,
  listPluggyItems,
  getStateRevision,
  getVault,
  loadStateText,
  loadStateWithMeta,
  mutateStateAtomic,
  resetToDemoState,
  setDatabaseCreatedHandler,
  upsertPluggyItem,
  warmState,
} from './db.ts';
import type { PluggyItemRecord } from './db.ts';
import {
  createConnectToken,
  deleteRemotePluggyItem,
  applyItemSnapshot,
  fetchItemSnapshot,
  mapPluggyInvestment,
  getPluggyStatus,
  removeItemFromState,
  reclassifyNoiseAndMemory,
  withCoherentType,
} from './pluggyService.ts';
import { APP_HOST, localOnly } from './localOnly.ts';
import { extraRoutes } from './extraRoutes.ts';
import { absorbKeys, canSee, getLockState, lockRoutes, requirePassword } from './lock.ts';
import { areFilesProtected, getCloudFolder, protectUserFiles, securityHeaders } from './security.ts';
import { listTransactionHistory, listUpdates, markUpdatesSeen } from './history.ts';
import { syncOfficialBenchmarks } from './benchmarksService.ts';
import { applyBinance, isBinanceConfigured, readBinance } from './binanceService.ts';
import { applyLatestQuotes, fetchLatestQuotes, hasExchangeQuote } from './quotesService.ts';
import { parseB3XlsxBuffer } from './b3XlsxParser.ts';
import { todayIso } from '../src/domain/localDate.ts';
import { backupRealData } from './backup.ts';
import { UPDATE_EXIT_CODE } from './updateFiles.ts';
import { getVersionInfo, startUpdate } from './updateService.ts';
import { MAX_COFRINHO_NAME, cofrinhoKey, getNameOwner, isReportedByBank, renameCofrinho } from '../src/domain/cofrinhos.ts';
import {
  joinCofrinhos,
  recomputeReserves,
  separateCofrinho,
} from './cofrinhos.ts';
import { DEMO_ACCOUNT_IDS } from '../src/data/demo.ts';

const PORT = Number(process.env.PORT) || 3001;

// Opens the database, or an empty one in memory until there is something to save
try {
  if (getLockState() !== 'LOCKED') getDb();
} catch (err) {
  // Just updated: it opened, and its format changes when this version is confirmed
  if (getErrorStatus(err) !== 503) throw err;
}

export const app = express();

// The app reaches the API through Vite's proxy, on its own origin, so no CORS header is needed.
app.use(securityHeaders);
app.use(localOnly);
app.use('/api', extraRoutes);
app.use('/api/lock', express.json({ limit: '4kb' }), lockRoutes);
app.use('/api', requirePassword);
// The whole state has no limit of its own: many years of data must always be saved. This is the longest text Node reads
app.use('/api/state', express.json({ limit: '512mb' }));
app.use(express.json({ limit: '15mb' }));

/** A screen that already has the state asks only for what changed in it: the whole may have 40 MB. */
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.get('X-State-Reply') === 'changes') {
    const send = res.json.bind(res);
    res.json = (body: Record<string, unknown>) => {
      const changes = res.locals.changes as StateChanges[] | undefined;
      if (!changes || res.statusCode >= 400) return send(body);
      const { state: _state, nextState: _nextState, ...rest } = body;
      return send({ ...rest, changes });
    };
  }
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function getErrorStatus(err: unknown): number {
  if (err && typeof err === 'object' && 'statusCode' in err) {
    const code = Number((err as { statusCode?: number }).statusCode);
    if (code >= 400 && code < 600) return code;
  }
  return 500;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Erro interno no servidor.';
}

function makeHttpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function setRevisionHeaders(res: Response, previous: number): void {
  // An endpoint that writes twice reports the revision before the first write
  if (!res.hasHeader('X-State-Previous-Revision')) {
    res.setHeader('X-State-Previous-Revision', String(previous));
  }
  res.setHeader('X-State-Revision', String(getStateRevision()));
}

/** Writes the state and tells the screen which revision it was based on and which is now live. */
function saveMutation<T>(res: Response, mutator: Parameters<typeof mutateStateAtomic<T>>[0]): T {
  let previous = 0;
  const result = mutateStateAtomic<T>((state, mode) => {
    previous = getStateRevision();
    return mutator(state, mode);
  }, (changes) => {
    ((res.locals.changes ??= []) as StateChanges[]).push(changes);
  });
  setRevisionHeaders(res, previous);
  return result;
}

function normalizeTagScope(scope: unknown): TagScope {
  if (scope === 'INCOME' || scope === 'EXPENSE' || scope === 'BOTH') {
    return scope;
  }
  return 'EXPENSE';
}

function normalizeBucketKind(kind: unknown): BucketKind {
  return kind === 'INVESTMENT' ? 'INVESTMENT' : 'EXPENSE';
}

function round2Local(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function applyCoherentTransactionPatch(
  tx: Transaction,
  patch: Partial<Omit<Transaction, 'id'>>,
  buckets: FinanceState['buckets']
): Transaction {
  let merged: Transaction = { ...tx, ...patch, id: tx.id };
  if (merged.type !== tx.type) {
    // A transfer is neither income nor spending
    if (merged.type === 'TRANSFER' && patch.isInternalTransfer === undefined) {
      merged.isInternalTransfer = true;
    }
    merged = withCoherentType(merged);
    if (patch.cashFlowCategory) merged.cashFlowCategory = patch.cashFlowCategory;
  }

  // Invariant: INCOME transactions never carry an expense/investment bucketId
  if (merged.type === 'INCOME') {
    merged.bucketId = null;
  }

  // Keep cashFlowCategory coherent with internal transfer & bucket kind
  if (merged.isInternalTransfer) {
    merged.cashFlowCategory = 'INTERNAL';
  } else if (patch.isInternalTransfer === false && merged.cashFlowCategory === 'INTERNAL') {
    merged.cashFlowCategory = merged.type === 'EXPENSE' ? 'CONSUMPTION' : undefined;
  } else if (merged.type === 'EXPENSE' && patch.bucketId !== undefined && patch.cashFlowCategory === undefined) {
    const bucket = merged.bucketId
      ? buckets.find((b) => b.id === merged.bucketId)
      : undefined;
    if (bucket?.kind === 'INVESTMENT') {
      merged.cashFlowCategory = 'APORTE';
    } else if (merged.cashFlowCategory === 'APORTE' || !merged.cashFlowCategory) {
      merged.cashFlowCategory = 'CONSUMPTION';
    }
  }

  return merged;
}

type TransactionPatch = Partial<Omit<Transaction, 'id'>>;

const TRANSACTION_TYPES = ['INCOME', 'EXPENSE', 'TRANSFER'];
const CASH_FLOW_CATEGORIES = ['CONSUMPTION', 'APORTE', 'RESGATE', 'DIVIDEND_REINVEST', 'INTERNAL'];
const RESERVE_USES = ['SPENDING', 'DEBT', 'TRANSFER'];
const CLASSIFICATION_FIELDS = ['bucketId', 'tagIds', 'isInternalTransfer', 'isHiddenFromReports'] as const;

function isRealDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/** Reads a patch from the request. A value that cannot be saved is a 400, never ignored. */
function parseTransactionPatch(
  raw: Record<string, unknown>,
  allowed: ReadonlyArray<keyof TransactionPatch>
): TransactionPatch {
  const patch: TransactionPatch = {};
  const read = <K extends keyof TransactionPatch>(
    key: K,
    isValid: (value: unknown) => boolean,
    convert: (value: never) => TransactionPatch[K]
  ) => {
    if (!allowed.includes(key) || raw[key] === undefined) return;
    if (!isValid(raw[key])) throw makeHttpError(400, `Valor inválido para "${key}".`);
    patch[key] = convert(raw[key] as never);
  };
  const isText = (v: unknown) => typeof v === 'string';
  const isTextOrNull = (v: unknown) => v === null || isText(v);
  const isFlag = (v: unknown) => typeof v === 'boolean';

  read('bucketId', isTextOrNull, (v: string | null) => v?.trim() || null);
  read('tagIds', (v) => Array.isArray(v) && v.every(isText), (v: string[]) => [...new Set(v)]);
  read('description', (v) => isText(v) && (v as string).trim() !== '', (v: string) => v.trim());
  read(
    'amount',
    (v) => Number.isFinite(v) && round2Local(v as number) > 0,
    (v: number) => round2Local(v)
  );
  read('date', (v) => isText(v) && isRealDate(v as string), (v: string) => v);
  read('notes', isTextOrNull, (v: string | null) => v ?? undefined);
  read('isInternalTransfer', isFlag, (v: boolean) => v);
  read('isHiddenFromReports', isFlag, (v: boolean) => v);
  read(
    'cashFlowCategory',
    (v) => v === null || CASH_FLOW_CATEGORIES.includes(v as string),
    (v: Transaction['cashFlowCategory'] | null) => v ?? undefined
  );
  read('type', (v) => TRANSACTION_TYPES.includes(v as string), (v: Transaction['type']) => v);
  read('accountId', isText, (v: string) => v);
  read(
    'invoiceMonth',
    (v) => v === null || (isText(v) && /^\d{4}-(0[1-9]|1[0-2])$/.test(v as string)),
    (v: string | null) => v ?? undefined
  );
  read('review', (v) => v === null, () => undefined);
  read('coveredBy', isTextOrNull, (v: string | null) => v || null);
  read('reserveUse', (v) => RESERVE_USES.includes(v as string), (v: Transaction['reserveUse']) => v);
  return patch;
}


function readPath(raw: unknown): PathPlan {
  try {
    return parsePath(raw);
  } catch (err) {
    throw err instanceof PathError ? makeHttpError(400, err.message) : err;
  }
}

/** Only the known fields, with the right types: this body writes to several lists at once. */
function parseSetupChoices(raw: unknown): SetupChoices {
  const bad = () => makeHttpError(400, 'Escolhas inválidas.');
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const list = (v: unknown) => {
    if (!Array.isArray(v)) throw bad();
    return v as unknown[];
  };
  const texts = (v: unknown) => list(v).map((x) => {
    if (typeof x !== 'string') throw bad();
    return x;
  });
  const amount = (v: unknown) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw bad();
    return v;
  };
  if (!isObject(raw)) throw bad();
  const out: SetupChoices = raw.onlyTags === true ? { onlyTags: true } : {};
  if (raw.cofrinhos !== undefined) {
    out.cofrinhos = list(raw.cofrinhos).map((c) => {
      if (!isObject(c) || typeof c.id !== 'string' || typeof c.isMine !== 'boolean') throw bad();
      const cdiPercent = c.cdiPercent === null ? null : amount(c.cdiPercent);
      if (cdiPercent !== null && cdiPercent > 500) throw bad();
      if (c.name !== undefined && (typeof c.name !== 'string' || c.name.trim().length > MAX_COFRINHO_NAME)) throw bad();
      return { id: c.id, isMine: c.isMine, cdiPercent, ...(c.name === undefined ? {} : { name: c.name }) };
    });
  }
  if (raw.transfers !== undefined) {
    out.transfers = list(raw.transfers).map((t) => {
      if (!isObject(t) || typeof t.isOwn !== 'boolean') throw bad();
      const ids = texts(t.ids);
      if (ids.length < 1 || ids.length > 2) throw bad();
      return { ids, isOwn: t.isOwn };
    });
  }
  if (raw.newTags !== undefined) {
    out.newTags = list(raw.newTags).map((t) => {
      if (!isObject(t) || typeof t.id !== 'string' || !t.id.trim() || typeof t.name !== 'string' || !t.name.trim() || t.name.length > 60) throw bad();
      if (typeof t.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(t.color)) throw bad();
      return { id: t.id, name: t.name.trim(), color: t.color };
    });
  }
  if (raw.moves !== undefined) {
    out.moves = list(raw.moves).map((m) => {
      if (!isObject(m) || typeof m.from !== 'string' || (m.to !== null && typeof m.to !== 'string')) throw bad();
      return { from: m.from, to: m.to, transactionIds: texts(m.transactionIds) };
    });
  }
  if (raw.tags !== undefined) {
    out.tags = list(raw.tags).map((t) => {
      if (!isObject(t) || typeof t.tagId !== 'string' || (t.bucketId !== null && typeof t.bucketId !== 'string')) throw bad();
      return { tagId: t.tagId, bucketId: t.bucketId, transactionIds: texts(t.transactionIds), remember: t.remember === true };
    });
  }
  if (raw.recurrences !== undefined) {
    if (!isObject(raw.recurrences)) throw bad();
    const kind = (v: unknown): BillKind => {
      if (!BILL_KINDS.includes(v as BillKind)) throw bad();
      return v as BillKind;
    };
    const kinds = (v: unknown): Record<string, BillKind> => {
      if (!isObject(v)) throw bad();
      return Object.fromEntries(Object.entries(v).map(([key, k]) => [key, kind(k)]));
    };
    const names = (v: unknown): Record<string, string> => {
      if (!isObject(v)) throw bad();
      return Object.fromEntries(Object.entries(v).map(([key, name]) => {
        if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad();
        return [key, name.trim()];
      }));
    };
    const { accepted, refused, kinds: chosen, known, names: given, added } = raw.recurrences;
    out.recurrences = {
      accepted: texts(accepted),
      refused: texts(refused),
      ...(chosen === undefined ? {} : { kinds: kinds(chosen) }),
      ...(known === undefined ? {} : { known: kinds(known) }),
      ...(given === undefined ? {} : { names: names(given) }),
      ...(added === undefined
        ? {}
        : {
            added: list(added).map((b) => {
              if (!isObject(b) || typeof b.name !== 'string' || !b.name.trim() || b.name.length > 80) throw bad();
              return { name: b.name.trim(), amount: amount(b.amount), kind: kind(b.kind) };
            }),
          }),
    };
  }
  if (raw.limits !== undefined) {
    const { limits } = raw;
    if (!isObject(limits) || !isObject(limits.amounts) || (limits.mode !== 'PERCENT' && limits.mode !== 'AMOUNT')) throw bad();
    out.limits = {
      income: amount(limits.income),
      mode: limits.mode,
      amounts: Object.fromEntries(Object.entries(limits.amounts).map(([id, v]) => [id, amount(v)])),
    };
  }
  if (raw.path !== undefined) out.path = readPath(raw.path);
  if (raw.preferences !== undefined) {
    const p = raw.preferences;
    if (!isObject(p)) throw bad();
    if (p.firstRoute !== undefined && p.firstRoute !== 'path' && p.firstRoute !== 'home') throw bad();
    const mode = p.creditCardReferenceMode;
    if (mode !== undefined && mode !== 'purchase_month' && mode !== 'invoice_month') throw bad();
    const view = p.spendingView;
    if (view !== undefined && view !== 'RHYTHM' && view !== 'METHOD') throw bad();
    const flags = (['startHidden', 'roundTotals', 'syncOnOpen'] as const).filter((key) => p[key] !== undefined);
    if (flags.some((key) => typeof p[key] !== 'boolean')) throw bad();
    if (p.userName !== undefined && (typeof p.userName !== 'string' || !p.userName.trim() || p.userName.length > 80)) throw bad();
    out.preferences = {
      ...(p.userName ? { userName: (p.userName as string).trim() } : {}),
      ...(p.firstRoute ? { firstRoute: p.firstRoute } : {}),
      ...(mode ? { creditCardReferenceMode: mode } : {}),
      ...(view ? { spendingView: view } : {}),
      ...Object.fromEntries(flags.map((key) => [key, p[key]])),
    };
  }
  return out;
}

function assertPatchReferences(state: FinanceState, patch: TransactionPatch, ids: ReadonlySet<string>): void {
  if (patch.accountId !== undefined && !state.accounts.some((a) => a.id === patch.accountId)) {
    throw makeHttpError(400, 'Conta não encontrada.');
  }
  if (patch.bucketId && !state.buckets.some((b) => b.id === patch.bucketId)) {
    throw makeHttpError(400, 'Meta não encontrada.');
  }
  if (patch.tagIds?.some((id) => !state.tags.some((t) => t.id === id))) {
    throw makeHttpError(400, 'Tag não encontrada.');
  }
  if (patch.reserveUse) {
    const deposits = getThirdPartyDeposits(state);
    if ([...ids].some((id) => !deposits.has(id))) {
      throw makeHttpError(400, 'Só vale para dinheiro reservado no cofrinho de outra pessoa.');
    }
  }
  if (patch.coveredBy) {
    const isFree = ids.size === 1 && !state.transactions.some((tx) => tx.coveredBy === patch.coveredBy && !ids.has(tx.id));
    if (!isThirdPartyWithdrawal(state, patch.coveredBy) || !isFree) {
      throw makeHttpError(400, 'Essa retirada não pode pagar este lançamento.');
    }
  }
}

/**
 * Applies a patch made by the user and records which classification fields are now theirs.
 * The edit form sends every field, so there only real changes count (`explicit` false).
 */
function applyUserPatch(
  tx: Transaction,
  patch: TransactionPatch,
  state: FinanceState,
  explicit = false
): Transaction {
  const updated = applyCoherentTransactionPatch(tx, patch, state.buckets);

  if (updated.accountId !== tx.accountId) {
    const account = state.accounts.find((a) => a.id === updated.accountId);
    if (account?.type !== 'CREDIT_CARD') delete updated.invoiceMonth;
    else if (!('invoiceMonth' in patch)) {
      updated.invoiceMonth ??= getInvoiceMonthForDate(updated.date, account);
    }
  }

  const chosen = new Set<UserSetField>(tx.userSetFields);
  const answersReview = 'review' in patch && tx.review !== undefined;
  for (const field of CLASSIFICATION_FIELDS) {
    const changed = JSON.stringify(updated[field]) !== JSON.stringify(tx[field]);
    const askedFor = field in patch || (field === 'isInternalTransfer' && 'type' in patch);
    // Confirming the current value while answering a review is a choice too.
    if ((changed && askedFor) || ((explicit || answersReview) && field in patch)) chosen.add(field);
  }
  if (answersReview) {
    chosen.add(tx.review === 'POSSIBLE_13TH' ? 'tagIds' : 'isInternalTransfer');
  }
  if (chosen.size > 0) updated.userSetFields = [...chosen];

  const isAnswered =
    updated.review === 'POSSIBLE_13TH'
      ? chosen.has('tagIds')
      : chosen.has('isInternalTransfer') || chosen.has('isHiddenFromReports');
  if (updated.review === undefined || isAnswered) delete updated.review;
  return updated;
}

/** Applies a user patch and frees the other half of any transfer it breaks. */
function patchTransactions(
  state: FinanceState,
  ids: ReadonlySet<string>,
  patch: TransactionPatch,
  explicit: boolean
): { transactions: Transaction[]; changed: Transaction[] } {
  assertPatchReferences(state, patch, ids);
  const patched = linkKnownPairs(state, ids).map((tx) =>
    ids.has(tx.id) ? applyUserPatch(tx, patch, state, explicit) : tx
  );
  const transactions = releaseBrokenPairs({ ...state, transactions: followCofrinhoPair(patched, ids) });
  // Both steps change transactions where they are
  const changed = transactions.filter((tx, i) => !isSame(tx, state.transactions[i]));
  const hasMoved = transactions.some((tx, i) => tx.date !== state.transactions[i].date);
  if (hasMoved) transactions.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return { transactions, changed };
}

function upsertMerchantMemoryEntry(
  memory: MerchantMemoryEntry[] | undefined,
  entry: MerchantMemoryEntry
): MerchantMemoryEntry[] {
  const list = [...(memory ?? [])];
  const idx = list.findIndex(
    (m) =>
      m.merchantKey === entry.merchantKey &&
      (m.transactionType === entry.transactionType || (!m.transactionType && !entry.transactionType))
  );
  if (idx >= 0) {
    list[idx] = entry;
  } else {
    list.unshift(entry);
  }
  return list;
}

// 1. Health check
app.get('/api/health', (req: Request, res: Response) => {
  if (!canSee(req)) {
    res.json({ ok: true, locked: true });
    return;
  }
  const mode = getDataMode();
  const { pluggyConfigured, sandbox } = getPluggyStatus();
  res.json({
    ok: true,
    mode,
    pluggyConfigured,
    binanceConfigured: isBinanceConfigured(),
    sandbox,
  });
});

// The version of the app and the newer one, if any
app.get('/api/app/version', async (_req: Request, res: Response) => {
  res.json(await getVersionInfo());
});
app.post('/api/app/version/check', async (_req: Request, res: Response) => {
  res.json(await getVersionInfo(true));
});
app.post('/api/app/update', async (_req: Request, res: Response) => {
  const info = await startUpdate(() => {
    closeDb();
    process.exit(UPDATE_EXIT_CODE);
  });
  res.status(202).json(info);
});

// 2. Load full state + metadata
const getStatus = () => {
  const { pluggyConfigured, sandbox } = getPluggyStatus();
  return {
    hasDatabase: hasDatabaseFile(),
    filesProtected: areFilesProtected(),
    cloudFolder: getCloudFolder(path.dirname(getDbPath())),
    mode: getDataMode(),
    pluggyConfigured,
    binanceConfigured: isBinanceConfigured(),
    sandbox,
    b3ImportLogs: listB3ImportLogs(),
  };
};
app.get('/api/status', (_req: Request, res: Response) => {
  res.json(getStatus());
});
// Before the GET, which would also answer it: the screen only asks if something changed
app.head('/api/state', (_req: Request, res: Response) => {
  res.setHeader('X-State-Revision', String(getStateRevision()));
  res.end();
});
app.get('/api/state', (_req: Request, res: Response) => {
  // Read first: if a write slips in between, the screen looks stale instead of up to date
  const revision = getStateRevision();
  const body = Buffer.from(`{"state":${loadStateText()},${JSON.stringify({ revision, ...getStatus() }).slice(1)}`);
  res.setHeader('X-State-Revision', String(revision));
  // Another tab may not know about the password yet, and would keep a readable copy
  if (getVault()) res.setHeader('X-Data-Encrypted', '1');
  res.setHeader('Content-Length', body.length);
  res.type('json').end(body);
  // While the browser reads it, which takes longer
  res.on('finish', () => setImmediate(warmState));
});

// 3. Persist state mutations from frontend
app.put('/api/state', (req: Request, res: Response, next: NextFunction) => {
  try {
    // Only what changed over the revision the screen has, or the whole state
    const { changes } = (req.body ?? {}) as { changes?: unknown };
    const body = req.body as Partial<FinanceState> | undefined;
    if (
      changes !== undefined
        ? !isStateChanges(changes)
        : !body || !Array.isArray(body.accounts) || !Array.isArray(body.transactions) || !Array.isArray(body.buckets)
    ) {
      res.status(400).json({ error: 'Payload de FinanceState inválido.' });
      return;
    }

    const sent = isStateChanges(changes) ? changes.transactions.flatMap((splice) => splice[2]) : body!.transactions!;
    const codesBefore = sent.map((tx) => tx.code);
    saveMutation(res, (state, mode) => {
      // A screen that has not seen the latest write would undo it.
      const seen = req.get('X-State-Revision');
      const revision = getStateRevision();
      const isStale = seen === undefined ? mode === 'REAL' || changes !== undefined : seen !== String(revision);
      const next = isStale ? null : isStateChanges(changes) ? applyStateChanges(state, changes) : (body as FinanceState);
      if (!next) {
        throw Object.assign(
          makeHttpError(
            409,
            'Esta tela estava desatualizada e o salvamento foi recusado. Recarregue a página.'
          ),
          { body: { ok: false, code: 'STALE_STATE', revision } }
        );
      }
      // A page that opened offline holds demo data; it must never replace the real database.
      const known = new Set(state.accounts.map((a) => a.id));
      if (
        mode === 'REAL' &&
        next.accounts.some((a) => DEMO_ACCOUNT_IDS.has(a.id) && !known.has(a.id))
      ) {
        throw makeHttpError(
          409,
          'A tela estava com dados de demonstração e o salvamento foi recusado. Recarregue a página.'
        );
      }
      return {
      state: next,
      result: { ok: true },
      audit: {
        entityType: 'STATE',
        entityId: 'app_state',
        action: 'UPDATE',
        summary: `Estado sincronizado (${next.transactions.length} transações, ${next.tags?.length ?? 0} tags)`,
      },
      };
    });
    // The screen does not know the codes given to what it has just created
    const codesChanged = sent.some((tx, i) => tx.code !== codesBefore[i]);
    res.json({ ok: true, codesChanged });
  } catch (err) {
    next(err);
  }
});

// 3b. Atomic single transaction patch + merchantMemory upsert + audit_log
app.patch('/api/transactions/:id', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'ID da transação inválido.' });
      return;
    }

    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const allowedPatch = parseTransactionPatch(rawBody, [
      ...CLASSIFICATION_FIELDS,
      'description',
      'amount',
      'date',
      'notes',
      'cashFlowCategory',
      'type',
      'accountId',
      'invoiceMonth',
      'coveredBy',
      'reserveUse',
      'review',
    ]);

    const out = saveMutation(res, (state) => {
      if (!state.transactions.some((t) => t.id === id)) {
        throw makeHttpError(404, `Transação ${id} não encontrada.`);
      }

      const { transactions: nextTransactions, changed } = patchTransactions(
        state,
        new Set([id]),
        allowedPatch,
        false
      );
      const updatedTx = nextTransactions.find((t) => t.id === id)!;

      let nextMemory = state.merchantMemory ?? [];
      const isClassificationPatch =
        'bucketId' in allowedPatch || 'tagIds' in allowedPatch;
      if (
        isClassificationPatch &&
        // "É 13º" is about this payment only, not about every payment from that employer.
        !('review' in allowedPatch) &&
        !updatedTx.isInternalTransfer &&
        !updatedTx.isHiddenFromReports
      ) {
        const merchantKey = normalizeMerchantKey(updatedTx.description);
        if (merchantKey.length >= 3) {
          nextMemory = upsertMerchantMemoryEntry(nextMemory, {
            merchantKey,
            transactionType: updatedTx.type,
            sampleDescription: updatedTx.description,
            bucketId: updatedTx.type === 'INCOME' ? null : updatedTx.bucketId,
            tagIds: updatedTx.tagIds,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      const nextState: FinanceState = {
        ...state,
        transactions: nextTransactions,
        merchantMemory: nextMemory,
      };

      const changedFields = Object.keys(allowedPatch).join(', ') || 'none';
      return {
        state: nextState,
        result: {
          ok: true,
          transaction: updatedTx,
          transactions: changed,
          merchantMemory: nextMemory,
          state: nextState,
        },
        audit: {
          entityType: 'TRANSACTION',
          entityId: id,
          action: 'UPDATE',
          summary: `Atualizada "${updatedTx.description}" (${changedFields})`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3c. Atomic bulk transaction update (used by bulk actions & PropagationReviewModal)
app.post('/api/transactions/bulk-update', (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body ?? {}) as {
      ids?: unknown;
      patch?: Record<string, unknown>;
      merchantMemoryEntry?: Partial<MerchantMemoryEntry>;
    };

    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      res.status(400).json({ error: 'ids (array não vazio) é obrigatório.' });
      return;
    }

    const idSet = new Set(body.ids.filter((x): x is string => typeof x === 'string'));
    const rawPatch = body.patch ?? {};
    const allowedPatch = parseTransactionPatch(rawPatch, [...CLASSIFICATION_FIELDS, 'review']);

    const out = saveMutation(res, (state) => {
      const updatedCount = state.transactions.filter((tx) => idSet.has(tx.id)).length;
      const { transactions: nextTransactions, changed } = patchTransactions(
        state,
        idSet,
        allowedPatch,
        true
      );

      let nextMemory = state.merchantMemory ?? [];
      if (
        body.merchantMemoryEntry &&
        typeof body.merchantMemoryEntry.merchantKey === 'string' &&
        body.merchantMemoryEntry.merchantKey.trim().length >= 3
      ) {
        nextMemory = upsertMerchantMemoryEntry(nextMemory, {
          merchantKey: body.merchantMemoryEntry.merchantKey.trim(),
          ...(body.merchantMemoryEntry.transactionType
            ? { transactionType: body.merchantMemoryEntry.transactionType }
            : {}),
          sampleDescription:
            body.merchantMemoryEntry.sampleDescription || body.merchantMemoryEntry.merchantKey,
          bucketId: body.merchantMemoryEntry.bucketId ?? null,
          tagIds: Array.isArray(body.merchantMemoryEntry.tagIds)
            ? body.merchantMemoryEntry.tagIds
            : [],
          updatedAt: new Date().toISOString(),
        });
      }

      const nextState: FinanceState = {
        ...state,
        transactions: nextTransactions,
        merchantMemory: nextMemory,
      };

      return {
        state: nextState,
        result: {
          ok: true,
          updatedCount,
          transactions: changed,
          state: nextState,
        },
        audit: {
          entityType: 'TRANSACTION',
          entityId: Array.from(idSet).slice(0, 5).join(','),
          action: 'BULK_UPDATE',
          summary: `Atualização em lote de ${updatedCount} transação(ões) (${Object.keys(allowedPatch).join(', ')})`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3d. Atomic Tag CRUD (POST /api/tags, PATCH /api/tags/:id, DELETE /api/tags/:id)
app.post('/api/tags', (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body ?? {}) as {
      id?: string;
      name?: string;
      color?: string;
      scope?: TagScope;
      note?: string;
    };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Nome da tag é obrigatório.' });
      return;
    }

    const out = saveMutation(res, (state) => {
      const id =
        typeof body.id === 'string' && body.id.trim().length > 0
          ? body.id.trim()
          : `tag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const tag: Tag = {
        id,
        name,
        color: typeof body.color === 'string' && body.color.trim() ? body.color.trim() : '#3B82F6',
        scope: normalizeTagScope(body.scope),
        ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim() } : {}),
      };

      const nextTags = state.tags.some((t) => t.id === id)
        ? state.tags.map((t) => (t.id === id ? tag : t))
        : [...state.tags, tag];

      const nextState: FinanceState = { ...state, tags: nextTags };
      return {
        state: nextState,
        result: { ok: true, tag, state: nextState },
        audit: {
          entityType: 'TAG',
          entityId: tag.id,
          action: 'CREATE',
          summary: `Tag criada: "${tag.name}" (escopo: ${tag.scope})`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/tags/:id', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    const body = (req.body ?? {}) as {
      name?: string;
      color?: string;
      scope?: TagScope;
      note?: string;
    };

    const out = saveMutation(res, (state) => {
      const idx = state.tags.findIndex((t) => t.id === id);
      if (idx < 0) {
        throw makeHttpError(404, `Tag ${id} não encontrada.`);
      }

      const prev = state.tags[idx];
      const updated: Tag = {
        ...prev,
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : prev.name,
        color: typeof body.color === 'string' && body.color.trim() ? body.color.trim() : prev.color,
        scope: body.scope !== undefined ? normalizeTagScope(body.scope) : prev.scope,
      };
      if (typeof body.note === 'string') {
        if (body.note.trim()) updated.note = body.note.trim();
        else delete updated.note;
      }

      const nextTags = [...state.tags];
      nextTags[idx] = updated;
      const nextState: FinanceState = { ...state, tags: nextTags };

      return {
        state: nextState,
        result: { ok: true, tag: updated, state: nextState },
        audit: {
          entityType: 'TAG',
          entityId: id,
          action: 'UPDATE',
          summary: `Tag atualizada: "${updated.name}" (escopo: ${updated.scope ?? 'EXPENSE'})`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/tags/:id', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    const out = saveMutation(res, (state) => {
      const existing = state.tags.find((t) => t.id === id);
      const nextTags = state.tags.filter((t) => t.id !== id);
      const nextTransactions = state.transactions.map((tx) =>
        tx.tagIds.includes(id)
          ? { ...tx, tagIds: tx.tagIds.filter((tid) => tid !== id) }
          : tx
      );
      const nextRecurrences = state.recurrences.map((rec) =>
        rec.tagIds.includes(id)
          ? { ...rec, tagIds: rec.tagIds.filter((tid) => tid !== id) }
          : rec
      );
      const nextRules = state.rules.map((r) =>
        r.action.addTagId === id
          ? { ...r, action: { ...r.action, addTagId: undefined } }
          : r
      );
      const nextMemory = (state.merchantMemory ?? []).map((m) =>
        m.tagIds.includes(id)
          ? { ...m, tagIds: m.tagIds.filter((tid) => tid !== id) }
          : m
      );

      const nextState: FinanceState = {
        ...state,
        tags: nextTags,
        transactions: nextTransactions,
        recurrences: nextRecurrences,
        rules: nextRules,
        merchantMemory: nextMemory,
      };

      return {
        state: nextState,
        result: { ok: true, state: nextState },
        audit: {
          entityType: 'TAG',
          entityId: id,
          action: 'DELETE',
          summary: `Tag removida: "${existing?.name ?? id}"`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3e. Atomic Bucket CRUD (POST /api/buckets, PATCH /api/buckets/:id, DELETE /api/buckets/:id)
app.post('/api/buckets', (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body ?? {}) as {
      id?: string;
      name?: string;
      kind?: BucketKind;
      color?: string;
      targetPercent?: number;
      targetAmount?: number;
    };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Nome do balde é obrigatório.' });
      return;
    }

    const rawPercent = Number(body.targetPercent);
    const targetPercent = Number.isFinite(rawPercent)
      ? Math.max(0, Math.min(100, round2Local(rawPercent)))
      : 0;

    const out = saveMutation(res, (state) => {
      const id =
        typeof body.id === 'string' && body.id.trim().length > 0
          ? body.id.trim()
          : `bucket-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const refIncome = state.preferences.referenceMonthlyIncome || 0;
      const rawAmount = Number(body.targetAmount);
      const targetAmount =
        body.targetAmount !== undefined && Number.isFinite(rawAmount)
          ? Math.max(0, round2Local(rawAmount))
          : refIncome > 0
            ? round2Local((refIncome * targetPercent) / 100)
            : undefined;

      const bucket: BudgetBucket = {
        id,
        name,
        kind: normalizeBucketKind(body.kind),
        color:
          typeof body.color === 'string' && body.color.trim()
            ? body.color.trim()
            : '#3B82F6',
        targetPercent,
        ...(targetAmount !== undefined ? { targetAmount } : {}),
      };

      const nextBuckets = state.buckets.some((b) => b.id === id)
        ? state.buckets.map((b) => (b.id === id ? bucket : b))
        : [...state.buckets, bucket];

      const nextState: FinanceState = { ...state, buckets: nextBuckets };
      return {
        state: nextState,
        result: { ok: true, bucket, state: nextState },
        audit: {
          entityType: 'BUCKET',
          entityId: bucket.id,
          action: 'CREATE',
          summary: `Balde criado: "${bucket.name}" (${bucket.kind}, ${bucket.targetPercent}%)`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/buckets/:id', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    const body = (req.body ?? {}) as {
      name?: string;
      kind?: BucketKind;
      color?: string;
      targetPercent?: number;
      targetAmount?: number;
    };

    const out = saveMutation(res, (state) => {
      const idx = state.buckets.findIndex((b) => b.id === id);
      if (idx < 0) {
        throw makeHttpError(404, `Balde ${id} não encontrado.`);
      }

      const prev = state.buckets[idx];
      const nextKind =
        body.kind !== undefined ? normalizeBucketKind(body.kind) : prev.kind;
      const rawPercent = Number(body.targetPercent);
      const nextPercent =
        body.targetPercent !== undefined && Number.isFinite(rawPercent)
          ? Math.max(0, Math.min(100, round2Local(rawPercent)))
          : prev.targetPercent;
      const rawAmount = Number(body.targetAmount);
      const nextAmount =
        body.targetAmount !== undefined && Number.isFinite(rawAmount)
          ? Math.max(0, round2Local(rawAmount))
          : body.targetPercent !== undefined && state.preferences.referenceMonthlyIncome > 0
            ? round2Local((state.preferences.referenceMonthlyIncome * nextPercent) / 100)
            : prev.targetAmount;

      const updated: BudgetBucket = {
        ...prev,
        name:
          typeof body.name === 'string' && body.name.trim()
            ? body.name.trim()
            : prev.name,
        kind: nextKind,
        color:
          typeof body.color === 'string' && body.color.trim()
            ? body.color.trim()
            : prev.color,
        targetPercent: nextPercent,
        ...(nextAmount !== undefined ? { targetAmount: nextAmount } : {}),
      };

      const nextBuckets = [...state.buckets];
      nextBuckets[idx] = updated;

      // Keep cashFlowCategory coherent on linked transactions when bucket kind changes
      const kindChanged = nextKind !== prev.kind;
      const nextTransactions = kindChanged
        ? state.transactions.map((tx) => {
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
        : state.transactions;

      const nextState: FinanceState = {
        ...state,
        buckets: nextBuckets,
        transactions: nextTransactions,
      };

      return {
        state: nextState,
        result: { ok: true, bucket: updated, state: nextState },
        audit: {
          entityType: 'BUCKET',
          entityId: id,
          action: 'UPDATE',
          summary: `Balde atualizado: "${updated.name}" (${updated.kind}, ${updated.targetPercent}%)`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/buckets/:id', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    const out = saveMutation(res, (state) => {
      const existing = state.buckets.find((b) => b.id === id);
      if (!existing) {
        throw makeHttpError(404, `Balde ${id} não encontrado.`);
      }
      if (state.buckets.length <= 1) {
        throw makeHttpError(400, 'Não é possível excluir o único balde do orçamento.');
      }

      const nextBuckets = state.buckets.filter((b) => b.id !== id);
      const nextTransactions = state.transactions.map((tx) => {
        if (tx.bucketId !== id) return tx;
        const nextCashFlow =
          tx.type === 'EXPENSE' && tx.cashFlowCategory === 'APORTE' && !tx.isInternalTransfer
            ? ('CONSUMPTION' as const)
            : tx.cashFlowCategory;
        return { ...tx, bucketId: null, cashFlowCategory: nextCashFlow };
      });
      const nextRecurrences = state.recurrences.map((rec) =>
        rec.bucketId === id ? { ...rec, bucketId: null } : rec
      );
      const nextRules = state.rules.map((r) =>
        r.action.setBucketId === id
          ? { ...r, action: { ...r.action, setBucketId: undefined } }
          : r
      );
      const nextMemory = (state.merchantMemory ?? []).map((m) =>
        m.bucketId === id ? { ...m, bucketId: null } : m
      );

      const nextState: FinanceState = {
        ...state,
        buckets: nextBuckets,
        transactions: nextTransactions,
        recurrences: nextRecurrences,
        rules: nextRules,
        merchantMemory: nextMemory,
      };

      return {
        state: nextState,
        result: { ok: true, state: nextState },
        audit: {
          entityType: 'BUCKET',
          entityId: id,
          action: 'DELETE',
          summary: `Balde removido: "${existing.name}"`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3e. Everything confirmed in the first setup, in one write (POST /api/setup)
app.post('/api/setup', (req: Request, res: Response, next: NextFunction) => {
  try {
    const choices = parseSetupChoices(req.body);
    const out = saveMutation(res, (state) => {
      let applied: FinanceState;
      try {
        applied = applySetup(state, choices, (prefix) => `${prefix}-${randomUUID()}`);
      } catch (err) {
        throw err instanceof SetupError ? makeHttpError(400, err.message) : err;
      }
      const nextState: FinanceState = { ...applied, accounts: recomputeReserves(applied.accounts, applied.cofrinhos) };
      const count = choices.tags?.reduce((sum, t) => sum + t.transactionIds.length, 0) ?? 0;
      return {
        state: nextState,
        result: { ok: true, state: nextState },
        audit: {
          entityType: 'STATE',
          entityId: 'setup',
          action: 'UPDATE',
          summary: `${choices.onlyTags ? 'Tags conferidas' : 'Primeiros passos confirmada'} (${count} lançamentos, ${choices.recurrences?.accepted.length ?? 0} recorrências)`,
        },
      };
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3e-2. Goals and what was agreed about the months (PUT /api/path)
app.put('/api/path', (req: Request, res: Response, next: NextFunction) => {
  try {
    const path = readPath(req.body);
    const out = saveMutation(res, (state) => {
      const nextState: FinanceState = { ...state, path };
      return {
        state: nextState,
        result: { ok: true, state: nextState },
        audit: {
          entityType: 'STATE',
          entityId: 'path',
          action: 'UPDATE',
          summary: `Destinos gravados (${path.goals.length} destinos, ${path.agreements.length} meses combinados)`,
        },
      };
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3f. Atomic Cofrinho Snapshot Update (PATCH /api/cofrinhos/:id)
app.patch('/api/cofrinhos/:id', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    const body = (req.body ?? {}) as Partial<Omit<CofrinhoSnapshot, 'id'>>;
    for (const flag of ['countYieldAsIncome', 'needsReview', 'closed'] as const) {
      if (body[flag] !== undefined && typeof body[flag] !== 'boolean') {
        throw makeHttpError(400, `Valor inválido para "${flag}".`);
      }
    }
    if (body.ignoredGap !== undefined && !(typeof body.ignoredGap === 'number' && Number.isFinite(body.ignoredGap) && body.ignoredGap >= 0)) {
      throw makeHttpError(400, 'Valor inválido para "ignoredGap".');
    }
    if (body.purpose !== undefined && body.purpose !== 'INVESTMENT' && body.purpose !== 'SAVINGS') {
      throw makeHttpError(400, 'Valor inválido para "purpose".');
    }

    const out = saveMutation(res, (state) => {
      const list = Array.isArray(state.cofrinhos) ? [...state.cofrinhos] : [];
      const idx = list.findIndex((c) => c.id === id);
      if (idx < 0) {
        throw makeHttpError(404, `Cofrinho ${id} não encontrado.`);
      }

      const prev = list[idx];
      const nextBalance =
        body.currentBalance !== undefined && Number.isFinite(Number(body.currentBalance))
          ? Math.max(0, round2Local(Number(body.currentBalance)))
          : prev.currentBalance;
      const nextCdi =
        body.cdiPercent !== undefined && Number.isFinite(Number(body.cdiPercent))
          ? Math.max(0, round2Local(Number(body.cdiPercent)))
          : prev.cdiPercent;
      const nextRateLabel =
        typeof body.rateLabel === 'string' && body.rateLabel.trim()
          ? body.rateLabel.trim()
          : nextCdi !== undefined && body.cdiPercent !== undefined
            ? nextCdi > 0
              ? `${nextCdi}% CDI`
              : ''
            : prev.rateLabel;

      const newName = typeof body.name === 'string' ? body.name.trim() : '';
      const isRenamed = newName !== '' && cofrinhoKey(newName) !== cofrinhoKey(prev.name);
      // Movements are matched by name: two cofrinhos with one name would mix their histories
      const owner = isRenamed && getNameOwner(list, id, newName);
      if (owner) throw makeHttpError(409, `O nome "${newName}" já é do cofrinho ${owner.name}.`);
      if (body.closed && isReportedByBank(state, prev)) {
        throw makeHttpError(409, `O banco ainda informa o cofrinho ${prev.name}, então ele não pode ser encerrado.`);
      }
      const updated: CofrinhoSnapshot = {
        ...renameCofrinho(prev, newName),
        rateLabel: nextRateLabel,
        ...(nextCdi !== undefined ? { cdiPercent: nextCdi } : {}),
        currentBalance: nextBalance,
        lastUpdatedDate:
          typeof body.lastUpdatedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.lastUpdatedDate)
            ? body.lastUpdatedDate
            : body.currentBalance !== undefined
              ? todayIso()
              : prev.lastUpdatedDate,
        excludeFromTotals:
          typeof body.excludeFromTotals === 'boolean'
            ? body.excludeFromTotals
            : prev.excludeFromTotals,
        ownerLabel:
          body.ownerLabel !== undefined
            ? typeof body.ownerLabel === 'string' && body.ownerLabel.trim()
              ? body.ownerLabel.trim()
              : undefined
            : prev.ownerLabel,
        ...(body.purpose !== undefined ? { purpose: body.purpose } : {}),
        ...(body.ignoredGap !== undefined ? { ignoredGap: round2Local(body.ignoredGap) } : {}),
        ...(body.needsReview !== undefined ? { needsReview: body.needsReview } : {}),
        ...(body.countYieldAsIncome !== undefined
          ? { countYieldAsIncome: body.countYieldAsIncome }
          : {}),
      };
      // Third-party money never counts as the user's income
      if (updated.excludeFromTotals) updated.countYieldAsIncome = false;
      if (body.closed) {
        Object.assign(updated, { closed: true, needsReview: false, currentBalance: 0, lastUpdatedDate: todayIso() });
      } else if (body.closed === false) delete updated.closed;

      list[idx] = updated;

      const nextAccounts = recomputeReserves(state.accounts, list);

      const nextState: FinanceState = {
        ...state,
        accounts: nextAccounts,
        cofrinhos: list,
      };

      return {
        state: nextState,
        result: { ok: true, cofrinho: updated, state: nextState },
        audit: {
          entityType: 'STATE',
          entityId: id,
          action: 'UPDATE',
          summary: `Cofrinho "${updated.name}" atualizado: R$ ${updated.currentBalance.toFixed(2)} (${updated.rateLabel})`,
        },
      };
    });

    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3g. One cofrinho that continues another (POST /api/cofrinhos/:id/join { into }), and its undo
app.post('/api/cofrinhos/:id/join', (req: Request, res: Response, next: NextFunction) => {
  try {
    const addedId = String(req.params.id || '').trim();
    const keptId = String(req.body?.into || '').trim();
    const out = saveMutation(res, (state) => {
      const list = state.cofrinhos ?? [];
      const added = list.find((c) => c.id === addedId);
      const kept = list.find((c) => c.id === keptId);
      if (!added || !kept) throw makeHttpError(404, 'Cofrinho não encontrado.');
      if (added === kept) throw makeHttpError(400, 'Escolha dois cofrinhos diferentes.');
      if (isReportedByBank(state, kept)) {
        throw makeHttpError(409, `O banco ainda informa o cofrinho ${kept.name}, então os dois existem ao mesmo tempo.`);
      }
      // A new one that nobody has checked yet takes the owner of the one it continues
      if (!added.needsReview && Boolean(added.excludeFromTotals) !== Boolean(kept.excludeFromTotals)) {
        throw makeHttpError(409, 'Um destes cofrinhos é seu e o outro é de outra pessoa. Corrija de quem é antes de juntar.');
      }
      const cofrinhos = joinCofrinhos(list, keptId, addedId);
      const nextState: FinanceState = { ...state, cofrinhos, accounts: recomputeReserves(state.accounts, cofrinhos) };
      return {
        state: nextState,
        result: { ok: true, state: nextState },
        audit: {
          entityType: 'STATE',
          entityId: keptId,
          action: 'UPDATE',
          summary: `Cofrinho "${kept.name}" continua como "${added.name}"`,
        },
      };
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

app.post('/api/cofrinhos/:id/separate', (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id || '').trim();
    const out = saveMutation(res, (state) => {
      const target = state.cofrinhos?.find((c) => c.id === id);
      if (!target) throw makeHttpError(404, 'Cofrinho não encontrado.');
      if (!target.joined) throw makeHttpError(409, 'Este cofrinho não foi juntado a outro.');
      const cofrinhos = separateCofrinho(state.cofrinhos!, id);
      const nextState: FinanceState = { ...state, cofrinhos, accounts: recomputeReserves(state.accounts, cofrinhos) };
      return {
        state: nextState,
        result: { ok: true, state: nextState },
        audit: { entityType: 'STATE', entityId: id, action: 'UPDATE', summary: `Cofrinho "${target.name}" separado` },
      };
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

// 3e. Read audit_log entries
app.get('/api/audit-logs', (req: Request, res: Response) => {
  const limit = Number(req.query.limit) || 50;
  res.json({ logs: listAuditLogs(limit) });
});

// 3f. What each update brought, and the history of one transaction
app.get('/api/updates', (req: Request, res: Response) => {
  res.json({ updates: listUpdates(getDb(), 30, req.query.arrived === 'ids') });
});
app.post('/api/updates/seen', (req: Request, res: Response) => {
  const ids = (req.body as { ids?: unknown } | undefined)?.ids;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    res.status(400).json({ error: 'Lista de atualizações inválida.' });
    return;
  }
  markUpdatesSeen(getDb(), ids);
  keep();
  res.json({ ok: true });
});
app.get('/api/transactions/:id/history', (req: Request, res: Response) => {
  res.json({ events: listTransactionHistory(getDb(), String(req.params.id)) });
});

// 4. Reset to demo seed state
app.post('/api/state/reset-demo', (_req: Request, res: Response) => {
  const previous = getStateRevision();
  const result = resetToDemoState();
  setRevisionHeaders(res, previous);
  res.json(result);
});

// 5. Create Pluggy Connect Token
app.post(
  '/api/pluggy/connect-token',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const itemId =
        typeof req.body?.itemId === 'string' && req.body.itemId.trim().length > 0
          ? req.body.itemId.trim()
          : undefined;
      const result = await createConnectToken(itemId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// 6. Register newly connected Pluggy item (auto-clears mock data on first real item)
app.post(
  '/api/pluggy/items',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const itemId =
        typeof req.body?.itemId === 'string' ? req.body.itemId.trim() : '';
      if (!itemId) {
        res.status(400).json({ error: 'itemId é obrigatório.' });
        return;
      }

      const snapshot = await fetchItemSnapshot(itemId, {
        triggerUpdate: false,
        fromDays: 180,
      });
      if (!snapshot.accounts) {
        throw makeHttpError(
          502,
          'A Pluggy não devolveu as contas desta instituição. Nada foi alterado; tente de novo em instantes.'
        );
      }

      backupRealData('antes-de-conectar');
      const merged = saveMutation(res, (currentState, mode) => {
        // Auto-clear mock data when transitioning from MOCK to REAL on first real Pluggy item
        const baseState =
          mode === 'MOCK' && listPluggyItems().length === 0
            ? clearMockDataForRealTransition(currentState)
            : currentState;
        const result = applyItemSnapshot(baseState, snapshot);
        // The first bank of someone who has not organised anything yet
        if (baseState.connections.length === 0 && baseState.transactions.length === 0 && !baseState.setup) {
          result.nextState = { ...result.nextState, setup: 'PENDING' };
        }
        const connection = result.nextState.connections.find((c) => c.id === snapshot.item.id)!;

        upsertPluggyItem({
          itemId: connection.id,
          connectorId: connection.connectorId,
          institutionName: connection.institutionName,
          category: connection.category,
          status: connection.status,
          lastSyncedAt: snapshot.syncedAt,
          createdAt: new Date().toISOString(),
        });

        return {
          state: result.nextState,
          mode: 'REAL',
          result,
          update: {
            id: randomUUID(),
            label: `${connection.institutionName} conectado`,
            warnings: snapshot.warnings,
            isFirstLoad: !currentState.connections.some((c) => c.id === connection.id),
          },
          audit: {
            entityType: 'STATE',
            entityId: itemId,
            action: 'SYNC',
            summary: `Instituição conectada: ${connection.institutionName} (${result.addedTransactions.length} lançamentos)`,
          },
        };
      });

      res.json({
        state: merged.nextState,
        mode: 'REAL',
        addedTransactions: merged.addedTransactions,
        classifiedCount: merged.classifiedCount,
        syncedAt: merged.syncedAt,
        warnings: snapshot.warnings,
      });
    } catch (err) {
      next(err);
    }
  }
);

// 7. Disconnect & delete Pluggy item
app.delete(
  '/api/pluggy/items/:itemId',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const itemId = String(req.params.itemId || '').trim();
      if (!itemId) {
        res.status(400).json({ error: 'itemId inválido.' });
        return;
      }

      backupRealData('antes-de-desconectar');
      await deleteRemotePluggyItem(itemId);

      const nextState = saveMutation(res, (currentState) => {
        deletePluggyItemRecord(itemId);
        const state = removeItemFromState(currentState, itemId);
        return {
          state,
          result: state,
          audit: {
            entityType: 'STATE',
            entityId: itemId,
            action: 'DELETE',
            summary: 'Instituição desconectada',
          },
        };
      });
      res.json({ state: nextState });
    } catch (err) {
      next(err);
    }
  }
);

/** One click asks more than one endpoint; the screen sends the same id to all of them. */
function readUpdateId(req: Request): string {
  const id = (req.body as { updateId?: unknown } | undefined)?.updateId;
  return typeof id === 'string' && /^[\w-]{8,64}$/.test(id) ? id : randomUUID();
}

/**
 * Fetches every item first (slow, no lock, no state held) and then applies the answers to
 * the state as it is at that moment, so edits made during the sync are kept.
 */
async function syncItems(
  res: Response,
  items: PluggyItemRecord[],
  options: { investmentsOnly?: boolean; fromDays?: number },
  reason: string,
  updateId: string
) {
  const fetched = await Promise.all(
    items.map(async (item) => {
      try {
        const snapshot = await fetchItemSnapshot(item.itemId, {
          ...options,
          triggerUpdate: true,
          name: item.institutionName,
        });
        return { item, snapshot };
      } catch (err) {
        console.error(`[${reason}] ${item.itemId}:`, err instanceof Error ? err.message : err);
        return { item, snapshot: null };
      }
    })
  );

  const { state: before } = loadStateWithMeta();
  const known = before.b3Positions;
  const reported = fetched.flatMap(({ item, snapshot }) =>
    (snapshot?.investments ?? []).flatMap((inv) => mapPluggyInvestment(inv, item.institutionName, known) ?? [])
  );
  const quotes = await fetchLatestQuotes([...known, ...reported].filter(hasExchangeQuote).map((p) => p.ticker));
  const binance = await readBinance(before);

  backupRealData(`antes-de-${reason}`);

  return saveMutation(res, (currentState) => {
    let state = currentState;
    const addedTransactions: Transaction[] = [];
    const warnings: string[] = [];
    let classifiedCount = 0;
    let updatedPositionsCount = 0;

    // An institution disconnected while we were waiting must not come back
    const connected = new Set(listPluggyItems().map((i) => i.itemId));

    for (const { item, snapshot } of fetched) {
      if (!connected.has(item.itemId)) continue;
      if (!snapshot) {
        // No answer says nothing about the login: only the bank's own status does
        warnings.push(`${item.institutionName}: sem resposta. Os dados anteriores foram mantidos.`);
        continue;
      }

      const merged = applyItemSnapshot(state, snapshot);
      state = merged.nextState;
      addedTransactions.push(...merged.addedTransactions);
      classifiedCount += merged.classifiedCount;
      updatedPositionsCount += merged.updatedPositionsCount;
      warnings.push(...snapshot.warnings);

      const connection = state.connections.find((c) => c.id === item.itemId);
      upsertPluggyItem({
        ...item,
        ...(connection && !options.investmentsOnly
          ? {
              connectorId: connection.connectorId,
              institutionName: connection.institutionName,
              category: connection.category,
            }
          : {}),
        status: connection?.status ?? item.status,
        lastSyncedAt: connection?.lastSyncedAt ?? item.lastSyncedAt,
      });
    }

    const quoted = applyLatestQuotes(state, quotes, currentState.b3Positions);
    state = quoted.state;
    warnings.push(...quoted.warnings);
    if (binance) {
      if ('positions' in binance) state = applyBinance(state, binance);
      warnings.push(...binance.warnings);
    }

    return {
      state,
      mode: 'REAL',
      result: { nextState: state, addedTransactions, classifiedCount, updatedPositionsCount, warnings },
      update: { id: updateId, warnings },
      audit: {
        entityType: 'STATE',
        entityId: reason,
        action: 'SYNC',
        summary: `Sincronização: ${addedTransactions.length} lançamentos novos, ${warnings.length} aviso(s)`,
      },
    };
  });
}

// 8. Sync all active Pluggy items (polling)
app.post(
  '/api/sync/pluggy',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const syncedAt = new Date().toISOString();
      const items = listPluggyItems();
      if (items.length === 0 && !isBinanceConfigured()) {
        setRevisionHeaders(res, getStateRevision());
        res.json({
          nextState: loadStateWithMeta().state,
          addedTransactions: [],
          classifiedCount: 0,
          syncedAt,
          warnings: [],
        });
        return;
      }

      const { nextState, addedTransactions, classifiedCount, warnings } = await syncItems(
        res,
        items,
        { fromDays: 90 },
        'sync-pluggy',
        readUpdateId(req)
      );
      res.json({ nextState, addedTransactions, classifiedCount, syncedAt, warnings });
    } catch (err) {
      next(err);
    }
  }
);

// 9. Sync B3 / brokerage investments from Pluggy
app.post(
  '/api/sync/b3',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const syncedAt = new Date().toISOString();
      const items = listPluggyItems();
      const brokerages = items.filter((i) => i.category === 'BROKERAGE');
      const itemsToSync = brokerages.length > 0 ? brokerages : items;
      const { state: current, mode } = loadStateWithMeta();
      // Shares imported from the B3 spreadsheet have quotes even without a connected broker
      if (itemsToSync.length === 0 && !isBinanceConfigured() && !(mode === 'REAL' && current.b3Positions.some(hasExchangeQuote))) {
        setRevisionHeaders(res, getStateRevision());
        res.json({
          nextState: loadStateWithMeta().state,
          updatedPositionsCount: 0,
          syncedAt,
          warnings: [],
        });
        return;
      }

      const { nextState, updatedPositionsCount, warnings } = await syncItems(
        res,
        itemsToSync,
        { investmentsOnly: true },
        'sync-b3',
        readUpdateId(req)
      );
      res.json({ nextState, updatedPositionsCount, syncedAt, warnings });
    } catch (err) {
      next(err);
    }
  }
);

// 10. Import B3 Área do Investidor .xlsx report
app.post(
  '/api/b3/import',
  upload.single('file'),
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Arquivo .xlsx não enviado.' });
        return;
      }

      const filename = file.originalname || 'b3-import.xlsx';
      if (!/\.xlsx?$/i.test(filename)) {
        res.status(400).json({ error: 'Formato inválido. Envie uma planilha .xlsx da B3.' });
        return;
      }

      backupRealData('antes-de-importar-b3');
      const { parsed, nextState } = saveMutation(res, (currentState) => {
        const parsed = parseB3XlsxBuffer(
          file.buffer,
          currentState.b3Positions,
          currentState.b3Dividends
        );
        const nextState: FinanceState = {
          ...currentState,
          b3Positions: parsed.nextPositions,
          b3Dividends: parsed.nextDividends,
        };
        return { state: nextState, result: { parsed, nextState } };
      });

      addB3ImportLog({
        id: `b3log-${Date.now()}`,
        filename,
        reportType: parsed.reportType,
        positionsMerged: parsed.positionsUpdated + parsed.averagePricesUpdated,
        dividendsAdded: parsed.dividendsAdded,
        importedAt: new Date().toISOString(),
      });

      res.json({
        nextState,
        reportType: parsed.reportType,
        positionsUpdated: parsed.positionsUpdated,
        averagePricesUpdated: parsed.averagePricesUpdated,
        dividendsAdded: parsed.dividendsAdded,
        warnings: parsed.warnings,
        filename,
      });
    } catch (err) {
      next(err);
    }
  }
);

// 11. Sync official CDI benchmarks from Banco Central (SGS 4391)
app.post(
  '/api/benchmarks/sync',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const { state: currentState } = loadStateWithMeta();
      const { benchmarks, source, warnings } = await syncOfficialBenchmarks(currentState);
      const nextState = saveMutation(res, (latest) => {
        const state: FinanceState = { ...latest, benchmarks };
        return { state, result: state };
      });
      res.json({ nextState, benchmarks, source, warnings });
    } catch (err) {
      next(err);
    }
  }
);

// 12. Reclassify cash-flow noise (cofrinhos, card payments, internal transfers) & apply merchant memory
app.post(
  '/api/transactions/reclassify-noise',
  (_req: Request, res: Response, next: NextFunction) => {
    try {
      backupRealData('antes-de-reclassificar');
      const result = saveMutation(res, (currentState) => {
        const outcome = reclassifyNoiseAndMemory(currentState);
        return { state: outcome.nextState, result: outcome, origin: 'APP' };
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// Global JSON error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = getErrorStatus(err);
  const message = getErrorMessage(err);
  const extra = (err as { body?: Record<string, unknown> } | null)?.body;
  res.status(status).json({ ...extra, error: message });
});

const isDirectRun =
  process.argv[1] &&
  /[\\/]server[\\/](index|dev)\.[jt]s$/.test(process.argv[1]);

if (isDirectRun) {
  void protectUserFiles();
  setDatabaseCreatedHandler(() => {
    void protectUserFiles();
    absorbKeys();
  });
  // `npm start`: one program delivers the built screens and the data. Only dist/ is served.
  const servesApp = process.argv.includes('--app');
  if (servesApp) app.use(express.static(path.resolve(import.meta.dirname, '../dist')));
  app.listen(PORT, '127.0.0.1', (error?: Error) => {
    // Express passes it here: another program already uses the port
    if (error) throw error;
    console.log(`[Finance Hub API] listening on http://127.0.0.1:${PORT} (${getLockState() === 'LOCKED' ? 'aguardando a senha' : 'pronto'})`);
    if (servesApp) console.log(`\nFinance Hub pronto. Abra http://${APP_HOST}:${PORT}\n`);
    process.send?.('ready');
  });
  // Opened by server/start.ts: without it nobody would close this program
  process.on('disconnect', () => process.exit(0));
}
