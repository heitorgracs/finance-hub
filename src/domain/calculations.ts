import { currentMonth, getBusinessDays, getDayNumber, getNextBusinessDay, todayIso } from './localDate';
import { findRefundedPurchase } from './refunds';
import {
  countStart,
  createGrouping,
  createKeeper,
  createPicker,
  createSharer,
  getOrAdd,
  getTransactionsByAccount,
  getTransactionsByMonth,
  groupBy,
  isSameMap,
  keepByPick,
  keepByState,
  keepByText,
} from './stateCache';
import type {
  B3AssetClass,
  B3DividendEvent,
  B3Position,
  BenchmarkPoint,
  BudgetBucket,
  CofrinhoPurpose,
  CofrinhoSnapshot,
  CreditCardBill,
  CreditCardReferenceMode,
  FinancialAccount,
  FinanceState,
  Tag,
  Transaction,
} from './types';

const PT_MONTHS_FULL = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const PT_MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

export const ASSET_CLASS_LABELS: Record<B3AssetClass, string> = {
  ACAO: 'Ações',
  FII: 'FIIs',
  ETF: 'ETFs',
  RENDA_FIXA: 'Renda Fixa',
  BDR: 'BDRs',
  CRIPTO: 'Dólar e cripto',
};

export const ASSET_CLASS_COLORS: Record<B3AssetClass, string> = {
  ACAO: '#E5BE5E',
  FII: '#6366F1',
  ETF: '#22C55E',
  RENDA_FIXA: '#3B82F6',
  BDR: '#EC4899',
  CRIPTO: '#14B8A6',
};

export function round2(value: number): number {
  // The same for money in and out: half a cent goes away from zero
  const cents = Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
  // Adding 0 turns -0 into 0
  return (value < 0 ? -cents : cents) + 0;
}

export function parseMonth(month: string): { year: number; monthIndex: number } {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr) || 2026;
  const monthIndex = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
  return { year, monthIndex };
}

export function formatMonthKey(year: number, monthIndex: number): string {
  const normalizedDate = new Date(Date.UTC(year, monthIndex, 1));
  const y = normalizedDate.getUTCFullYear();
  const m = String(normalizedDate.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonth(month: string, delta: number): string {
  const { year, monthIndex } = parseMonth(month);
  return formatMonthKey(year, monthIndex + delta);
}

export function getDaysInMonth(month: string): number {
  const { year, monthIndex } = parseMonth(month);
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function getMonthLabel(month: string): string {
  const { year, monthIndex } = parseMonth(month);
  return `${PT_MONTHS_FULL[monthIndex]} ${year}`;
}

export function getMonthShortLabel(month: string): string {
  const { year, monthIndex } = parseMonth(month);
  return `${PT_MONTHS_SHORT[monthIndex]}/${String(year).slice(-2)}`;
}

export function getTransactionEffectiveMonth(
  tx: Transaction,
  creditCardReferenceMode: CreditCardReferenceMode
): string {
  if (creditCardReferenceMode === 'invoice_month' && tx.invoiceMonth) {
    return tx.invoiceMonth;
  }
  return tx.date.slice(0, 7);
}

export function isReportableTransaction(tx: Transaction): boolean {
  return !tx.isInternalTransfer && !tx.isHiddenFromReports;
}

function getBucketMap(buckets: BudgetBucket[]): Map<string, BudgetBucket> {
  return new Map(buckets.map((b) => [b.id, b]));
}

export function isInvestmentAporte(
  tx: Transaction,
  bucketMap: Map<string, BudgetBucket>
): boolean {
  if (tx.type !== 'EXPENSE') return false;
  if (tx.cashFlowCategory === 'RESGATE' || tx.cashFlowCategory === 'INTERNAL') return false;
  if (tx.cashFlowCategory === 'APORTE') return true;
  if (tx.bucketId) {
    const bucket = bucketMap.get(tx.bucketId);
    if (bucket?.kind === 'INVESTMENT') return true;
  }
  return false;
}

export function isInvestmentResgate(tx: Transaction): boolean {
  return tx.cashFlowCategory === 'RESGATE';
}

/** Does not know the account: use isCardRefund to tell card refunds from income. */
export function isRealIncome(tx: Transaction): boolean {
  if (tx.type !== 'INCOME') return false;
  if (
    tx.cashFlowCategory === 'RESGATE' ||
    tx.cashFlowCategory === 'DIVIDEND_REINVEST' ||
    tx.cashFlowCategory === 'INTERNAL'
  ) {
    return false;
  }
  return true;
}

export function isConsumptionExpense(
  tx: Transaction,
  bucketMap: Map<string, BudgetBucket>
): boolean {
  if (tx.type !== 'EXPENSE') return false;
  if (tx.cashFlowCategory === 'RESGATE' || tx.cashFlowCategory === 'INTERNAL') {
    return false;
  }
  return !isInvestmentAporte(tx, bucketMap);
}

const getTransactionsByInvoiceMonth = createGrouping((tx) => getTransactionEffectiveMonth(tx, 'invoice_month'));

/** Every transaction of a month of the reports, in the order of the state. */
function getEffectiveMonth(state: FinanceState, month: string): readonly Transaction[] {
  const isByInvoice = state.preferences.creditCardReferenceMode === 'invoice_month';
  return (isByInvoice ? getTransactionsByInvoiceMonth : getTransactionsByMonth)(state).get(month) ?? [];
}

export function getMonthTransactions(
  state: FinanceState,
  month: string,
  options?: { includeInternal?: boolean; includeHidden?: boolean }
): Transaction[] {
  const includeInternal = options?.includeInternal ?? false;
  const includeHidden = options?.includeHidden ?? false;

  return getEffectiveMonth(state, month).filter((tx) => {
    if (!includeInternal && tx.isInternalTransfer) return false;
    if (!includeHidden && tx.isHiddenFromReports) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// 0. Cofrinho Movements & Transaction Classification
// ---------------------------------------------------------------------------

export const normalizeText = keepByText((text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
);

export interface CofrinhoMovement {
  /** Signed from the cofrinho's side: positive when money goes in. */
  flow: number;
  /** Cofrinho name exactly as the institution wrote it. */
  rawName: string;
}

const readMovement = keepByText((text) => {
  const match = text.trim().match(/^dinheiro\s+(reservado|retirado)(?:\s+(.*))?$/i);
  return match && { goesIn: match[1].toLowerCase() === 'reservado', rawName: (match[2] ?? '').trim() };
});

/** Reads "Dinheiro reservado X" / "Dinheiro retirado X"; null for anything else. */
export function getCofrinhoMovement(tx: Transaction): CofrinhoMovement | null {
  // The bank's own text: a renamed movement, or part of one, is still a movement
  const read = readMovement(tx.pluggyOriginal?.description ?? tx.description);
  if (!read) return null;
  const amount = round2(Math.abs(tx.amount));
  return { flow: read.goesIn ? amount : -amount, rawName: read.rawName };
}

/** Every movement of a cofrinho, in the order of the state. */
export const getCofrinhoMoves = keepByPick(
  createPicker(() => getCofrinhoMovement),
  (moves) => moves.map((tx) => ({ tx, movement: getCofrinhoMovement(tx)! }))
);

/** What the bank pays on the money left in a checking account; never dividends of the B3. */
const pickDailyYields = createPicker(
  () => (tx) => tx.type === 'INCOME' && !getCofrinhoMovement(tx) && /^rendimentos$/i.test(tx.description.trim())
);

/** Finds the registered cofrinho by exact normalised name, then by exact alias. */
export function createCofrinhoResolver(
  cofrinhos: CofrinhoSnapshot[] | undefined
): (rawName: string) => CofrinhoSnapshot | null {
  const byKey = new Map<string, CofrinhoSnapshot>();
  const register = (key: string, snap: CofrinhoSnapshot) => {
    if (key && !byKey.has(key)) byKey.set(key, snap);
  };
  for (const snap of cofrinhos ?? []) register(normalizeText(snap.name), snap);
  for (const snap of cofrinhos ?? []) {
    for (const alias of snap.sourceAliases ?? []) register(normalizeText(alias), snap);
  }
  return (rawName) => {
    const key = normalizeText(rawName);
    return (
      byKey.get(key) ??
      byKey.get(key.replace(/^(?:em|no|na|do|da|de|para)(?: [oa])? /, '')) ??
      null
    );
  };
}

function getCardAccountIds(accounts: FinancialAccount[]): Set<string> {
  return new Set(accounts.filter((a) => a.type === 'CREDIT_CARD').map((a) => a.id));
}

/** Credit on the card that pays a bill, as opposed to a refund. */
function isCardPaymentCredit(tx: Transaction, cardIds: Set<string>): boolean {
  return (
    tx.type === 'INCOME' &&
    cardIds.has(tx.accountId) &&
    (tx.isInternalTransfer ||
      tx.cashFlowCategory === 'INTERNAL' ||
      /pagamento\s+recebido/i.test(tx.description))
  );
}

/** Refund on a credit card: it reduces expenses instead of counting as income. */
export function isCardRefund(tx: Transaction, accounts: FinancialAccount[]): boolean {
  return isRefundOn(tx, getCardAccountIds(accounts));
}

const isRefundOn = (tx: Transaction, cardIds: Set<string>): boolean =>
  cardIds.has(tx.accountId) &&
  isReportableTransaction(tx) &&
  isRealIncome(tx) &&
  !isCardPaymentCredit(tx, cardIds);

export type CashFlowKind = 'INCOME' | 'EXPENSE' | 'REFUND' | 'APORTE' | 'RESGATE';

export interface ClassifiedTransaction {
  tx: Transaction;
  kind: CashFlowKind;
  /** In cents precision. Negative only for a cost charged on a RESGATE. */
  amount: number;
  /** Resolved bucket: null means uncategorised (or no INVESTMENT bucket exists). */
  bucketId: string | null;
  tagIds: string[];
  /** Part of the expense someone else paid, already out of `amount`. */
  covered?: number;
}

/** Keeps what only the movements of the cofrinhos decide. */
function keepByMoves<T>(
  work: (state: FinanceState) => T,
  partsOf: (state: FinanceState) => readonly unknown[] = () => []
): (state: FinanceState) => T {
  const keep = createKeeper<T>();
  return (state) => keep(getCofrinhoMoves(state), [state.cofrinhos, ...partsOf(state)], () => work(state));
}

/** What a transaction moved in a cofrinho, by its id. */
export const getMovementsById = keepByMoves(
  (state): ReadonlyMap<string, CofrinhoMovement> =>
    new Map(getCofrinhoMoves(state).map(({ tx, movement }) => [tx.id, movement]))
);

/**
 * Money that left a cofrinho under one name and came back to it the same day under another: the
 * bank's way of replacing it. Nothing really moved, so there is nothing to ask about.
 */
const getSuccessionMoves = keepByMoves((state: FinanceState): Set<string> => {
  const ids = new Set<string>();
  if (!state.cofrinhos?.some((c) => c.sourceAliases?.length)) return ids;
  const resolve = createCofrinhoResolver(state.cofrinhos);
  const moves = getCofrinhoMoves(state).flatMap(({ tx, movement }) => {
    const id = tx.reserveUse ? undefined : resolve(movement.rawName)?.id;
    return id ? [{ tx, id, flow: movement.flow, name: normalizeText(movement.rawName) }] : [];
  });
  const byDay = groupBy(moves, (m) => m.tx.date.slice(0, 10));
  for (const out of moves.filter((m) => m.flow < 0)) {
    const into = byDay
      .get(out.tx.date.slice(0, 10))!
      .find((m) => m.flow === -out.flow && m.id === out.id && m.name !== out.name && !ids.has(m.tx.id));
    if (into) ids.add(out.tx.id).add(into.tx.id);
  }
  return ids;
});

/** Withdrawals from cofrinhos of other people, by transaction id. */
const getThirdPartyWithdrawals = keepByMoves((state: FinanceState): Map<string, Transaction> => {
  const resolve = createCofrinhoResolver(state.cofrinhos);
  const replaced = getSuccessionMoves(state);
  return new Map(
    getCofrinhoMoves(state).flatMap(({ tx, movement }) => {
      const isTheirs = !replaced.has(tx.id) && movement.flow < 0 && resolve(movement.rawName)?.excludeFromTotals;
      return isTheirs ? [[tx.id, tx] as const] : [];
    })
  );
});

const shareDeposits = createSharer<ReadonlyMap<string, string>>(isSameMap);

/** Deposits into cofrinhos of other people: transaction id -> owner. */
export const getThirdPartyDeposits = keepByMoves((state: FinanceState): ReadonlyMap<string, string> => {
  const deposits = new Map<string, string>();
  if (!state.cofrinhos?.some((c) => c.excludeFromTotals)) return deposits;
  const resolve = createCofrinhoResolver(state.cofrinhos);
  const replaced = getSuccessionMoves(state);
  for (const { tx, movement } of getCofrinhoMoves(state)) {
    const cofrinho = movement.flow > 0 && !replaced.has(tx.id) ? resolve(movement.rawName) : null;
    if (cofrinho?.excludeFromTotals) deposits.set(tx.id, getCofrinhoOwner(cofrinho));
  }
  return shareDeposits(deposits);
});

/** Transactions the app cannot settle without an answer from the user. */
export const getPendingTransactions = (state: FinanceState): Transaction[] =>
  pickPending(state, getCoverSuggestions(state), getThirdPartyDeposits(state));

const pickPending = createPicker(
  (_state: FinanceState, covers: ReadonlyMap<string, CoverSuggestion>, deposits: ReadonlyMap<string, string>) => (tx) =>
    tx.review || covers.has(tx.id) || (deposits.has(tx.id) && !tx.reserveUse)
);

export function isThirdPartyWithdrawal(state: FinanceState, id: string): boolean {
  return getThirdPartyWithdrawals(state).has(id);
}

/** What the user said that someone else paid, in part or not. */
export const getCovered = keepByPick(
  createPicker(() => (tx) => tx.coveredBy),
  (linked): readonly Transaction[] => linked
);

const shareCovered = createSharer<ReadonlyMap<string, number>>(isSameMap);

/** What others paid of each expense. A withdrawal never pays more than it took out. */
export const getCoveredAmounts = keepByState((state: FinanceState): ReadonlyMap<string, number> => {
  const covered = new Map<string, number>();
  const linked = getCovered(state).filter((tx) => tx.type === 'EXPENSE');
  const left = new Map([...getThirdPartyWithdrawals(state)].map(([id, tx]) => [id, round2(tx.amount)]));
  for (const tx of linked) {
    const amount = round2(Math.min(left.get(tx.coveredBy!) ?? 0, tx.amount));
    if (amount <= 0) continue;
    covered.set(tx.id, amount);
    left.set(tx.coveredBy!, round2(left.get(tx.coveredBy!)! - amount));
  }
  return shareCovered(covered);
}, (state) => [state.cofrinhos]);

export interface CoverSuggestion {
  withdrawalId: string;
  amount: number;
  owner: string;
}

/** "Terceiros · Mãe" -> "Mãe"; the cofrinho's name when nobody is named. */
export function getCofrinhoOwner(cofrinho: Pick<CofrinhoSnapshot, 'name' | 'ownerLabel'>): string {
  const owner = cofrinho.ownerLabel?.split('·').pop()?.trim();
  return owner && normalizeText(owner) !== 'terceiros' ? owner : cofrinho.name;
}

/** Who paid part of an expense, from the withdrawal linked to it. */
export function getCoverOwner(state: FinanceState, withdrawalId: string): string {
  const movement = getMovementsById(state).get(withdrawalId);
  const cofrinho = movement && createCofrinhoResolver(state.cofrinhos)(movement.rawName);
  return cofrinho ? getCofrinhoOwner(cofrinho) : 'Outra pessoa';
}

/**
 * Expenses that may have been paid in part by someone else, by transaction id: the largest one
 * of the day money left their cofrinho. Only a suggestion, until the user answers.
 */
export const getCoverSuggestions = keepByState((state: FinanceState): ReadonlyMap<string, CoverSuggestion> => {
  const suggestions = new Map<string, CoverSuggestion>();
  const used = new Set(getCovered(state).map((tx) => tx.coveredBy));
  const bucketMap = getBucketMap(state.buckets);
  for (const [withdrawalId, withdrawal] of getThirdPartyWithdrawals(state)) {
    if (used.has(withdrawalId)) continue;
    const [largest] = getTransactionsByMonth(state)
      .get(withdrawal.date.slice(0, 7))!
      .filter(
        (tx) =>
          tx.date === withdrawal.date &&
          tx.amount >= withdrawal.amount &&
          isReportableTransaction(tx) &&
          isConsumptionExpense(tx, bucketMap)
      )
      .sort((a, b) => b.amount - a.amount);
    if (!largest || largest.coveredBy !== undefined || suggestions.has(largest.id)) continue;
    suggestions.set(largest.id, {
      withdrawalId,
      amount: round2(withdrawal.amount),
      owner: getCoverOwner(state, withdrawalId),
    });
  }
  return shareSuggestions(suggestions);
}, (state) => [state.cofrinhos, state.buckets]);

const shareSuggestions = createSharer<ReadonlyMap<string, CoverSuggestion>>(
  (a, b) => JSON.stringify([...a]) === JSON.stringify([...b])
);

/** INVESTMENT bucket that receives cofrinhos and brokerage movements without a valid bucket. */
function getDefaultInvestmentBucketId(buckets: BudgetBucket[]): string | null {
  return (
    buckets.find((b) => b.id === 'freedom' && b.kind === 'INVESTMENT')?.id ??
    buckets.find((b) => b.kind === 'INVESTMENT')?.id ??
    null
  );
}

/** What the classification reads besides the transactions, for whoever keeps something made from it. */
export const readsClassification = (state: FinanceState) => [
  state.accounts,
  state.buckets,
  state.cofrinhos,
  state.preferences.creditCardReferenceMode,
];
const getClassifiedMonths = keepByState(
  (_state: FinanceState) => new Map<string, readonly ClassifiedTransaction[]>(),
  readsClassification
);

/**
 * Single reading of the month used by every report. Internal, hidden, card payments and
 * cofrinho movements are left out (cofrinhos are added by getMonthlyCofrinhoNetFlow).
 */
export function classifyMonthTransactions(
  state: FinanceState,
  month: string
): readonly ClassifiedTransaction[] {
  return getOrAdd(getClassifiedMonths(state), month, () => {
    const transactions = getEffectiveMonth(state, month);
    const cardIds = getCardAccountIds(state.accounts);
    const cards = [...cardIds].join();
    const refunds = keepRefunds(transactions, [cards], () => transactions.filter((tx) => isRefundOn(tx, cardIds)));
    // The purchase behind a refund may be of any month
    const purchases = refunds.map((tx) => findRefundedPurchase(state, tx));
    const parts = [cards, state.buckets, getCoveredAmounts(state), getThirdPartyDeposits(state), ...purchases];
    return keepClassified(transactions, parts, () =>
      classifyMonth(state, month, new Map(refunds.map((tx, i) => [tx, purchases[i]])))
    );
  });
}

const keepRefunds = createKeeper<Transaction[]>();
const keepClassified = createKeeper<ClassifiedTransaction[]>();

function classifyMonth(
  state: FinanceState,
  month: string,
  purchaseOf: ReadonlyMap<Transaction, Transaction | null>
): ClassifiedTransaction[] {
  const bucketMap = getBucketMap(state.buckets);
  const cardIds = getCardAccountIds(state.accounts);
  const defaultInvestmentId = getDefaultInvestmentBucketId(state.buckets);
  const bucketOfKind = (id: string | null | undefined, kind: BudgetBucket['kind']) =>
    id && bucketMap.get(id)?.kind === kind ? id : null;

  const coveredById = getCoveredAmounts(state);
  const deposits = getThirdPartyDeposits(state);
  const result: ClassifiedTransaction[] = [];
  for (const tx of getMonthTransactions(state, month)) {
    // Money given to someone else for a bill is spending, even if it went through their cofrinho
    const isPaidToThem = tx.reserveUse === 'SPENDING' && deposits.has(tx.id);
    if ((getCofrinhoMovement(tx) && !isPaidToThem) || isCardPaymentCredit(tx, cardIds)) continue;
    const amount = round2(tx.amount);

    if (isInvestmentResgate(tx)) {
      result.push({
        tx,
        kind: 'RESGATE',
        // An EXPENSE marked as RESGATE is a tax or fee that shrinks the redemption.
        amount: tx.type === 'EXPENSE' ? -amount : amount,
        bucketId: bucketOfKind(tx.bucketId, 'INVESTMENT') ?? defaultInvestmentId,
        tagIds: tx.tagIds,
      });
    } else if (isRealIncome(tx)) {
      if (cardIds.has(tx.accountId)) {
        const purchase = purchaseOf.get(tx);
        result.push({
          tx,
          kind: 'REFUND',
          amount,
          bucketId:
            bucketOfKind(tx.bucketId, 'EXPENSE') ?? bucketOfKind(purchase?.bucketId, 'EXPENSE'),
          tagIds: tx.tagIds.length > 0 ? tx.tagIds : (purchase?.tagIds ?? []),
        });
      } else {
        result.push({ tx, kind: 'INCOME', amount, bucketId: null, tagIds: tx.tagIds });
      }
    } else if (isInvestmentAporte(tx, bucketMap)) {
      result.push({
        tx,
        kind: 'APORTE',
        amount,
        bucketId: bucketOfKind(tx.bucketId, 'INVESTMENT') ?? defaultInvestmentId,
        tagIds: tx.tagIds,
      });
    } else if (isConsumptionExpense(tx, bucketMap)) {
      result.push({
        tx,
        kind: 'EXPENSE',
        amount: round2(amount - (coveredById.get(tx.id) ?? 0)),
        bucketId: bucketOfKind(tx.bucketId, 'EXPENSE'),
        tagIds: tx.tagIds,
        ...(coveredById.has(tx.id) ? { covered: coveredById.get(tx.id) } : {}),
      });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 1. Monthly Summary, Net Cofrinho Flow & Estimated Yield
// ---------------------------------------------------------------------------

/** All fields but `savings*` and `thirdParty*` describe own INVESTMENT cofrinhos only. */
export interface MonthlyCofrinhoFlow {
  reserved: number;
  withdrawn: number;
  netFlow: number;
  netAporte: number;
  netResgate: number;
  movementCount: number;
  savingsReserved: number;
  savingsWithdrawn: number;
  savingsNetFlow: number;
  thirdPartyNetFlow: number;
  /** Movements behind `netFlow` and behind `savingsNetFlow`. */
  investedIds: string[];
  savingsIds: string[];
}

/**
 * Net monthly movement (`Reservado - Retirado`) of the cofrinhos, by purpose.
 * Third-party cofrinhos (`excludeFromTotals`) never enter the user's own flows.
 * A cofrinho that is not registered counts as INVESTMENT.
 */
export function getMonthlyCofrinhoNetFlow(
  state: FinanceState,
  month: string
): MonthlyCofrinhoFlow {
  const resolve = createCofrinhoResolver(state.cofrinhos);
  let reserved = 0;
  let withdrawn = 0;
  let movementCount = 0;
  let savingsReserved = 0;
  let savingsWithdrawn = 0;
  let thirdPartyNetFlow = 0;
  const investedIds: string[] = [];
  const savingsIds: string[] = [];

  for (const tx of getMonthTransactions(state, month, { includeInternal: true })) {
    const movement = getCofrinhoMovement(tx);
    if (!movement) continue;
    const cofrinho = resolve(movement.rawName);
    const moneyIn = Math.max(0, movement.flow);
    const moneyOut = Math.max(0, -movement.flow);

    if (cofrinho?.excludeFromTotals) {
      thirdPartyNetFlow += movement.flow;
    } else if (cofrinho?.purpose === 'SAVINGS') {
      savingsReserved += moneyIn;
      savingsWithdrawn += moneyOut;
      savingsIds.push(tx.id);
    } else {
      reserved += moneyIn;
      withdrawn += moneyOut;
      movementCount += 1;
      investedIds.push(tx.id);
    }
  }

  const netFlow = round2(reserved - withdrawn);
  return {
    reserved: round2(reserved),
    withdrawn: round2(withdrawn),
    netFlow,
    netAporte: Math.max(0, netFlow),
    netResgate: round2(Math.max(0, -netFlow)),
    movementCount,
    savingsReserved: round2(savingsReserved),
    savingsWithdrawn: round2(savingsWithdrawn),
    savingsNetFlow: round2(savingsReserved - savingsWithdrawn),
    thirdPartyNetFlow: round2(thirdPartyNetFlow),
    investedIds,
    savingsIds,
  };
}

/**
 * Daily CDI factor for a month. The Central Bank publishes the running month as a partial
 * figure. The whole series is replaced on each sync, so a month is known to be complete when a
 * later one exists or when it was read after its end. The last point is not trusted otherwise:
 * the latest complete month stands in for it, and for any month without data.
 */
function createDailyCdi(benchmarks: BenchmarkPoint[]): (month: string) => number {
  const known = benchmarks
    .filter((b) => Number.isFinite(b.cdiMonthly) && b.cdiMonthly > 0)
    .sort((a, b) => b.month.localeCompare(a.month));
  const complete = known.filter((b, i) => i > 0 || b.isComplete);
  const byMonth = groupBy(complete, (b) => b.month);
  return (month) => {
    const point = byMonth.get(month)?.[0] ?? complete[0] ?? known[0];
    if (!point) return 0;
    const days = getBusinessDays(point.month).length;
    return Math.pow(1 + point.cdiMonthly / 100, 1 / days) - 1;
  };
}

export interface CofrinhoIncomeYieldItem {
  cofrinhoId: string;
  purpose: CofrinhoPurpose;
  /** Estimated net yield of the month, in cents precision. */
  amount: number;
}

/** Movements of a cofrinho from the oldest, with what is asked of them day after day. */
interface CofrinhoHistory {
  snap: CofrinhoSnapshot;
  own: CofrinhoFlow[];
  /** What the first `n` movements add up to. */
  sums: number[];
  /** Each deposit, with what all of them add up to until it. */
  deposits: { date: string; end: number }[];
  /** After the first `n` movements: how many deposits there were, and how much of them was taken out. */
  lots: { count: number; taken: number }[];
}

type CofrinhoFlow = { date: string; flow: number };
const sortFlows = (flows: CofrinhoFlow[]) => flows.sort((a, b) => a.date.localeCompare(b.date));

function createHistory(snap: CofrinhoSnapshot, own: CofrinhoFlow[]): CofrinhoHistory {
  const sums = [0];
  for (const { flow } of own) sums.push(sums[sums.length - 1] + flow);
  const deposits: CofrinhoHistory['deposits'] = [];
  const lots: CofrinhoHistory['lots'] = [{ count: 0, taken: 0 }];
  if (own.length > 0) {
    // What the movements do not explain, yield or older deposits, is at least as old as the first of them
    const known = snap.lastUpdatedDate ? countUntil(own, snap.lastUpdatedDate.slice(0, 10)) : own.length;
    const rest = snap.currentBalance - sums[known];
    if (rest > 0) deposits.push({ date: own[0].date, end: rest });
    lots[0].count = deposits.length;
  }
  let taken = 0;
  for (const { date, flow } of own) {
    const total = deposits[deposits.length - 1]?.end ?? 0;
    if (flow > 0) deposits.push({ date, end: total + flow });
    // The oldest money leaves first, as the banks count it
    else taken = Math.min(total, taken - flow);
    lots.push({ count: deposits.length, taken });
  }
  // More left than the balance holds: money went out without a record, and the oldest goes first
  const until = snap.lastUpdatedDate ? countUntil(own, snap.lastUpdatedDate.slice(0, 10)) : own.length;
  const endOf = (lot: CofrinhoHistory['lots'][number]) => deposits[lot.count - 1]?.end ?? 0;
  const excess = endOf(lots[until]) - lots[until].taken - snap.currentBalance;
  if (excess > 0.005) for (const lot of lots) lot.taken = Math.min(endOf(lot), lot.taken + excess);
  return { snap, own, sums, deposits, lots };
}

interface CofrinhoTax {
  ratePercent: number;
  /** When the next deposit pays less, and what the whole pays then. Null when all pay the least. */
  nextRatePercent: number | null;
  daysToNext: number | null;
}

/** Income tax on what is in the cofrinho: each deposit pays by its own age. */
function getCofrinhoTax({ own, deposits, lots }: CofrinhoHistory, day: string): CofrinhoTax {
  const { count, taken } = lots[countUntil(own, day)];
  const left: { days: number; amount: number }[] = [];
  for (let i = countStart(deposits, (d) => d.end <= taken); i < count; i += 1) {
    const from = Math.max(taken, deposits[i - 1]?.end ?? 0);
    left.push({ days: computeCalendarDaysBetween(deposits[i].date, day), amount: deposits[i].end - from });
  }
  if (left.length === 0) left.push({ days: 0, amount: 1 });
  const total = left.reduce((sum, lot) => sum + lot.amount, 0);
  const getRate = (later: number) =>
    left.reduce((sum, lot) => sum + lot.amount * getRegressiveIrInfo(lot.days + later).currentRatePercent, 0) / total;
  const waits = left.flatMap((lot) => getRegressiveIrInfo(lot.days).daysToNextTier ?? []);
  const daysToNext = waits.length > 0 ? waits.reduce((a, b) => Math.min(a, b)) : null;
  return { ratePercent: getRate(0), nextRatePercent: daysToNext === null ? null : getRate(daysToNext), daysToNext };
}

const countBefore = (own: CofrinhoFlow[], day: string) => countStart(own, (m) => m.date < day);
const countUntil = (own: CofrinhoFlow[], day: string) => countStart(own, (m) => m.date <= day);

/** The history of a cofrinho run again, day by day, ending in the balance the bank reports. */
interface YieldReplay {
  /** What the bank paid, against what the rate says. */
  scale: number;
  /** What it had already yielded when each month began. */
  before: Map<string, number>;
  /** And on the day of the balance. */
  total: number;
}
interface CofrinhoYields {
  histories: CofrinhoHistory[];
  dailyCdi: (month: string) => number;
  /** By cofrinho and day of its balance. */
  replays: Map<string, { value: YieldReplay | null }>;
}

const getCofrinhoYields = keepByMoves(
  (state): CofrinhoYields => {
    const resolve = createCofrinhoResolver(state.cofrinhos);
    const movements = new Map<string, CofrinhoFlow[]>();
    for (const { tx, movement } of getCofrinhoMoves(state)) {
      const cofrinho = resolve(movement.rawName);
      if (!cofrinho) continue;
      getOrAdd(movements, cofrinho.id, () => []).push({ date: tx.date.slice(0, 10), flow: movement.flow });
    }
    return {
      histories: (state.cofrinhos ?? []).map((snap) =>
        createHistory(
          snap,
          sortFlows(movements.get(snap.id) ?? [])
        )
      ),
      dailyCdi: createDailyCdi(state.benchmarks),
      replays: new Map(),
    };
  },
  (state) => [state.benchmarks]
);

/** Cofrinhos of the user whose yield counts as income. */
const countsAsIncome = (snap: CofrinhoSnapshot) => Boolean(snap.countYieldAsIncome && !snap.excludeFromTotals);

/** Net factor of one business day, after the tax due by the age of each deposit. */
function getDailyNetRate(yields: CofrinhoYields, month: string, history: CofrinhoHistory, lastDay: string): number {
  const { ratePercent } = getCofrinhoTax(history, lastDay);
  return yields.dailyCdi(month) * (getCdiPercent(history.snap) / 100) * (1 - ratePercent / 100);
}

/**
 * Runs the whole history again when it is known since the first deposit, with the yield that joins
 * the balance along the way: after some years it is much of it, and withdrawals take it too. The
 * rate is adjusted until the end is the balance of the bank. Null when it would take a very
 * different rate, a sign that part of the history is missing.
 */
function replayYield(yields: CofrinhoYields, history: CofrinhoHistory, balanceDate: string): YieldReplay | null {
  const { snap, own, sums } = history;
  const known = countUntil(own, balanceDate);
  if (known === 0 || own[0].flow <= 0) return null;
  const real = round2(snap.currentBalance - sums[known]);

  const months: { month: string; rate: number; sums: number[] }[] = [];
  const end = balanceDate.slice(0, 7);
  for (let month = own[0].date.slice(0, 7); month <= end; month = shiftMonth(month, 1)) {
    const lastDay = month === end ? balanceDate : `${month}-${getDaysInMonth(month)}`;
    const days = getBusinessDays(month).filter((day) => day <= lastDay);
    months.push({ month, rate: getDailyNetRate(yields, month, history, lastDay), sums: days.map((day) => sums[countBefore(own, day)]) });
  }
  const run = (scale: number, before?: Map<string, number>) => {
    let total = 0;
    for (const m of months) {
      before?.set(m.month, total);
      for (const sum of m.sums) total += Math.max(0, sum + total) * m.rate * scale;
    }
    return total;
  };

  let scale = 1;
  if (run(1) < 1) {
    if (Math.abs(real) > 1) return null;
  } else {
    let [low, high] = [0.3, 3];
    if (real < run(low) || real > run(high)) return null;
    for (let step = 0; step < 30; step += 1) {
      scale = (low + high) / 2;
      if (run(scale) < real) low = scale;
      else high = scale;
    }
  }
  const before = new Map<string, number>();
  return { scale, total: run(scale, before), before };
}

/** Estimated net yield, per cofrinho, of those whose yield counts as income or of the chosen ones. */
export function getCofrinhoIncomeYieldItems(
  state: FinanceState,
  month: string,
  today: string = todayIso(),
  isChosen: (snap: CofrinhoSnapshot) => boolean = countsAsIncome
): CofrinhoIncomeYieldItem[] {
  const thisMonth = today.slice(0, 7);
  const yields = getCofrinhoYields(state);
  if (month > thisMonth || yields.dailyCdi(month) <= 0) return [];
  const lastDay = month === thisMonth ? today : `${month}-${getDaysInMonth(month)}`;

  return yields.histories.filter(({ snap }) => isChosen(snap)).map((history) => {
    const { snap, own, sums } = history;
    const balanceDate = snap.lastUpdatedDate?.slice(0, 10) || today;
    const { value: replay } = getOrAdd(yields.replays, `${snap.id}|${balanceDate}`, () => ({
      value: replayYield(yields, history, balanceDate),
    }));
    const known = countUntil(own, balanceDate);
    const balances = new Map<number, number>();
    const start = replay ? (replay.before.get(month) ?? (month > balanceDate.slice(0, 7) ? replay.total : 0)) : 0;
    let yielded = start;
    const balanceBefore = (day: string) => {
      const count = countBefore(own, day);
      if (replay) return sums[count] + yielded;
      // currentBalance is known at balanceDate: undo what came later in time, redo what came after it.
      return getOrAdd(balances, count, () =>
        count <= known
          ? own.slice(count, known).reduce((balance, m) => balance - m.flow, snap.currentBalance)
          : own.slice(known, count).reduce((balance, m) => balance + m.flow, snap.currentBalance)
      );
    };
    const rate = getDailyNetRate(yields, month, history, lastDay) * (replay?.scale ?? 1);
    for (const day of getBusinessDays(month)) {
      if (day <= lastDay) yielded += Math.max(0, balanceBefore(day)) * rate;
    }
    return {
      cofrinhoId: snap.id,
      purpose: snap.purpose ?? 'INVESTMENT',
      amount: round2(yielded - start),
    };
  });
}

/**
 * What the cofrinhos should still yield in a month after today, with today's balance and the
 * latest CDI. Never part of the totals: nothing of it has happened.
 */
export function getCofrinhoYieldForecast(
  state: FinanceState,
  month: string,
  today: string = todayIso()
): CofrinhoIncomeYieldItem[] {
  const yields = getCofrinhoYields(state);
  if (month < today.slice(0, 7) || yields.dailyCdi(month) <= 0) return [];
  const days = getBusinessDays(month).filter((day) => day > today).length;
  return yields.histories.filter(({ snap }) => countsAsIncome(snap)).map((history) => {
    const { snap, own } = history;
    const balanceDate = snap.lastUpdatedDate?.slice(0, 10) || today;
    const balance = own.reduce((sum, m) => (m.date > balanceDate ? sum + m.flow : sum), snap.currentBalance);
    const lastDay = `${month}-${getDaysInMonth(month)}`;
    return {
      cofrinhoId: snap.id,
      purpose: snap.purpose ?? 'INVESTMENT',
      amount: round2(Math.max(0, balance) * days * getDailyNetRate(yields, month, history, lastDay)),
    };
  });
}

/** Estimated net yield that counts as income in the month. Zero without cofrinhos or CDI data. */
export function getCofrinhoIncomeYield(
  state: FinanceState,
  month: string,
  today: string = todayIso()
): number {
  return round2(
    getCofrinhoIncomeYieldItems(state, month, today).reduce((sum, item) => sum + item.amount, 0)
  );
}

/** Cofrinho flows of the month with the income yield added to where the money stayed. */
function getCofrinhoTotals(state: FinanceState, month: string, today: string) {
  const flow = getMonthlyCofrinhoNetFlow(state, month);
  let investmentYield = 0;
  let savingsYield = 0;
  for (const item of getCofrinhoIncomeYieldItems(state, month, today)) {
    if (item.purpose === 'SAVINGS') savingsYield += item.amount;
    else investmentYield += item.amount;
  }
  return {
    flow,
    yieldIncome: round2(investmentYield + savingsYield),
    invested: round2(flow.netFlow + investmentYield),
    saved: round2(flow.savingsNetFlow + savingsYield),
  };
}

/**
 * What the screens call "Guardado" and "Investido". Every own cofrinho is money saved, whatever
 * goal it counts for: it can be taken out at any time. Shares, funds, bonds and CDBs are invested.
 * The goals in Orçamento follow the purpose of each cofrinho instead.
 */
export function splitPutAside(
  s: Pick<MonthlySummary, 'guardado' | 'investCofrinhos' | 'investimentos'>
): { saved: number; invested: number } {
  return {
    saved: round2(s.guardado + s.investCofrinhos),
    invested: round2(s.investimentos - s.investCofrinhos),
  };
}

export interface IncomePart {
  id: 'SALARY' | 'THIRTEENTH' | 'FGTS' | 'COFRINHO_YIELD' | 'OTHER';
  label: string;
  amount: number;
  /** True when the app computed the value instead of reading it from an institution. */
  estimated: boolean;
  transactionIds: string[];
}

export interface MonthlySummary {
  month: string;
  receitas: number;
  despesas: number;
  investimentos: number;
  resultado: number;
  depoisDeInvestir: number;
  liberdadeFinanceira: number;
  metas: number;
  aportesBrutos: number;
  resgates: number;
  /** Movements only, without yield. */
  cofrinhosNetFlow: number;
  cofrinhosAporteLiquido: number;
  /** Gross aportes outside the "goals" bucket. See `investBolsa` for the net value. */
  bolsaAportes: number;
  /** Signed parts: investCofrinhos + investBolsa + investMetas === investimentos. */
  investCofrinhos: number;
  investBolsa: number;
  investMetas: number;
  /** Refunds on credit cards, already subtracted from `despesas`. */
  estornosCartao: number;
  transactionCount: number;
  /** Net money moved to own SAVINGS cofrinhos, plus their estimated yield. Can be negative. */
  guardado: number;
  /**
   * Estimated net yield included in `receitas`, and in `guardado` (SAVINGS) or
   * `investimentos` (INVESTMENT), so it never changes the leftover.
   */
  cofrinhosYieldIncome: number;
  /** Parts of `receitas`; they always add up to it. */
  incomeParts: IncomePart[];
  /** Transactions still waiting for the user's answer in this month. */
  reviewCount: number;
  reviewAmount: number;
}

const INCOME_PART_LABELS: Record<IncomePart['id'], string> = {
  SALARY: 'Salário',
  THIRTEENTH: '13º salário',
  FGTS: 'FGTS',
  COFRINHO_YIELD: 'Rendimento dos cofrinhos',
  OTHER: 'Outras entradas',
};

/** Tells which part of the income a transaction with these tags belongs to. */
export function createIncomePartResolver(
  tags: Tag[]
): (tagIds: string[]) => Exclude<IncomePart['id'], 'COFRINHO_YIELD'> {
  const idsFor = (id: string, names: string[]) =>
    new Set([
      id,
      ...tags
        .filter((t) => names.includes(normalizeText(t.name).replace(/[ºª°]/g, 'o')))
        .map((t) => t.id),
    ]);
  const salary = idsFor('tag-salario', ['salario']);
  const thirteenth = idsFor('tag-decimo-terceiro', [
    '13o salario',
    '13 salario',
    'decimo terceiro',
    'decimo terceiro salario',
  ]);
  const fgts = idsFor('tag-fgts', ['fgts']);
  return (tagIds) => {
    if (tagIds.some((id) => thirteenth.has(id))) return 'THIRTEENTH';
    if (tagIds.some((id) => fgts.has(id))) return 'FGTS';
    if (tagIds.some((id) => salary.has(id))) return 'SALARY';
    return 'OTHER';
  };
}

const getSummaries = keepByState(
  (_state: FinanceState) => new Map<string, MonthlySummary>(),
  (state) => [...readsClassification(state), state.tags, state.benchmarks]
);

export function getMonthlySummary(
  state: FinanceState,
  month: string,
  today: string = todayIso()
): MonthlySummary {
  return getOrAdd(getSummaries(state), `${month}|${today}`, () => {
    const parts = [month, today, getCofrinhoYields(state), classifyMonthTransactions(state, month), state.buckets, state.tags];
    return keepSummary(getEffectiveMonth(state, month), parts, () => summarizeMonth(state, month, today));
  });
}
const keepSummary = createKeeper<MonthlySummary>();

function summarizeMonth(state: FinanceState, month: string, today: string): MonthlySummary {
  const cofrinhos = getCofrinhoTotals(state, month, today);
  const getIncomePart = createIncomePartResolver(state.tags);
  const parts = new Map<IncomePart['id'], IncomePart>();
  const addIncome = (id: IncomePart['id'], amount: number, txId?: string) => {
    const part = parts.get(id) ?? {
      id,
      label: INCOME_PART_LABELS[id],
      amount: 0,
      estimated: id === 'COFRINHO_YIELD',
      transactionIds: [],
    };
    part.amount = round2(part.amount + amount);
    if (txId) part.transactionIds.push(txId);
    parts.set(id, part);
  };

  let despesas = 0;
  let estornosCartao = 0;
  let aportesBrutos = 0;
  let resgates = 0;
  let bolsaAportes = 0;
  let investBolsa = 0;
  let investMetas = 0;

  for (const { tx, kind, amount, bucketId } of classifyMonthTransactions(state, month)) {
    if (kind === 'INCOME') {
      addIncome(getIncomePart(tx.tagIds), amount, tx.id);
    } else if (kind === 'EXPENSE') {
      despesas += amount;
    } else if (kind === 'REFUND') {
      despesas -= amount;
      estornosCartao += amount;
    } else {
      const signed = kind === 'APORTE' ? amount : -amount;
      if (kind === 'APORTE') aportesBrutos += amount;
      else resgates += amount;
      if (bucketId === 'goals') {
        investMetas += signed;
      } else {
        investBolsa += signed;
        if (kind === 'APORTE') bolsaAportes += amount;
      }
    }
  }

  if (cofrinhos.yieldIncome > 0) addIncome('COFRINHO_YIELD', cofrinhos.yieldIncome);
  if (cofrinhos.invested > 0) aportesBrutos += cofrinhos.invested;
  else resgates -= cofrinhos.invested;

  const order: IncomePart['id'][] = ['SALARY', 'THIRTEENTH', 'FGTS', 'OTHER', 'COFRINHO_YIELD'];
  const incomeParts = order
    .map((id) => parts.get(id))
    .filter((part): part is IncomePart => part !== undefined && part.amount !== 0);

  const receitas = round2(incomeParts.reduce((sum, part) => sum + part.amount, 0));
  despesas = round2(despesas);
  aportesBrutos = round2(aportesBrutos);
  resgates = round2(resgates);
  investBolsa = round2(investBolsa);
  investMetas = round2(investMetas);

  // Cofrinhos follow the same bucket the Budget page credits them to.
  const cofrinhosInGoals = getDefaultInvestmentBucketId(state.buckets) === 'goals';
  const metas = round2(investMetas + (cofrinhosInGoals ? cofrinhos.invested : 0));
  const liberdadeFinanceira = round2(investBolsa + (cofrinhosInGoals ? 0 : cofrinhos.invested));

  const investimentos = round2(cofrinhos.invested + investBolsa + investMetas);
  const guardado = cofrinhos.saved;
  const resultado = round2(receitas - despesas);
  const depoisDeInvestir = round2(resultado - investimentos - guardado);

  const underReview = getMonthTransactions(state, month, {
    includeInternal: true,
    includeHidden: true,
  }).filter((tx) => tx.review);

  return {
    month,
    receitas,
    despesas,
    investimentos,
    resultado,
    depoisDeInvestir,
    liberdadeFinanceira,
    metas,
    aportesBrutos,
    resgates,
    cofrinhosNetFlow: cofrinhos.flow.netFlow,
    cofrinhosAporteLiquido: Math.max(0, cofrinhos.invested),
    bolsaAportes: round2(bolsaAportes),
    investCofrinhos: cofrinhos.invested,
    investBolsa,
    investMetas,
    estornosCartao: round2(estornosCartao),
    transactionCount: getMonthTransactions(state, month).length,
    guardado,
    cofrinhosYieldIncome: cofrinhos.yieldIncome,
    incomeParts,
    reviewCount: underReview.length,
    reviewAmount: round2(underReview.reduce((sum, tx) => sum + Math.abs(tx.amount), 0)),
  };
}

// ---------------------------------------------------------------------------
// 2. Daily Outflows Calendar ("Saídas por dia")
// ---------------------------------------------------------------------------

export interface DailyOutflowCell {
  day: number;
  date: string; // YYYY-MM-DD
  expenseTotal: number;
  investmentTotal: number;
  totalOutflow: number;
  transactionCount: number;
  transactionIds: string[];
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface DailyOutflowsCalendar {
  month: string;
  daysInMonth: number;
  firstDayOfWeek: number; // 0 = Sun .. 6 = Sat
  days: DailyOutflowCell[];
  daysWithExpenses: number;
  daysWithInvestments: number;
  daysWithContribution: number;
  daysWithoutOutflow: number;
  avgPerDay: number;
  totalOutflows: number;
  biggestDay: {
    day: number;
    date: string;
    amount: number;
    expenseTotal: number;
    investmentTotal: number;
  } | null;
}

export function getDailyOutflowsCalendar(
  state: FinanceState,
  month: string
): DailyOutflowsCalendar {
  const { year, monthIndex } = parseMonth(month);
  const daysInMonth = getDaysInMonth(month);
  const firstDayOfWeek = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();

  const days: DailyOutflowCell[] = Array.from({ length: daysInMonth }, (_, idx) => {
    const day = idx + 1;
    return {
      day,
      date: `${month}-${String(day).padStart(2, '0')}`,
      expenseTotal: 0,
      investmentTotal: 0,
      totalOutflow: 0,
      transactionCount: 0,
      transactionIds: [],
      intensity: 0,
    };
  });

  for (const { tx, kind, amount } of classifyMonthTransactions(state, month)) {
    if (kind === 'INCOME' || kind === 'RESGATE') continue;
    const rawDay = Number(tx.date.slice(8, 10)) || 1;
    const clampedDay = Math.max(1, Math.min(daysInMonth, rawDay));
    const cell = days[clampedDay - 1];

    if (kind === 'APORTE') {
      cell.investmentTotal = round2(cell.investmentTotal + amount);
    } else {
      // A card refund lowers the day it lands on, which can become negative
      cell.expenseTotal = round2(cell.expenseTotal + (kind === 'REFUND' ? -amount : amount));
    }

    cell.totalOutflow = round2(cell.expenseTotal + cell.investmentTotal);
    cell.transactionCount += 1;
    cell.transactionIds.push(tx.id);
  }

  let maxOutflow = 0;
  let totalOutflows = 0;
  let daysWithExpenses = 0;
  let daysWithInvestments = 0;
  let daysWithoutOutflow = 0;
  let biggestDay: DailyOutflowsCalendar['biggestDay'] = null;

  for (const cell of days) {
    totalOutflows += cell.totalOutflow;
    if (cell.expenseTotal > 0) daysWithExpenses += 1;
    if (cell.investmentTotal > 0) daysWithInvestments += 1;
    if (cell.totalOutflow <= 0) daysWithoutOutflow += 1;

    if (cell.totalOutflow > maxOutflow) {
      maxOutflow = cell.totalOutflow;
      biggestDay = {
        day: cell.day,
        date: cell.date,
        amount: cell.totalOutflow,
        expenseTotal: cell.expenseTotal,
        investmentTotal: cell.investmentTotal,
      };
    }
  }

  for (const cell of days) {
    if (cell.totalOutflow <= 0 || maxOutflow <= 0) {
      cell.intensity = 0;
    } else {
      const ratio = cell.totalOutflow / maxOutflow;
      if (ratio >= 0.75) cell.intensity = 4;
      else if (ratio >= 0.45) cell.intensity = 3;
      else if (ratio >= 0.2) cell.intensity = 2;
      else cell.intensity = 1;
    }
  }

  totalOutflows = round2(totalOutflows);
  const avgPerDay = daysInMonth > 0 ? round2(totalOutflows / daysInMonth) : 0;

  return {
    month,
    daysInMonth,
    firstDayOfWeek,
    days,
    daysWithExpenses,
    daysWithInvestments,
    daysWithContribution: daysWithInvestments,
    daysWithoutOutflow,
    avgPerDay,
    totalOutflows,
    biggestDay,
  };
}

// ---------------------------------------------------------------------------
// 3. Tag Breakdown ("Por tags")
// ---------------------------------------------------------------------------

export interface TagBreakdownRow {
  tagId: string | null;
  name: string;
  color: string;
  amount: number;
  percentage: number;
  count: number;
  transactionIds: string[];
  isUntagged: boolean;
}

export interface TagBreakdownResult {
  month: string;
  mode: 'EXPENSE' | 'INCOME';
  total: number;
  rows: TagBreakdownRow[];
  untaggedCount: number;
  untaggedAmount: number;
  untaggedIds: string[];
}

export function getTagBreakdown(
  state: FinanceState,
  month: string,
  mode: 'EXPENSE' | 'INCOME'
): TagBreakdownResult {
  const tagMap = new Map(state.tags.map((t) => [t.id, t]));
  const items = classifyMonthTransactions(state, month)
    .filter(({ kind }) =>
      mode === 'INCOME' ? kind === 'INCOME' : kind === 'EXPENSE' || kind === 'REFUND'
    )
    .map(({ tx, kind, amount, tagIds }) => ({
      id: tx.id,
      tagIds,
      amount: kind === 'REFUND' ? -amount : amount,
    }));

  const total = round2(items.reduce((sum, item) => sum + item.amount, 0));
  const grouped = new Map<string, { amount: number; ids: string[] }>();
  const untaggedIds: string[] = [];
  let untaggedAmount = 0;

  for (const tx of items) {
    const validTagIds = tx.tagIds.filter((id) => tagMap.has(id));
    if (validTagIds.length === 0) {
      untaggedAmount += tx.amount;
      untaggedIds.push(tx.id);
      continue;
    }

    // Distribute evenly if a transaction carries multiple tags so rows sum cleanly to 100%
    const share = tx.amount / validTagIds.length;
    for (const tagId of validTagIds) {
      const existing = grouped.get(tagId) ?? { amount: 0, ids: [] };
      existing.amount += share;
      existing.ids.push(tx.id);
      grouped.set(tagId, existing);
    }
  }

  const taggedRows: TagBreakdownRow[] = Array.from(grouped.entries())
    .map(([tagId, data]) => {
      const tag = tagMap.get(tagId)!;
      const amount = round2(data.amount);
      return {
        tagId,
        name: tag.name,
        color: tag.color,
        amount,
        percentage: total > 0 ? round2((amount / total) * 100) : 0,
        count: data.ids.length,
        transactionIds: data.ids,
        isUntagged: false,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // Cents lost when an amount is split between tags go to the largest of them
  untaggedAmount = round2(untaggedAmount);
  const lost = round2(total - untaggedAmount - taggedRows.reduce((sum, row) => sum + row.amount, 0));
  if (lost !== 0 && taggedRows.length > 0) {
    const [largest] = taggedRows;
    largest.amount = round2(largest.amount + lost);
    largest.percentage = total > 0 ? round2((largest.amount / total) * 100) : 0;
  }
  const rows = [...taggedRows];
  if (untaggedIds.length > 0) {
    rows.push({
      tagId: null,
      name: 'Sem Tags',
      color: '#6B7280',
      amount: untaggedAmount,
      percentage: total > 0 ? round2((untaggedAmount / total) * 100) : 0,
      count: untaggedIds.length,
      transactionIds: untaggedIds,
      isUntagged: true,
    });
  }

  return {
    month,
    mode,
    total,
    rows,
    untaggedCount: untaggedIds.length,
    untaggedAmount,
    untaggedIds,
  };
}

// ---------------------------------------------------------------------------
// 4. Financial History ("Histórico Financeiro")
// ---------------------------------------------------------------------------

export interface FinancialHistoryPoint {
  month: string;
  label: string;
  shortLabel: string;
  income: number;
  expense: number;
  /** Net and signed: negative when redemptions exceed what was invested. */
  investments: number;
  /** Net money moved to SAVINGS cofrinhos; can be negative. */
  guardado: number;
  result: number;
}

export function getFinancialHistory(
  state: FinanceState,
  endMonth: string,
  range: '3M' | '6M' | '1A'
): FinancialHistoryPoint[] {
  const count = range === '3M' ? 3 : range === '6M' ? 6 : 12;
  const points: FinancialHistoryPoint[] = [];

  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const month = shiftMonth(endMonth, offset);
    const summary = getMonthlySummary(state, month);
    const { monthIndex } = parseMonth(month);
    points.push({
      month,
      label: getMonthShortLabel(month),
      shortLabel: PT_MONTHS_SHORT[monthIndex],
      income: summary.receitas,
      expense: summary.despesas,
      investments: summary.investimentos,
      guardado: summary.guardado,
      result: summary.resultado,
    });
  }

  return points;
}

// ---------------------------------------------------------------------------
// 5. Budget Buckets Progress ("Orçamento / Baldes de Metas")
// ---------------------------------------------------------------------------

export interface BucketProgressItem {
  bucket: BudgetBucket;
  targetAmount: number;
  actualAmount: number;
  grossAportes: number;
  resgates: number;
  cofrinhosNetFlow: number;
  bolsaNetFlow: number;
  usagePercent: number;
  remaining: number;
  excess: number;
  exceeded: boolean;
  goalReached: boolean;
  transactionCount: number;
  transactionIds: string[];
}

export interface BucketProgressResult {
  month: string;
  referenceIncome: number;
  actualIncome: number;
  salaryIncome: number;
  extraIncome: number;
  baseIncome: number;
  incomeDelta: number;
  /** Only for targets and usage percentages (see getBudgetBase). Never money received. */
  effectiveIncome: number;
  buckets: BucketProgressItem[];
  uncategorizedTransactions: Transaction[];
  uncategorizedTotal: number;
  /** Card refunds without a matching purchase; subtracted from totalExpenseActual. */
  unassignedRefunds: number;
  totalExpenseTarget: number;
  totalExpenseActual: number;
  expenseUsagePercent: number;
  totalInvestmentTarget: number;
  totalInvestmentActual: number;
  totalAportesBrutos: number;
  totalResgates: number;
  /** Same value as MonthlySummary.guardado. */
  guardado: number;
  /** Always actualIncome - expenses - invested - guardado, by the day of each purchase. */
  remainingBalance: number;
}

/**
 * Income the budget targets are measured against. The estimated cofrinho yield does not
 * count: early in a month it can be the only income, and targets would shrink to cents.
 * - open or future month: the larger of the reference income and what already came in;
 * - closed month: what came in, or the reference income if nothing did.
 */
export function getBudgetBase(
  state: FinanceState,
  summary: Pick<MonthlySummary, 'month' | 'receitas' | 'cofrinhosYieldIncome'>,
  today: string = todayIso()
): number {
  const reference = round2(Math.max(0, state.preferences.referenceMonthlyIncome));
  const received = round2(summary.receitas - summary.cofrinhosYieldIncome);
  const isClosed = summary.month < today.slice(0, 7);
  if (isClosed) return received > 0 ? received : reference;
  return Math.max(reference, received);
}

export function getBucketProgress(
  state: FinanceState,
  month: string,
  today: string = todayIso()
): BucketProgressResult {
  const summary = getMonthlySummary(state, month, today);
  const items = classifyMonthTransactions(state, month);
  const actualIncome = summary.receitas;

  const salaryIncome = summary.incomeParts.find((part) => part.id === 'SALARY')?.amount ?? 0;
  const extraIncome = round2(Math.max(0, actualIncome - salaryIncome));

  const baseIncome = round2(Math.max(0, state.preferences.referenceMonthlyIncome));
  const referenceIncome = baseIncome > 0 ? baseIncome : actualIncome;
  const effectiveIncome = getBudgetBase(state, summary, today);
  const incomeDelta = baseIncome > 0 ? round2(actualIncome - baseIncome) : 0;

  const defaultInvestmentId = getDefaultInvestmentBucketId(state.buckets);

  const bucketItems: BucketProgressItem[] = state.buckets.map((bucket) => {
    const targetAmount =
      state.preferences.budgetMode === 'AMOUNT' && typeof bucket.targetAmount === 'number'
        ? round2(bucket.targetAmount)
        : round2((effectiveIncome * bucket.targetPercent) / 100);

    let actualAmount = 0;
    let grossAportes = 0;
    let resgates = 0;
    const transactionIds: string[] = [];

    for (const { tx, kind, amount, bucketId } of items) {
      if (bucketId !== bucket.id) continue;
      if (kind === 'RESGATE') {
        resgates += amount;
        actualAmount -= amount;
      } else if (kind === 'APORTE') {
        grossAportes += amount;
        actualAmount += amount;
      } else {
        actualAmount += kind === 'REFUND' ? -amount : amount;
      }
      transactionIds.push(tx.id);
    }

    const bolsaNetFlow = round2(actualAmount);
    const cofrinhosNetFlow = bucket.id === defaultInvestmentId ? summary.investCofrinhos : 0;
    if (cofrinhosNetFlow > 0) grossAportes += cofrinhosNetFlow;
    else resgates -= cofrinhosNetFlow;

    actualAmount = round2(actualAmount + cofrinhosNetFlow);
    grossAportes = round2(grossAportes);
    resgates = round2(resgates);

    const usagePercent =
      targetAmount > 0 ? round2((Math.max(0, actualAmount) / targetAmount) * 100) : 0;
    const remaining = round2(targetAmount - actualAmount);
    const excess = actualAmount > targetAmount ? round2(actualAmount - targetAmount) : 0;
    const exceeded = bucket.kind === 'EXPENSE' && targetAmount > 0 && actualAmount > targetAmount;
    const goalReached =
      bucket.kind === 'INVESTMENT' && targetAmount > 0 && actualAmount >= targetAmount;

    return {
      bucket,
      targetAmount,
      actualAmount,
      grossAportes,
      resgates,
      cofrinhosNetFlow,
      bolsaNetFlow,
      usagePercent,
      remaining,
      excess,
      exceeded,
      goalReached,
      transactionCount: transactionIds.length,
      transactionIds,
    };
  });

  const uncategorized = items.filter((item) => item.kind === 'EXPENSE' && !item.bucketId);
  const uncategorizedTransactions = uncategorized
    .map((item) => item.tx)
    .sort((a, b) => b.date.localeCompare(a.date));
  const uncategorizedTotal = round2(uncategorized.reduce((sum, item) => sum + item.amount, 0));
  const unassignedRefunds = round2(
    items
      .filter((item) => item.kind === 'REFUND' && !item.bucketId)
      .reduce((sum, item) => sum + item.amount, 0)
  );

  const expenseBuckets = bucketItems.filter((item) => item.bucket.kind === 'EXPENSE');
  const investBuckets = bucketItems.filter((item) => item.bucket.kind === 'INVESTMENT');

  const totalExpenseTarget = round2(
    expenseBuckets.reduce((sum, item) => sum + item.targetAmount, 0)
  );
  const totalExpenseActual = round2(
    expenseBuckets.reduce((sum, item) => sum + item.actualAmount, 0) +
      uncategorizedTotal -
      unassignedRefunds
  );
  const expenseUsagePercent =
    effectiveIncome > 0 ? round2((totalExpenseActual / effectiveIncome) * 100) : 0;

  const totalInvestmentTarget = round2(
    investBuckets.reduce((sum, item) => sum + item.targetAmount, 0)
  );
  // Without any INVESTMENT bucket there is nowhere to assign it, but the money still left.
  const totalInvestmentActual = defaultInvestmentId
    ? round2(investBuckets.reduce((sum, item) => sum + item.actualAmount, 0))
    : summary.investimentos;
  const totalAportesBrutos = round2(
    investBuckets.reduce((sum, item) => sum + item.grossAportes, 0)
  );
  const totalResgates = round2(
    investBuckets.reduce((sum, item) => sum + item.resgates, 0)
  );

  const guardado = summary.guardado;
  const remainingBalance = round2(
    actualIncome - totalExpenseActual - totalInvestmentActual - guardado
  );

  return {
    month,
    referenceIncome,
    actualIncome,
    salaryIncome,
    extraIncome,
    baseIncome,
    incomeDelta,
    effectiveIncome,
    buckets: bucketItems,
    uncategorizedTransactions,
    uncategorizedTotal,
    unassignedRefunds,
    totalExpenseTarget,
    totalExpenseActual,
    expenseUsagePercent,
    totalInvestmentTarget,
    totalInvestmentActual,
    totalAportesBrutos,
    totalResgates,
    guardado,
    remainingBalance,
  };
}

// ---------------------------------------------------------------------------
// 6. Credit Card Invoices ("Faturas")
// ---------------------------------------------------------------------------

/**
 * Bill with what was already paid; `remainingAmount` is what is still owed.
 * `month` is the month the bill is DUE. `closingDate` and `dueDate` are empty strings when
 * the card's days are unknown: check `closingDateKnown` / `dueDateKnown` before showing them.
 */
export interface CreditCardBillWithPayments extends CreditCardBill {
  /** Day it was settled; absent while something is still owed. */
  paidOn?: string;
  /** What the bank charged, when it reported this bill. */
  bankTotal?: number;
  paidAmount: number;
  remainingAmount: number;
  /** PAID by assumption, not because a payment was seen. */
  assumedPaid: boolean;
  /**
   * NO_PAYMENT_DATA: the card never reported a payment, so nobody knows if it was paid.
   * BEFORE_FIRST_PAYMENT: the bill predates the first payment the app knows about.
   */
  assumedPaidReason?: 'NO_PAYMENT_DATA' | 'BEFORE_FIRST_PAYMENT';
  closingDateKnown: boolean;
  dueDateKnown: boolean;
  /** Refund left over from earlier bills, already subtracted from `totalAmount`. */
  creditFromPrevious: number;
}

export interface CreditCardInvoicesGroup {
  account: FinancialAccount;
  openBill: CreditCardBillWithPayments | null;
  futureBills: CreditCardBillWithPayments[];
  historicalBills: CreditCardBillWithPayments[];
  allBills: CreditCardBillWithPayments[];
  totalUnpaid: number;
  creditLimitUsagePercent: number;
  /** False when the card never reported a payment. */
  hasKnownPayments: boolean;
  /** Refund larger than every bill so far, still to be used. */
  unusedCredit: number;
}

function buildDateForDay(month: string, day: number): string {
  const maxDay = getDaysInMonth(month);
  const clamped = Math.max(1, Math.min(maxDay, day));
  return `${month}-${String(clamped).padStart(2, '0')}`;
}

/**
 * Month in which a purchase made on `date` is due. Without the card's days it cannot be
 * told, so the purchase month is used.
 */
export function getInvoiceMonthForDate(
  date: string,
  card: Pick<FinancialAccount, 'closingDay' | 'dueDay'>
): string {
  const month = date.slice(0, 7);
  if (!card.closingDay || !card.dueDay) return month;
  const closesNextMonth = Number(date.slice(8, 10)) > card.closingDay ? 1 : 0;
  const dueMonthAfterClosing = card.closingDay >= card.dueDay ? 1 : 0;
  return shiftMonth(month, closesNextMonth + dueMonthAfterClosing);
}

/** Month of the bill a transaction of the card is in: the bank's own, when it says. */
export const getBillMonth = (tx: Transaction, card: FinancialAccount): string =>
  tx.invoiceMonth || getInvoiceMonthForDate(tx.date, card);

/**
 * Dates of the bill due in `month`. `closedAfter` and `dueBy` are the latest possible dates
 * when a day is unknown, so a bill is never called closed or overdue too early.
 *
 * The dates of a bill the bank already reported win. Otherwise the card's days apply, and a
 * due date without banking moves to the next business day; the closing date never moves.
 */
function getBillDates(month: string, card: Pick<FinancialAccount, 'closingDay' | 'dueDay' | 'bankBills'>) {
  const { closingDay, dueDay } = card;
  const reported = card.bankBills?.find((bill) => bill.month === month);
  const dueDate = reported?.dueDate ?? (dueDay ? getNextBusinessDay(buildDateForDay(month, dueDay)) : '');
  const closingDate =
    reported?.closingDate ??
    (closingDay && dueDay
      ? buildDateForDay(closingDay >= dueDay ? shiftMonth(month, -1) : month, closingDay)
      : '');
  const dueBy = dueDate || buildDateForDay(month, 31);
  const closedAfter = closingDate || (closingDay ? buildDateForDay(month, closingDay) : dueBy);
  return {
    closingDate,
    dueDate,
    closingDateKnown: closingDate !== '',
    dueDateKnown: dueDate !== '',
    closedAfter,
    dueBy,
  };
}

type BillDraft = Omit<
  CreditCardBillWithPayments,
  'status' | 'paidAmount' | 'remainingAmount' | 'assumedPaid' | 'assumedPaidReason'
> & { closedAfter: string; dueBy: string };

/**
 * Spreads the card's payment credits over its bills, oldest first.
 *
 * The data starts at some point, so the oldest bills may have been paid before the first
 * payment we can see. To avoid inventing debt:
 * - no payment known: bills past their due date are assumed paid;
 * - otherwise, every bill closed before the first payment is assumed paid, except the
 *   latest of them, which that payment settles;
 * - if the first payment is larger than everything visible until its date, it settled
 *   purchases we cannot see: that latest bill is assumed paid and the payment is spent.
 */
function allocateCardPayments(
  billsAsc: BillDraft[],
  payments: Transaction[],
  today: string
): { paid: Map<string, number>; assumed: Set<string>; paidOn: Map<string, string> } {
  const paid = new Map<string, number>();
  const assumed = new Set<string>();
  /** Day of the payment that settled each bill, when it is known. */
  const paidOn = new Map<string, string>();
  const credits = [...payments].sort((a, b) => a.date.localeCompare(b.date));

  if (credits.length === 0) {
    for (const bill of billsAsc) if (bill.dueBy < today) assumed.add(bill.month);
    return { paid, assumed, paidOn };
  }

  const firstDate = credits[0].date;
  const firstAmount = round2(
    credits.filter((tx) => tx.date === firstDate).reduce((sum, tx) => sum + tx.amount, 0)
  );
  // Without a closing date, a payment is taken as meant for the bill due in its own month.
  const isClosedAt = (b: BillDraft, date: string) =>
    b.closingDateKnown ? b.closingDate < date : b.month <= date.slice(0, 7);
  const closedBefore = billsAsc.filter((b) => b.totalAmount > 0 && isClosedAt(b, firstDate));
  const settled = closedBefore.pop();
  for (const bill of closedBefore) assumed.add(bill.month);

  const accumulating = billsAsc.find((b) => !isClosedAt(b, firstDate));
  const visible =
    (settled?.totalAmount ?? 0) +
    (accumulating?.transactions ?? [])
      .filter((tx) => tx.type === 'EXPENSE' && isReportableTransaction(tx) && tx.date <= firstDate)
      .reduce((sum, tx) => sum + tx.amount, 0);

  let pool = round2(credits.reduce((sum, tx) => sum + tx.amount, 0));
  let queue = credits;
  if (firstAmount > visible + 0.05) {
    if (settled) {
      assumed.add(settled.month);
      paidOn.set(settled.month, firstDate);
    }
    queue = credits.filter((tx) => tx.date !== firstDate);
    pool = round2(pool - firstAmount);
  }

  let spent = 0;
  for (const bill of billsAsc) {
    if (assumed.has(bill.month)) continue;
    const used = round2(Math.min(pool, bill.totalAmount));
    paid.set(bill.month, used);
    pool = round2(pool - used);
    spent = round2(spent + used);
    if (bill.totalAmount <= 0 || bill.totalAmount - used > 0.05) continue;
    let reached = 0;
    const last = queue.find((tx) => (reached = round2(reached + tx.amount)) >= spent);
    if (last) paidOn.set(bill.month, last.date);
  }
  return { paid, assumed, paidOn };
}

/**
 * Bills of every card. Status depends on today's date and on payments, never on
 * `referenceMonth`, which only guarantees that an (empty) bill exists for that month.
 */
export function getCreditCardInvoices(
  state: FinanceState,
  referenceMonth: string = currentMonth(),
  today: string = todayIso()
): readonly CreditCardInvoicesGroup[] {
  return getOrAdd(getInvoices(state), `${referenceMonth}|${today}`, () =>
    state.accounts.flatMap((card) => {
      if (card.type !== 'CREDIT_CARD') return [];
      const transactions = getTransactionsByAccount(state).get(card.id) ?? [];
      const months = keepBillMonths(transactions, [card], () =>
        groupBy(transactions, (tx) => getBillMonth(tx, card))
      );
      const extraMonth = months.has(referenceMonth) ? null : referenceMonth;
      return [
        keepInvoices(transactions, [card, today, extraMonth], () => buildInvoices(card, transactions, months, extraMonth, today)),
      ];
    })
  );
}

const getInvoices = keepByState(
  (_state: FinanceState) => new Map<string, readonly CreditCardInvoicesGroup[]>(),
  (state) => [state.accounts]
);
const keepBillMonths = createKeeper<ReadonlyMap<string, Transaction[]>>();
const keepInvoices = createKeeper<CreditCardInvoicesGroup>();

function buildInvoices(
  card: FinancialAccount,
  cardTxs: readonly Transaction[],
  months: ReadonlyMap<string, Transaction[]>,
  extraMonth: string | null,
  today: string
): CreditCardInvoicesGroup {
  const cardIds = new Set([card.id]);
  const byMonth = new Map(months);

  let accumulatingMonth = today.slice(0, 7);
  while (getBillDates(accumulatingMonth, card).closedAfter < today) {
    accumulatingMonth = shiftMonth(accumulatingMonth, 1);
  }

  for (const month of [extraMonth, accumulatingMonth]) {
    if (month && !byMonth.has(month)) byMonth.set(month, []);
  }

  let unusedCredit = 0;
  const drafts: BillDraft[] = Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([billMonth, txs]) => {
      const sortedTxs = [...txs].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      let totalAmount = 0;
      let ignoredAmount = 0;
      let ignoredCount = 0;

      for (const tx of sortedTxs) {
        if (tx.isHiddenFromReports || isCardPaymentCredit(tx, cardIds) || tx.isInternalTransfer) {
          ignoredAmount += tx.amount;
          ignoredCount += 1;
        } else if (tx.type === 'EXPENSE') {
          totalAmount += tx.amount;
        } else if (tx.type === 'INCOME') {
          // Refund on the card reduces the bill
          totalAmount -= tx.amount;
        }
      }

      // A refund larger than its bill is credit for the following ones.
      const purchases = round2(Math.max(0, totalAmount));
      const refundLeft = round2(Math.max(0, -totalAmount));
      const creditFromPrevious = round2(Math.min(unusedCredit, purchases));
      unusedCredit = round2(unusedCredit - creditFromPrevious + refundLeft);

      return {
        id: `bill-${card.id}-${billMonth}`,
        accountId: card.id,
        month: billMonth,
        ...getBillDates(billMonth, card),
        bankTotal: card.bankBills?.find((bill) => bill.month === billMonth)?.totalAmount,
        totalAmount: round2(purchases - creditFromPrevious),
        creditFromPrevious,
        ignoredAmount: round2(ignoredAmount),
        transactionCount: sortedTxs.length - ignoredCount,
        ignoredCount,
        transactions: sortedTxs,
      };
    });

  const payments = cardTxs.filter((tx) => isCardPaymentCredit(tx, cardIds));
  const { paid, assumed, paidOn } = allocateCardPayments(drafts, payments, today);

  const billsAsc: CreditCardBillWithPayments[] = drafts.map(({ closedAfter, dueBy, ...draft }) => {
    const assumedPaid = draft.totalAmount > 0 && assumed.has(draft.month);
    const paidAmount = assumedPaid ? draft.totalAmount : (paid.get(draft.month) ?? 0);
    const owed = round2(draft.totalAmount - paidAmount);
    const covered = owed <= 0.05;
    const closed = today > closedAfter;
    const status: CreditCardBill['status'] =
      covered && (draft.totalAmount > 0 || closed) ? 'PAID' : closed ? 'CLOSED' : 'OPEN';
    return {
      ...draft,
      status,
      paidAmount,
      remainingAmount: covered ? 0 : owed,
      // With no payment in sight, a bill past its due date counts as paid on it
      paidOn: covered ? (paidOn.get(draft.month) ?? (dueBy < today ? dueBy : undefined)) : undefined,
      assumedPaid,
      ...(assumedPaid
        ? {
            assumedPaidReason:
              payments.length === 0
                ? ('NO_PAYMENT_DATA' as const)
                : ('BEFORE_FIRST_PAYMENT' as const),
          }
        : {}),
    };
  });

  const unpaidBills = billsAsc.filter((b) => b.remainingAmount > 0);
  const openBill =
    unpaidBills[0] ?? billsAsc.find((b) => b.month === accumulatingMonth) ?? null;
  const futureBills = unpaidBills.slice(1);
  const allBills = [...billsAsc].reverse();
  const historicalBills = allBills.filter((b) => b.status === 'PAID' && b !== openBill);

  const totalUnpaid = round2(unpaidBills.reduce((sum, b) => sum + b.remainingAmount, 0));

  const creditLimitUsagePercent =
    card.creditLimit && card.creditLimit > 0
      ? round2((totalUnpaid / card.creditLimit) * 100)
      : 0;

  return {
    account: card,
    openBill,
    futureBills,
    historicalBills,
    allBills,
    totalUnpaid,
    creditLimitUsagePercent,
    hasKnownPayments: payments.length > 0,
    unusedCredit,
  };
}

// ---------------------------------------------------------------------------
// 7. Account Balances Summary ("Contas")
// ---------------------------------------------------------------------------

export interface AccountBalancesSummary {
  totalAvailable: number;
  totalReserves: number;
  totalReservesCount: number;
  totalCardDebts: number;
  openCardInvoicesTotal: number;
  futureInstallmentsTotal: number;
  netLiquidToday: number;
}

export function getAccountBalancesSummary(
  state: FinanceState,
  referenceMonth: string = currentMonth(),
  today: string = todayIso()
): AccountBalancesSummary {
  const bankAccounts = state.accounts.filter(
    (acc) => acc.type === 'CHECKING' || acc.type === 'SAVINGS'
  );

  const totalAvailable = round2(
    bankAccounts.reduce((sum, acc) => sum + acc.availableBalance, 0)
  );
  const totalReserves = round2(
    bankAccounts.reduce((sum, acc) => sum + acc.reservesBalance, 0)
  );
  const totalReservesCount = bankAccounts.reduce((sum, acc) => sum + acc.reservesCount, 0);

  const invoiceGroups = getCreditCardInvoices(state, referenceMonth, today);
  const openCardInvoicesTotal = round2(
    invoiceGroups.reduce((sum, group) => sum + (group.openBill?.remainingAmount ?? 0), 0)
  );
  const futureInstallmentsTotal = round2(
    invoiceGroups.reduce(
      (sum, group) =>
        sum + group.futureBills.reduce((bSum, bill) => bSum + bill.remainingAmount, 0),
      0
    )
  );
  const totalCardDebts = round2(
    invoiceGroups.reduce((sum, group) => sum + group.totalUnpaid, 0)
  );

  const netLiquidToday = round2(totalAvailable - totalCardDebts);

  return {
    totalAvailable,
    totalReserves,
    totalReservesCount,
    totalCardDebts,
    openCardInvoicesTotal,
    futureInstallmentsTotal,
    netLiquidToday,
  };
}

// ---------------------------------------------------------------------------
// 8. Net Worth Snapshot ("Patrimônio Líquido")
// ---------------------------------------------------------------------------

export interface NetWorthSnapshot {
  assets: {
    checkingAndSavings: number;
    reserves: number;
    investments: number;
    totalAssets: number;
  };
  liabilities: {
    cardDebts: number;
    loanDebts: number;
    totalLiabilities: number;
  };
  netWorth: number;
}

export function getNetWorthSnapshot(
  state: FinanceState,
  referenceMonth: string = currentMonth(),
  today: string = todayIso()
): NetWorthSnapshot {
  const balances = getAccountBalancesSummary(state, referenceMonth, today);
  const investments = round2(
    state.b3Positions.reduce((sum, pos) => sum + pos.netValue, 0)
  );
  const loanDebts = round2(
    state.debts
      .filter((d) => d.status === 'ACTIVE')
      .reduce((sum, d) => sum + d.remainingBalance, 0)
  );

  const totalAssets = round2(
    balances.totalAvailable + balances.totalReserves + investments
  );
  const totalLiabilities = round2(balances.totalCardDebts + loanDebts);
  const netWorth = round2(totalAssets - totalLiabilities);

  return {
    assets: {
      checkingAndSavings: balances.totalAvailable,
      reserves: balances.totalReserves,
      investments,
      totalAssets,
    },
    liabilities: {
      cardDebts: balances.totalCardDebts,
      loanDebts,
      totalLiabilities,
    },
    netWorth,
  };
}

// ---------------------------------------------------------------------------
// 9. Investments Analytics & Cash-Flow <-> B3 Bridge
// ---------------------------------------------------------------------------

export interface EnrichedB3Position extends B3Position {
  investedCost: number;
  profitLoss: number;
  profitLossPercent: number;
  weightPercent: number;
  hasCostBasis: boolean;
}

export interface UpcomingMaturityItem {
  positionId: string;
  ticker: string;
  name: string;
  brokerName: string;
  maturityDate: string;
  daysUntilMaturity: number;
  netValue: number;
  rateLabel?: string;
}

export interface AssetClassBreakdownItem {
  assetClass: B3AssetClass;
  label: string;
  color: string;
  value: number;
  percentage: number;
  count: number;
}

export interface BrokerBreakdownItem {
  brokerName: string;
  value: number;
  percentage: number;
  count: number;
}

export interface MonthlyDividendPoint {
  month: string;
  label: string;
  dividendo: number;
  jcp: number;
  rendimentoFii: number;
  total: number;
  reinvestedTotal: number;
}

export interface CashFlowB3Bridge {
  month: string;
  aportesNovos: number;
  aportesBolsa: number;
  /** What each amount of the sentence is made of. */
  ids: { stocks: string[]; cofrinhos: string[]; withdrawn: string[] };
  aportesCofrinhos: number;
  resgatesCofrinhos: number;
  proventosReinvestidos: number;
  resgates: number;
  aporteLiquidoReal: number;
  reconciledTransactions: Transaction[];
  reinvestedDividends: B3DividendEvent[];
}

export interface InvestmentsAnalytics {
  month: string;
  totalPortfolioValue: number;
  totalGrossValue: number;
  totalInvestedCost: number;
  totalProfitLoss: number;
  totalProfitLossPercent: number;
  fixedIncomeAccumulatedYield: number;
  positions: EnrichedB3Position[];
  upcomingMaturities12m: UpcomingMaturityItem[];
  nextMaturity: UpcomingMaturityItem | null;
  byAssetClass: AssetClassBreakdownItem[];
  byBroker: BrokerBreakdownItem[];
  dividendsCurrentMonth: number;
  dividends12mTotal: number;
  dividendsMonthlySeries: MonthlyDividendPoint[];
  dividendsReceived: B3DividendEvent[];
  dividendsUpcoming: B3DividendEvent[];
  dividendsUpcomingTotal: number;
  benchmarks6M: BenchmarkPoint[];
  benchmarks1A: BenchmarkPoint[];
  cashFlowBridge: CashFlowB3Bridge;
}

/** Accumulated returns from the first point on. A month without data ends that line. */
export function accumulateBenchmarks(
  points: Array<Omit<BenchmarkPoint, 'portfolioAccumulated' | 'cdiAccumulated' | 'ibovAccumulated'>>
): BenchmarkPoint[] {
  let portfolio: number | null = 1;
  let cdi = 1;
  let ibov: number | null = 1;
  const grow = (factor: number | null, monthly: number | null) =>
    factor === null || monthly === null ? null : factor * (1 + monthly / 100);
  const toPercent = (factor: number | null) => (factor === null ? null : round2((factor - 1) * 100));

  return points.map((pt) => {
    portfolio = grow(portfolio, pt.portfolioMonthly);
    ibov = grow(ibov, pt.ibovMonthly);
    cdi *= 1 + pt.cdiMonthly / 100;
    return {
      ...pt,
      portfolioAccumulated: toPercent(portfolio),
      cdiAccumulated: round2((cdi - 1) * 100),
      ibovAccumulated: toPercent(ibov),
    };
  });
}

export function getInvestmentsAnalytics(
  state: FinanceState,
  month: string,
  today: string = todayIso()
): InvestmentsAnalytics {
  const totalPortfolioValue = round2(
    state.b3Positions.reduce((sum, p) => sum + p.netValue, 0)
  );
  const totalGrossValue = round2(
    state.b3Positions.reduce((sum, p) => sum + p.grossValue, 0)
  );
  const totalInvestedCost = round2(
    state.b3Positions.reduce(
      (sum, p) => sum + (p.averagePrice > 0 ? p.quantity * p.averagePrice : 0),
      0
    )
  );
  const valuedWithCost = round2(
    state.b3Positions.reduce(
      (sum, p) => sum + (p.averagePrice > 0 ? p.netValue : 0),
      0
    )
  );
  // A sold position has a negative cost, which must not shrink what the percentage is measured by
  const costSize = round2(
    state.b3Positions.reduce((sum, p) => sum + (p.averagePrice > 0 ? Math.abs(p.quantity) * p.averagePrice : 0), 0)
  );
  const totalProfitLoss = costSize > 0 ? round2(valuedWithCost - totalInvestedCost) : 0;
  const totalProfitLossPercent = costSize > 0 ? round2((totalProfitLoss / costSize) * 100) : 0;
  const fixedIncomeAccumulatedYield = round2(
    state.b3Positions.reduce((sum, p) => sum + (p.accumulatedFixedYield ?? 0), 0)
  );

  const positions: EnrichedB3Position[] = state.b3Positions
    .map((pos) => {
      const hasCostBasis = pos.averagePrice > 0;
      const investedCost = hasCostBasis ? round2(pos.quantity * pos.averagePrice) : 0;
      const profitLoss = hasCostBasis ? round2(pos.netValue - investedCost) : 0;
      const profitLossPercent =
        investedCost !== 0 ? round2((profitLoss / Math.abs(investedCost)) * 100) : 0;
      const weightPercent =
        totalPortfolioValue > 0 ? round2((pos.netValue / totalPortfolioValue) * 100) : 0;

      return {
        ...pos,
        investedCost,
        profitLoss,
        profitLossPercent,
        weightPercent,
        hasCostBasis,
      };
    })
    .sort((a, b) => b.netValue - a.netValue);

  // Upcoming fixed income maturities within 12 months of selected month end
  const { year, monthIndex } = parseMonth(month);
  const refDateMs = Date.UTC(year, monthIndex + 1, 0);
  const maxDateMs = Date.UTC(year + 1, monthIndex + 1, 0);

  const upcomingMaturities12m: UpcomingMaturityItem[] = state.b3Positions
    .filter((pos) => Boolean(pos.maturityDate))
    .map((pos) => {
      const [my, mm, md] = pos.maturityDate!.split('-').map(Number);
      const matMs = Date.UTC(my, (mm || 1) - 1, md || 1);
      const daysUntilMaturity = Math.ceil((matMs - refDateMs) / (1000 * 60 * 60 * 24));
      return {
        positionId: pos.id,
        ticker: pos.ticker,
        name: pos.name,
        brokerName: pos.brokerName,
        maturityDate: pos.maturityDate!,
        daysUntilMaturity,
        netValue: pos.netValue,
        rateLabel: pos.rateLabel,
        _matMs: matMs,
      };
    })
    .filter((item) => item._matMs >= refDateMs && item._matMs <= maxDateMs)
    .sort((a, b) => a._matMs - b._matMs)
    .map(({ _matMs, ...rest }) => rest);

  const nextMaturity = upcomingMaturities12m[0] ?? null;

  // Breakdown by asset class
  const classMap = new Map<B3AssetClass, { value: number; count: number }>();
  for (const pos of state.b3Positions) {
    const entry = classMap.get(pos.assetClass) ?? { value: 0, count: 0 };
    entry.value += pos.netValue;
    entry.count += 1;
    classMap.set(pos.assetClass, entry);
  }
  const byAssetClass: AssetClassBreakdownItem[] = Array.from(classMap.entries())
    .map(([assetClass, data]) => {
      const value = round2(data.value);
      return {
        assetClass,
        label: ASSET_CLASS_LABELS[assetClass],
        color: ASSET_CLASS_COLORS[assetClass],
        value,
        percentage:
          totalPortfolioValue > 0 ? round2((value / totalPortfolioValue) * 100) : 0,
        count: data.count,
      };
    })
    .sort((a, b) => b.value - a.value);

  // Breakdown by broker
  const brokerMap = new Map<string, { value: number; count: number }>();
  for (const pos of state.b3Positions) {
    const entry = brokerMap.get(pos.brokerName) ?? { value: 0, count: 0 };
    entry.value += pos.netValue;
    entry.count += 1;
    brokerMap.set(pos.brokerName, entry);
  }
  const byBroker: BrokerBreakdownItem[] = Array.from(brokerMap.entries())
    .map(([brokerName, data]) => {
      const value = round2(data.value);
      return {
        brokerName,
        value,
        percentage:
          totalPortfolioValue > 0 ? round2((value / totalPortfolioValue) * 100) : 0,
        count: data.count,
      };
    })
    .sort((a, b) => b.value - a.value);

  // Monthly dividends series (12 months ending at selected month)
  const dividendsMonthlySeries: MonthlyDividendPoint[] = [];
  for (let offset = -11; offset <= 0; offset += 1) {
    const m = shiftMonth(month, offset);
    const events = state.b3Dividends.filter((ev) => ev.paymentDate.startsWith(m));
    let dividendo = 0;
    let jcp = 0;
    let rendimentoFii = 0;
    let reinvestedTotal = 0;

    for (const ev of events) {
      if (ev.eventType === 'DIVIDENDO') dividendo += ev.netAmount;
      else if (ev.eventType === 'JCP') jcp += ev.netAmount;
      else rendimentoFii += ev.netAmount;

      if (ev.reinvested) reinvestedTotal += ev.netAmount;
    }

    dividendo = round2(dividendo);
    jcp = round2(jcp);
    rendimentoFii = round2(rendimentoFii);
    reinvestedTotal = round2(reinvestedTotal);
    const total = round2(dividendo + jcp + rendimentoFii);

    dividendsMonthlySeries.push({
      month: m,
      label: getMonthShortLabel(m),
      dividendo,
      jcp,
      rendimentoFii,
      total,
      reinvestedTotal,
    });
  }

  const dividendsUpcoming = state.b3Dividends
    .filter((ev) => ev.status === 'PROVISIONED' || ev.paymentDate > today)
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
  const dividendsReceived = state.b3Dividends
    .filter((ev) => ev.status !== 'PROVISIONED' && ev.paymentDate <= today)
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  const dividendsUpcomingTotal = round2(
    dividendsUpcoming.reduce((sum, ev) => sum + ev.netAmount, 0)
  );

  const dividends12mTotal = round2(
    dividendsMonthlySeries.reduce((sum, pt) => sum + pt.total, 0)
  );
  const dividendsCurrentMonth =
    dividendsMonthlySeries[dividendsMonthlySeries.length - 1]?.total ?? 0;

  // Benchmark series (6M & 1A)
  const sortedBenchmarks = [...state.benchmarks].sort((a, b) =>
    a.month.localeCompare(b.month)
  );
  const upToSelected = sortedBenchmarks.filter((b) => b.month <= month);
  const base1A = (upToSelected.length >= 6 ? upToSelected : sortedBenchmarks).slice(-12);
  const benchmarks1A = accumulateBenchmarks(base1A);
  const benchmarks6M = accumulateBenchmarks(base1A.slice(-6));

  // Cash-Flow <-> B3 & Cofrinhos Bridge for selected month
  const { invested: cofrinhosInvested, flow: cofrinhoFlow } = getCofrinhoTotals(state, month, today);
  const reconciledTransactions: Transaction[] = [];
  const stockIds: string[] = [];
  const redeemedIds: string[] = [];
  let aportesBolsa = 0;
  let resgates = 0;

  for (const { tx, kind, amount } of classifyMonthTransactions(state, month)) {
    if (kind !== 'APORTE' && kind !== 'RESGATE') continue;
    if (kind === 'APORTE') aportesBolsa += amount;
    else resgates += amount;
    (kind === 'APORTE' ? stockIds : redeemedIds).push(tx.id);
    reconciledTransactions.push(tx);
  }

  const reinvestedDividends = state.b3Dividends.filter(
    (ev) => ev.paymentDate.startsWith(month) && ev.reinvested
  );
  const proventosReinvestidos = round2(
    reinvestedDividends.reduce((sum, ev) => sum + ev.netAmount, 0)
  );

  aportesBolsa = round2(aportesBolsa);
  const aportesCofrinhos = Math.max(0, cofrinhosInvested);
  const resgatesCofrinhos = round2(Math.max(0, -cofrinhosInvested));
  const aportesNovos = round2(aportesBolsa + aportesCofrinhos);
  resgates = round2(resgates + resgatesCofrinhos);
  const aporteLiquidoReal = round2(aportesNovos + proventosReinvestidos - resgates);

  return {
    month,
    totalPortfolioValue,
    totalGrossValue,
    totalInvestedCost,
    totalProfitLoss,
    totalProfitLossPercent,
    fixedIncomeAccumulatedYield,
    positions,
    upcomingMaturities12m,
    nextMaturity,
    byAssetClass,
    byBroker,
    dividendsCurrentMonth,
    dividends12mTotal,
    dividendsMonthlySeries,
    dividendsReceived,
    dividendsUpcoming,
    dividendsUpcomingTotal,
    benchmarks6M,
    benchmarks1A,
    cashFlowBridge: {
      month,
      aportesNovos,
      aportesBolsa,
      aportesCofrinhos,
      resgatesCofrinhos,
      proventosReinvestidos,
      resgates,
      aporteLiquidoReal,
      reconciledTransactions,
      ids: {
        stocks: stockIds,
        cofrinhos: cofrinhoFlow.investedIds,
        withdrawn: resgatesCofrinhos > 0 ? [...redeemedIds, ...cofrinhoFlow.investedIds] : redeemedIds,
      },
      reinvestedDividends,
    },
  };
}

// ---------------------------------------------------------------------------
// 10. Debts Summary Helper
// ---------------------------------------------------------------------------

export interface DebtsSummary {
  totalRemainingBalance: number;
  totalOriginalAmount: number;
  totalPaidAmount: number;
  monthlyCommitment: number;
  overallProgressPercent: number;
  activeCount: number;
  paidOffCount: number;
}

export function getDebtsSummary(state: FinanceState): DebtsSummary {
  const activeDebts = state.debts.filter((d) => d.status === 'ACTIVE');
  const paidOffDebts = state.debts.filter((d) => d.status === 'PAID_OFF');

  const totalRemainingBalance = round2(
    activeDebts.reduce((sum, d) => sum + d.remainingBalance, 0)
  );
  const totalOriginalAmount = round2(
    state.debts.reduce((sum, d) => sum + d.originalAmount, 0)
  );
  const totalPaidAmount = round2(Math.max(0, totalOriginalAmount - totalRemainingBalance));
  const monthlyCommitment = round2(
    activeDebts.reduce((sum, d) => sum + d.monthlyInstallment, 0)
  );
  const overallProgressPercent =
    state.debts.length === 0
      ? 0
      : totalOriginalAmount > 0
        ? round2((totalPaidAmount / totalOriginalAmount) * 100)
        : 100;

  return {
    totalRemainingBalance,
    totalOriginalAmount,
    totalPaidAmount,
    monthlyCommitment,
    overallProgressPercent,
    activeCount: activeDebts.length,
    paidOffCount: paidOffDebts.length,
  };
}

// ---------------------------------------------------------------------------
// 11. Yields Analytics ("Rendimentos" — Renda Fixa + Renda Variável)
// ---------------------------------------------------------------------------

export interface CofrinhoYieldSummary {
  id: string;
  name: string;
  rateLabel: string;
  cdiPercent: number;
  currentBalance?: number;
  lastUpdatedDate?: string;
  excludeFromTotals: boolean;
  ownerLabel?: string;
  estimatedDailyNet: number;
  lastWithdrawalDate: string | null;
  daysWithoutWithdrawal: number;
  irRatePercent: number;
  nextIrRatePercent: number | null;
  daysToNextIrTier: number | null;
  totalDeposited: number;
  totalWithdrawn: number;
  netFlow: number;
  movementCount: number;
  lastMovementDate: string | null;
}

export interface DailyYieldEvent {
  id: string;
  date: string;
  amount: number;
  description: string;
  accountId: string;
}

export interface MonthlyFixedYieldPoint {
  month: string;
  label: string;
  amount: number;
}

export interface YieldsAnalytics {
  month: string;
  fixedIncome: {
    cdiAnnualRate: number;
    totalReservesBalance: number;
    reservesCount: number;
    totalDailyNetYield: number;
    cofrinhos: CofrinhoYieldSummary[];
    dailyYieldMonthTotal: number;
    dailyYieldAllTimeTotal: number;
    dailyYieldMonthlySeries: MonthlyFixedYieldPoint[];
    recentDailyYields: DailyYieldEvent[];
    ricoPositions: EnrichedB3Position[];
    ricoTotalValue: number;
    ricoAccumulatedYield: number;
  };
  variableIncome: {
    dividendsCurrentMonth: number;
    dividends12mTotal: number;
    dividendsMonthlySeries: MonthlyDividendPoint[];
    dividendsReceived: B3DividendEvent[];
    dividendsUpcoming: B3DividendEvent[];
    dividendsUpcomingTotal: number;
    portfolioRvValue: number;
  };
}

function parseCdiPercentFromLabel(rateLabel: string | undefined): number {
  const m = rateLabel?.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const parsed = m ? Number(m[1].replace(',', '.')) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** Zero when the user has not informed a rate: no rate, no estimated yield. */
function getCdiPercent(snap: CofrinhoSnapshot): number {
  return snap.cdiPercent ?? parseCdiPercentFromLabel(snap.rateLabel);
}

export interface RegressiveIrInfo {
  currentRatePercent: number;
  nextRatePercent: number | null;
  daysToNextTier: number | null;
}

/** Income tax on fixed income by how many days the money has been there (Lei 11.033/2004). */
export function getRegressiveIrInfo(age: number): RegressiveIrInfo {
  const days = Math.max(0, Math.floor(age));
  if (days <= 180) {
    return {
      currentRatePercent: 22.5,
      nextRatePercent: 20,
      daysToNextTier: Math.max(1, 181 - days),
    };
  }
  if (days <= 360) {
    return {
      currentRatePercent: 20,
      nextRatePercent: 17.5,
      daysToNextTier: Math.max(1, 361 - days),
    };
  }
  if (days <= 720) {
    return {
      currentRatePercent: 17.5,
      nextRatePercent: 15,
      daysToNextTier: Math.max(1, 721 - days),
    };
  }
  return {
    currentRatePercent: 15,
    nextRatePercent: null,
    daysToNextTier: null,
  };
}

function computeCalendarDaysBetween(startIso: string, endIso: string): number {
  return Math.max(0, getDayNumber(endIso) - getDayNumber(startIso) || 0);
}

export function getYieldsAnalytics(
  state: FinanceState,
  selectedMonth: string,
  today: string = todayIso()
): YieldsAnalytics {
  const investments = getInvestmentsAnalytics(state, selectedMonth, today);

  const bankAccounts = state.accounts.filter(
    (acc) => acc.type === 'CHECKING' || acc.type === 'SAVINGS'
  );
  const totalReservesBalance = round2(
    bankAccounts.reduce((sum, acc) => sum + acc.reservesBalance, 0)
  );
  const reservesCount = bankAccounts.reduce((sum, acc) => sum + acc.reservesCount, 0);

  // Group cofrinho movements by registered cofrinho, or by name when not registered
  const resolveCofrinho = createCofrinhoResolver(state.cofrinhos);
  const cofrinhoMap = new Map<
    string,
    {
      name: string;
      deposited: number;
      withdrawn: number;
      count: number;
      lastWithdrawalDate: string | null;
      lastDate: string | null;
      flows: CofrinhoFlow[];
    }
  >();

  for (const { tx, movement } of getCofrinhoMoves(state)) {
    if (!movement.rawName) continue;
    const registered = resolveCofrinho(movement.rawName);
    const key = registered ? `id:${registered.id}` : normalizeText(movement.rawName);
    const entry = cofrinhoMap.get(key) ?? {
      name: registered?.name ?? movement.rawName,
      deposited: 0,
      withdrawn: 0,
      count: 0,
      lastWithdrawalDate: null,
      lastDate: null,
      flows: [],
    };
    entry.flows.push({ date: tx.date.slice(0, 10), flow: movement.flow });
    if (movement.flow >= 0) {
      entry.deposited += tx.amount;
    } else {
      entry.withdrawn += tx.amount;
      if (!entry.lastWithdrawalDate || tx.date > entry.lastWithdrawalDate) {
        entry.lastWithdrawalDate = tx.date;
      }
    }
    entry.count += 1;
    if (!entry.lastDate || tx.date > entry.lastDate) {
      entry.lastDate = tx.date;
    }
    cofrinhoMap.set(key, entry);
  }

  const dailyYieldEvents: DailyYieldEvent[] = pickDailyYields(state).map((tx) => ({
    id: tx.id,
    date: tx.date,
    amount: tx.amount,
    description: tx.description.trim(),
    accountId: tx.accountId,
  }));

  // One year of the official monthly CDI, however many months are stored; 0 without data
  const cdiYear = state.benchmarks.filter((b) => b.cdiMonthly > 0).slice(-12);
  const cdiAnnualRate =
    cdiYear.length > 0
      ? round2((cdiYear.reduce((all, b) => all * (1 + b.cdiMonthly / 100), 1) ** (12 / cdiYear.length) - 1) * 100)
      : 0;
  const dailyCdiRate = Math.pow(1 + cdiAnnualRate / 100, 1 / 252) - 1;

  const buildYieldMetrics = (
    balance: number,
    cdiPercent: number,
    lastWithdrawalDate: string | null,
    history: CofrinhoHistory,
    referenceDateIso: string
  ) => {
    const tax = getCofrinhoTax(history, referenceDateIso);
    const grossDay = Math.max(0, balance) * dailyCdiRate * (cdiPercent / 100);
    return {
      daysWithoutWithdrawal: lastWithdrawalDate ? computeCalendarDaysBetween(lastWithdrawalDate, referenceDateIso) : 0,
      irRatePercent: round2(tax.ratePercent),
      nextIrRatePercent: tax.nextRatePercent === null ? null : round2(tax.nextRatePercent),
      daysToNextIrTier: tax.daysToNext,
      estimatedDailyNet: round2(grossDay * (1 - tax.ratePercent / 100)),
    };
  };

  let cofrinhos: CofrinhoYieldSummary[];
  let effectiveReservesBalance = totalReservesBalance;
  let effectiveReservesCount = reservesCount;

  if (Array.isArray(state.cofrinhos) && state.cofrinhos.length > 0) {
    cofrinhos = state.cofrinhos
      .filter((snap) => !snap.closed)
      .map((snap) => {
        const item = cofrinhoMap.get(`id:${snap.id}`);
        const deposited = item?.deposited ?? 0;
        const withdrawn = item?.withdrawn ?? 0;
        const lastWithdrawalDate = item?.lastWithdrawalDate ?? null;

        const cdiPercent = getCdiPercent(snap);
        const balance = round2(snap.currentBalance);
        const refDate =
          snap.lastUpdatedDate && snap.lastUpdatedDate > today
            ? snap.lastUpdatedDate
            : today;
        const metrics = buildYieldMetrics(
          balance,
          cdiPercent,
          lastWithdrawalDate,
          createHistory(snap, sortFlows(item?.flows ?? [])),
          refDate
        );

        return {
          id: snap.id,
          name: snap.name,
          rateLabel: snap.rateLabel,
          cdiPercent,
          currentBalance: balance,
          lastUpdatedDate: snap.lastUpdatedDate,
          excludeFromTotals: Boolean(snap.excludeFromTotals),
          ownerLabel: snap.ownerLabel,
          lastWithdrawalDate,
          ...metrics,
          totalDeposited: round2(deposited),
          totalWithdrawn: round2(withdrawn),
          netFlow: round2(deposited - withdrawn),
          movementCount: item?.count ?? 0,
          lastMovementDate: item?.lastDate ?? null,
        };
      })
      .sort((a, b) => {
        if (a.excludeFromTotals !== b.excludeFromTotals) {
          return a.excludeFromTotals ? 1 : -1;
        }
        return (b.currentBalance ?? b.netFlow) - (a.currentBalance ?? a.netFlow);
      });

    const ownCofrinhos = cofrinhos.filter((c) => !c.excludeFromTotals);
    effectiveReservesBalance = round2(
      ownCofrinhos.reduce((sum, c) => sum + (c.currentBalance ?? 0), 0)
    );
    effectiveReservesCount = ownCofrinhos.length;
  } else {
    cofrinhos = Array.from(cofrinhoMap.values())
      .map((item) => {
        // Not registered: the rate is unknown, so no yield is estimated
        const rateLabel = 'Taxa não informada';
        const cdiPercent = 0;
        const netFlow = round2(item.deposited - item.withdrawn);
        const metrics = buildYieldMetrics(
          Math.max(0, netFlow),
          cdiPercent,
          item.lastWithdrawalDate,
          createHistory({ currentBalance: netFlow } as CofrinhoSnapshot, sortFlows(item.flows)),
          today
        );
        return {
          id: `cof-${normalizeText(item.name).replace(/\s+/g, '-')}`,
          name: item.name,
          rateLabel,
          cdiPercent,
          excludeFromTotals: false,
          lastWithdrawalDate: item.lastWithdrawalDate,
          ...metrics,
          totalDeposited: round2(item.deposited),
          totalWithdrawn: round2(item.withdrawn),
          netFlow,
          movementCount: item.count,
          lastMovementDate: item.lastDate,
        };
      })
      // Hide emptied/closed cofrinhos (e.g. Emergências with netFlow <= 0)
      .filter((item) => item.netFlow > 0.01)
      .sort((a, b) => Math.max(b.netFlow, b.totalDeposited) - Math.max(a.netFlow, a.totalDeposited));
  }

  const ownCofrinhosForYield = cofrinhos.filter((c) => !c.excludeFromTotals);
  const totalDailyNetYield = round2(
    ownCofrinhosForYield.reduce((sum, c) => sum + c.estimatedDailyNet, 0)
  );

  dailyYieldEvents.sort((a, b) => b.date.localeCompare(a.date));

  const dailyYieldMonthTotal = round2(
    dailyYieldEvents
      .filter((ev) => ev.date.startsWith(selectedMonth))
      .reduce((sum, ev) => sum + ev.amount, 0)
  );
  const dailyYieldAllTimeTotal = round2(
    dailyYieldEvents.reduce((sum, ev) => sum + ev.amount, 0)
  );

  const dailyYieldMonthlySeries: MonthlyFixedYieldPoint[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    const m = shiftMonth(selectedMonth, offset);
    const amount = round2(
      dailyYieldEvents
        .filter((ev) => ev.date.startsWith(m))
        .reduce((sum, ev) => sum + ev.amount, 0)
    );
    dailyYieldMonthlySeries.push({
      month: m,
      label: getMonthShortLabel(m),
      amount,
    });
  }

  const ricoPositions = investments.positions.filter(
    (p) => p.assetClass === 'RENDA_FIXA'
  );
  const ricoTotalValue = round2(
    ricoPositions.reduce((sum, p) => sum + p.netValue, 0)
  );
  const ricoAccumulatedYield = round2(
    ricoPositions.reduce((sum, p) => sum + (p.accumulatedFixedYield ?? 0), 0)
  );

  const rvPositions = investments.positions.filter(
    (p) => p.assetClass !== 'RENDA_FIXA' && p.assetClass !== 'CRIPTO'
  );
  const portfolioRvValue = round2(
    rvPositions.reduce((sum, p) => sum + p.netValue, 0)
  );

  return {
    month: selectedMonth,
    fixedIncome: {
      cdiAnnualRate,
      totalReservesBalance: effectiveReservesBalance,
      reservesCount: effectiveReservesCount,
      totalDailyNetYield,
      cofrinhos,
      dailyYieldMonthTotal,
      dailyYieldAllTimeTotal,
      dailyYieldMonthlySeries,
      recentDailyYields: dailyYieldEvents.slice(0, 20),
      ricoPositions,
      ricoTotalValue,
      ricoAccumulatedYield,
    },
    variableIncome: {
      dividendsCurrentMonth: investments.dividendsCurrentMonth,
      dividends12mTotal: investments.dividends12mTotal,
      dividendsMonthlySeries: investments.dividendsMonthlySeries,
      dividendsReceived: investments.dividendsReceived,
      dividendsUpcoming: investments.dividendsUpcoming,
      dividendsUpcomingTotal: investments.dividendsUpcomingTotal,
      portfolioRvValue,
    },
  };
}
