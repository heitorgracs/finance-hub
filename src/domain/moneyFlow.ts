import {
  classifyMonthTransactions,
  getBillMonth,
  getCofrinhoIncomeYieldItems,
  getCreditCardInvoices,
  getDaysInMonth,
  getMonthlyCofrinhoNetFlow,
  splitPutAside,
  getMonthlySummary,
  getTagBreakdown,
  getTransactionEffectiveMonth,
  round2,
  shiftMonth,
  type IncomePart,
} from './calculations';
import { createDayFinder, todayIso } from './localDate';
import { getRecurringShares } from './recurrences';
import { getOutsideId, type OutsideId } from './outsideIncome';
import { daysBetween, getBankCashEffect, getCashReconciliation, type ReconciliationPart } from './reconciliation';
import {
  createKeeper,
  createPicker,
  createSharer,
  cutAfter,
  getOrAdd,
  getTransactionsByAccount,
  getTransactionsByMonth,
  groupBy,
  keepByPick,
  keepByState,
} from './stateCache';
import type { FinanceState, Transaction, TransactionFilterPreset } from './types';

export type FlowKind = 'in' | 'out' | 'save' | 'invest' | 'other';

export interface FlowNode {
  /** Stable across days and months, so a figure can animate from one to the other. */
  id: string;
  side: 'from' | 'to';
  kind: FlowKind;
  label: string;
  /** Fits a narrow window; same meaning as `label`. */
  shortLabel: string;
  /** Always positive: the side gives the direction. */
  amount: number;
  estimated: boolean;
  /** One sentence for amounts that need an explanation. */
  note?: string;
  transactionIds: string[];
  filter?: TransactionFilterPreset;
  /** Bought, but the money is still in the account: outside the sums of both sides. */
  isPending?: boolean;
  /** Tags inside "Outros gastos", the largest first. */
  parts?: { label: string; amount: number }[];
  /** Spending only: what the card moves between months, in this node. */
  card?: { later: number; earlier: number };
}

export type FlowGroupId =
  | 'g-INCOME'
  | 'g-INVEST'
  | 'g-RECURRING'
  | 'g-SPORADIC'
  | 'g-CASH'
  | 'g-CREDIT';
/** Two ways to gather the same spending: whether it repeats, or how it was paid. */
export type SpendingView = 'RHYTHM' | 'METHOD';

/** The wide bands between the items and the trunk. What is in none goes straight to the trunk. */
export interface FlowGroup {
  id: FlowGroupId;
  side: 'from' | 'to';
  /** Spending only: the view it belongs to. Each view holds all the spending. */
  view?: SpendingView;
  label: string;
  note?: string;
  amount: number;
  /** How much of each item is in it; spending with one tag can be in both. */
  links: { nodeId: string; amount: number }[];
  transactionIds: string[];
  filter?: TransactionFilterPreset;
}

/**
 * The card's rule: a purchase counts as spending on the day it is made, but only leaves the
 * account when its bill is paid. Until then it waits in one place; then it joins its tag.
 */
export interface CardCarry {
  /** Bought in the period, still to be paid at its end. */
  later: number;
  /** `later` by due date, oldest first. */
  bills: { dueDate: string; paidOn: string | null; amount: number; transactionIds: string[] }[];
  /** Bought before the period and paid in it. */
  earlier: number;
  /** Months of those purchases, and the day of the last payment. */
  earlierMonths: string[];
  earlierPaidOn: string;
}

export interface MoneyFlow {
  /** First month. The same as `month` unless several are added. */
  from: string;
  month: string;
  day: number;
  daysInMonth: number;
  /** Last day with something to tell: today, or the end of a past month. */
  lastDay: number;
  /** Sums of both sides are always equal, pending ones apart. */
  nodes: FlowNode[];
  groups: FlowGroup[];
  card: CardCarry;
  /** `spent` goes by the day of the purchase; `leftover` by the day the money moved. */
  totals: { income: number; spent: number; saved: number; invested: number; leftover: number };
  /**
   * What changed the balances without being income, spending or savings. With the change of each
   * account it adds up to the leftover.
   */
  outside: { label: string; amount: number }[];
  /** Every amount with its sign, before small ones are gathered and without the yield of the cofrinhos. */
  signed: ReadonlyMap<string, number>;
}

const MAIN_TAGS = 5;

export function getFlowLastDay(month: string, today: string = todayIso()): number {
  return month === today.slice(0, 7) ? Number(today.slice(8, 10)) : getDaysInMonth(month);
}

const getYield = (state: FinanceState, month: string, date: string): number =>
  round2(getCofrinhoIncomeYieldItems(state, month, date).reduce((sum, item) => sum + item.amount, 0));

type PartId = Exclude<ReconciliationPart['id'], 'HIDDEN'> | OutsideId;

/** One month as signed sums, so months can be added before anything is drawn. */
interface Ledger {
  /** By part, and what is neither salary, 13º nor FGTS by its tag. */
  income: Map<string, { label: string; amount: number; ids: string[] }>;
  /** Yield of the cofrinhos, also inside `saved`. */
  yieldIncome: number;
  tags: Map<string | null, { name: string; amount: number; ids: string[] }>;
  spent: number;
  saved: number;
  invested: number;
  /** Deposits and withdrawals behind `saved` and `invested`; the yield has none. */
  savedIds: string[];
  investedIds: string[];
  /** Positive when it raised the leftover, as in the reconciliation. */
  parts: Map<PartId, { label: string; amount: number; ids: string[] }>;
  unexplained: number;
}

const NO_RATES: FinanceState['benchmarks'] = [];

function getLedger(state: FinanceState, month: string, at: number, lastDay: number, today: string): Ledger {
  const isEnd = at === lastDay;
  const date = isEnd ? today : `${month}-${String(at).padStart(2, '0')}`;
  // Cofrinho balances are only known today, so a past day reads its yield from the full history,
  // and the rest without any rate: no yield is counted there.
  const view = isEnd ? state : { ...cutAfter(state, date), benchmarks: NO_RATES };

  const summary = getMonthlySummary(view, month, date);
  const known = getYield(state, month, date);
  const cut = isEnd ? known : 0;
  const { parts, unexplained } = getCashReconciliation(view, month, date);
  const cofrinhos = getMonthlyCofrinhoNetFlow(view, month);
  const { saved, invested } = splitPutAside(summary);
  const items = classifyMonthTransactions(view, month);
  const byId = new Map(
    [...items.map(({ tx }) => tx), ...(getTransactionsByMonth(view).get(month) ?? [])].map((tx) => [tx.id, tx])
  );
  return {
    income: splitIncome(
      view,
      byId,
      summary.incomeParts.filter((part) => part.id !== 'COFRINHO_YIELD')
    ),
    yieldIncome: known,
    tags: new Map(
      getTagBreakdown(view, month, 'EXPENSE').rows.map((row) => [
        row.isUntagged ? null : row.tagId,
        { name: row.name, amount: row.amount, ids: row.transactionIds },
      ])
    ),
    spent: summary.despesas,
    saved: round2(saved - cut + known),
    invested,
    savedIds: [...cofrinhos.savingsIds, ...cofrinhos.investedIds],
    investedIds: items.flatMap(({ tx, kind }) =>
      kind === 'APORTE' || kind === 'RESGATE' ? [tx.id] : []
    ),
    parts: splitParts(view, byId, parts),
    unexplained,
  };
}

type TransactionsById = ReadonlyMap<string, Transaction>;

/** Money that is not salary, 13º nor FGTS is named by its tag, not gathered. */
function splitIncome(state: FinanceState, byId: TransactionsById, parts: IncomePart[]): Ledger['income'] {
  const tags = new Map(state.tags.map((tag) => [tag.id, tag.name]));
  const income: Ledger['income'] = new Map();
  for (const part of parts) {
    if (part.id !== 'OTHER') {
      income.set(part.id, { label: part.label, amount: part.amount, ids: part.transactionIds });
      continue;
    }
    for (const id of part.transactionIds) {
      const tx = byId.get(id)!;
      const tag = tx.tagIds.find((tagId) => tags.has(tagId));
      const key = tag ? `TAG-${tag}` : 'OTHER';
      const row = income.get(key) ?? { label: tag ? tags.get(tag)! : 'Entradas sem tag', amount: 0, ids: [] };
      income.set(key, { ...row, amount: round2(row.amount + tx.amount), ids: [...row.ids, id] });
    }
  }
  return income;
}

/** Days between money that came by mistake and its return. */
const RETURN_DAYS = 7;

/** Hidden money that came and went back in the same account, as a cancelled Pix: nothing happened. */
function getReturned(list: Transaction[]): Set<string> {
  const returned = new Set<string>();
  const hidden = (id: OutsideId) => list.filter((tx) => getOutsideId(tx) === id);
  const exits = hidden('HIDDEN_OUT');
  for (const entry of hidden('HIDDEN_IN')) {
    const exit = exits
      .filter(
        (tx) =>
          !returned.has(tx.id) &&
          tx.accountId === entry.accountId &&
          Math.abs(tx.amount - entry.amount) < 0.005 &&
          daysBetween(tx.date, entry.date) <= RETURN_DAYS
      )
      .sort((a, b) => daysBetween(a.date, entry.date) - daysBetween(b.date, entry.date))[0];
    if (exit) returned.add(entry.id).add(exit.id);
  }
  return returned;
}

/** What no report counts comes as one sum; here each kind of it stands alone. */
function splitParts(state: FinanceState, byId: TransactionsById, parts: ReconciliationPart[]): Ledger['parts'] {
  const cards = getCardIds(state);
  const split: Ledger['parts'] = new Map();
  for (const part of parts) {
    if (part.id !== 'HIDDEN') {
      // The purchases have their own place; here only the payments are listed
      const ids =
        part.id === 'CARD_TIMING'
          ? part.transactionIds.filter((id) => !cards.has(byId.get(id)!.accountId))
          : part.transactionIds;
      split.set(part.id, { label: part.label, amount: part.amount, ids });
      continue;
    }
    const returned = getReturned(part.transactionIds.map((id) => byId.get(id)!));
    for (const id of part.transactionIds) {
      if (returned.has(id)) continue;
      const tx = byId.get(id)!;
      const key = getOutsideId(tx);
      const row = split.get(key) ?? { label: '', amount: 0, ids: [] };
      split.set(key, { ...row, amount: round2(row.amount - getBankCashEffect(tx)), ids: [...row.ids, id] });
    }
  }
  return split;
}

function addLedgers(list: Ledger[]): Ledger {
  if (list.length === 1) return list[0];
  const merge = <K, V extends { amount: number; ids: string[] }>(maps: Map<K, V>[]) => {
    const all = new Map<K, V>();
    for (const [key, item] of maps.flatMap((map) => [...map])) {
      const sum = all.get(key);
      all.set(key, sum ? { ...sum, amount: round2(sum.amount + item.amount), ids: [...sum.ids, ...item.ids] } : item);
    }
    return all;
  };
  const sum = (pick: (l: Ledger) => number) => round2(list.reduce((total, l) => total + pick(l), 0));
  return {
    income: merge(list.map((l) => l.income)),
    yieldIncome: sum((l) => l.yieldIncome),
    tags: merge(list.map((l) => l.tags)),
    spent: sum((l) => l.spent),
    saved: sum((l) => l.saved),
    invested: sum((l) => l.invested),
    savedIds: list.flatMap((l) => l.savedIds),
    investedIds: list.flatMap((l) => l.investedIds),
    parts: merge(list.map((l) => l.parts)),
    unexplained: sum((l) => l.unexplained),
  };
}

/** Where the month's money came from and where it went, as known at the end of `day`. */
export function getMoneyFlow(
  state: FinanceState,
  month: string,
  day?: number,
  today: string = todayIso()
): MoneyFlow {
  const lastDay = getFlowLastDay(month, today);
  const at = Math.min(Math.max(1, day ?? lastDay), lastDay);
  const ledger = getLedger(state, month, at, lastDay, today);
  const whole = at === lastDay ? ledger.tags : getLedger(state, month, lastDay, lastDay, today).tags;
  const from = `${month}-01`;
  return buildFlow(
    state,
    applyCard(state, ledger, from, dayOf(month, at), today),
    applyCard(state, { ...ledger, tags: whole }, from, dayOf(month, lastDay), today).tags,
    { from: month, month, day: at, lastDay, daysInMonth: getDaysInMonth(month) },
    [month],
    today
  );
}

/** Months from `from` to `to`, both included, oldest first. */
export function listMonths(from: string, to: string): string[] {
  const months: string[] = [];
  for (let month = from; month <= to; month = shiftMonth(month, 1)) months.push(month);
  return months;
}

/**
 * Several months as one. What only moves between months cancels out: a purchase on the card in
 * one and its bill in the next. `upTo` replays the period, stopping at the end of a month of it.
 */
export function getMoneyFlowForRange(
  state: FinanceState,
  from: string,
  to: string,
  upTo: string = to,
  today: string = todayIso()
): MoneyFlow {
  const months = listMonths(from, to);
  const ledgers = months.map((month) => {
    const lastDay = getFlowLastDay(month, today);
    return getLedger(state, month, lastDay, lastDay, today);
  });
  const last = getFlowLastDay(upTo, today);
  const count = Math.max(1, months.indexOf(upTo) + 1);
  return buildFlow(
    state,
    applyCard(state, addLedgers(ledgers.slice(0, count)), `${from}-01`, dayOf(upTo, last), today),
    applyCard(state, addLedgers(ledgers), `${from}-01`, dayOf(to, getFlowLastDay(to, today)), today).tags,
    { from, month: upTo, day: last, lastDay: last, daysInMonth: getDaysInMonth(upTo) },
    months.slice(0, count),
    today
  );
}

const dayOf = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;

interface CardPurchase {
  id: string;
  /** Where its spending counts. */
  month: string;
  date: string;
  dueDate: string;
  /** Null while its bill is not settled. */
  paidOn: string | null;
  /** Below zero for a refund. */
  amount: number;
  tagIds: string[];
}

const keepCardIds = createKeeper<ReadonlySet<string>>();
const getCardIds = (state: FinanceState): ReadonlySet<string> =>
  keepCardIds(state.accounts, [], () => new Set(state.accounts.filter((a) => a.type === 'CREDIT_CARD').map((a) => a.id)));

const keepCardMonths = createKeeper<ReadonlySet<string>>();
/** Months, in the reports, of what was bought on the cards in a month. */
const getCardMonths = (state: FinanceState, month: string): ReadonlySet<string> => {
  const list = getTransactionsByMonth(state).get(month) ?? [];
  const cards = getCardIds(state);
  const mode = state.preferences.creditCardReferenceMode;
  return keepCardMonths(
    list,
    [cards, mode],
    () => new Set(list.filter((tx) => cards.has(tx.accountId)).map((tx) => getTransactionEffectiveMonth(tx, mode)))
  );
};

/** When each bill is due and the day the money left for it, by card and month. */
type BillDays = ReadonlyMap<string, { dueDate: string; paidOn: string | null }>;

interface CardBills {
  days: BillDays;
  /** Months, in the reports, of the purchases whose bill was paid in each month. */
  paidIn: Map<string, Set<string>>;
}

const billKey = (accountId: string, month: string) => `${accountId}|${month}`;
const shareBillDays = createSharer<BillDays>(
  (a, b) =>
    a.size === b.size &&
    [...a].every(([key, days]) => days.dueDate === b.get(key)?.dueDate && days.paidOn === b.get(key)?.paidOn)
);
const billsByDay = keepByState(
  (_state: FinanceState) => new Map<string, CardBills>(),
  (state) => [state.accounts, state.preferences.creditCardReferenceMode]
);

const getCardBills = (state: FinanceState, today: string): CardBills =>
  getOrAdd(billsByDay(state), today, () => {
    const days = new Map<string, { dueDate: string; paidOn: string | null }>();
    const paidIn: CardBills['paidIn'] = new Map();
    const findPayments = getPaymentFinder(state);
    for (const { account, allBills } of getCreditCardInvoices(state, today.slice(0, 7), today)) {
      const credits = groupBy(
        (getTransactionsByAccount(state).get(account.id) ?? []).filter((tx) => tx.type === 'INCOME'),
        (tx) => tx.date
      );
      // The bank may take the money a day or two before the card confirms it
      const leftBank = (day: string) => {
        const amounts = (credits.get(day) ?? []).map((tx) => tx.amount);
        return (
          findPayments(day)
            .filter((tx) => amounts.some((amount) => Math.abs(amount - tx.amount) <= 0.05))
            .sort((a, b) => daysBetween(a.date, day) - daysBetween(b.date, day))[0]?.date ?? day
        );
      };
      for (const bill of allBills) {
        const paidOn = bill.paidOn ? leftBank(bill.paidOn) : null;
        days.set(billKey(account.id, bill.month), { dueDate: bill.dueDate, paidOn });
        if (!paidOn) continue;
        const months = getOrAdd(paidIn, paidOn.slice(0, 7), () => new Set());
        for (const tx of bill.transactions) {
          months.add(getTransactionEffectiveMonth(tx, state.preferences.creditCardReferenceMode));
        }
      }
    }
    return { days: shareBillDays(days), paidIn };
  });

const pickPayments = createPicker(
  (_state: FinanceState, cards: ReadonlySet<string>) => (tx) =>
    tx.isInternalTransfer && tx.type !== 'INCOME' && !cards.has(tx.accountId)
);

/** Money that left the accounts and is not spending, by its day. */
const getPaymentFinder = keepByPick(
  (state: FinanceState) => pickPayments(state, getCardIds(state)),
  (payments) => createDayFinder(payments, 2),
  (state) => [state.accounts]
);

const keepPurchases = createKeeper<CardPurchase[]>();

/** The purchases and refunds on the cards that count as spending in a month, with the day each was paid. */
function getCardPurchases(state: FinanceState, month: string, today: string): CardPurchase[] {
  const { days } = getCardBills(state, today);
  const items = classifyMonthTransactions(state, month);
  return keepPurchases(items, [days, state.accounts, state.tags], () => {
    const cards = new Map(state.accounts.filter((a) => a.type === 'CREDIT_CARD').map((a) => [a.id, a]));
    const tags = new Set(state.tags.map((tag) => tag.id));
    return items.flatMap(({ tx, kind, amount, tagIds }): CardPurchase[] => {
      const card = cards.get(tx.accountId);
      if (!card || (kind !== 'EXPENSE' && kind !== 'REFUND')) return [];
      const { dueDate, paidOn } = days.get(billKey(card.id, getBillMonth(tx, card)))!;
      return [
        {
          id: tx.id,
          month,
          date: tx.date,
          dueDate,
          paidOn: paidOn && paidOn < tx.date ? tx.date : paidOn,
          amount: kind === 'REFUND' ? -amount : amount,
          tagIds: tagIds.filter((id) => tags.has(id)),
        },
      ];
    });
  });
}

/** Purchases of the days from `start` to `end` still to be paid, and older ones paid in them. */
function findCarried(state: FinanceState, start: string, end: string, today: string) {
  // The spending of the open month already counts its installments that have a date ahead
  const booked = end === today ? `${end.slice(0, 7)}-31` : end;
  const { paidIn } = getCardBills(state, today);
  const months = new Set<string>();
  for (const month of listMonths(start.slice(0, 7), booked.slice(0, 7))) {
    getCardMonths(state, month).forEach((bought) => months.add(bought));
    paidIn.get(month)?.forEach((paid) => months.add(paid));
  }
  const all = [...months]
    .filter((month) => getCardMonths(state, month).size > 0)
    .sort()
    .flatMap((month) => getCardPurchases(state, month, today));
  const isPaid = (p: CardPurchase) => p.paidOn !== null && p.paidOn <= end;
  const laterList = all.filter((p) => p.date >= start && p.date <= booked && !isPaid(p));
  const earlierList = all.filter((p) => p.date < start && isPaid(p) && p.paidOn! >= start);
  return { laterList, earlierList, later: sumPurchases(laterList), earlier: sumPurchases(earlierList) };
}

const sumPurchases = (list: CardPurchase[]) => round2(list.reduce((total, p) => total + p.amount, 0));

/** Only how much the card moves out of, and into, some days. */
export function getCardTiming(
  state: FinanceState,
  start: string,
  end: string,
  today: string = todayIso()
): Pick<CardCarry, 'later' | 'earlier'> {
  const { later, earlier } = findCarried(state, start, end, today);
  return { later, earlier };
}

interface Carry extends CardCarry {
  laterList: CardPurchase[];
  earlierList: CardPurchase[];
  byTag: Map<string | null, { later: number; earlier: number }>;
}

/** What the card moves out of, and into, the days from `start` to `end`. */
export function getCardCarry(state: FinanceState, start: string, end: string, today: string = todayIso()): Carry {
  const { laterList, earlierList, later, earlier } = findCarried(state, start, end, today);

  const byTag: Carry['byTag'] = new Map();
  for (const [key, list] of [['later', laterList], ['earlier', earlierList]] as const) {
    for (const p of list) {
      for (const id of p.tagIds.length > 0 ? p.tagIds : [null]) {
        const tag = byTag.get(id) ?? { later: 0, earlier: 0 };
        tag[key] += p.amount / Math.max(1, p.tagIds.length);
        byTag.set(id, tag);
      }
    }
  }
  return {
    later,
    bills: [...new Set(laterList.map((p) => p.dueDate))].sort().map((dueDate) => {
      const list = laterList.filter((p) => p.dueDate === dueDate);
      return { dueDate, paidOn: list[0].paidOn, amount: sumPurchases(list), transactionIds: list.map((p) => p.id) };
    }),
    earlier,
    earlierMonths: [...new Set(earlierList.map((p) => p.date.slice(0, 7)))].sort(),
    earlierPaidOn: earlierList.map((p) => p.paidOn!).sort().at(-1) ?? '',
    laterList,
    earlierList,
    byTag,
  };
}

/** An odd cent divided between two tags rounds up on both; one of those tags gives it back. */
function settleCents(tags: Ledger['tags'], before: Ledger['tags'], spent: number) {
  const rows = [...tags];
  const extra = round2(rows.reduce((sum, [, row]) => sum + row.amount, 0) - spent);
  if (extra === 0 || Math.abs(extra) > 0.05) return;
  const uses = new Map<string, number>();
  for (const row of before.values()) for (const id of new Set(row.ids)) uses.set(id, (uses.get(id) ?? 0) + 1);
  const isShared = (id: string) => (uses.get(id) ?? 0) > 1;
  const shared = rows.filter(([id, row]) => [...row.ids, ...(before.get(id)?.ids ?? [])].some(isShared)).sort(([, a], [, b]) => b.amount - a.amount)[0];
  if (shared) tags.set(shared[0], { ...shared[1], amount: round2(shared[1].amount - extra) });
}

type CashLedger = Ledger & { carry: Carry };

/** Moves each purchase on the card from the day it was made to the day its bill was paid. */
function applyCard(state: FinanceState, ledger: Ledger, start: string, end: string, today: string): CashLedger {
  const carry = getCardCarry(state, start, end, today);
  const tags = new Map(ledger.tags);
  const later = new Set(carry.laterList.map((p) => p.id));
  for (const [id, moved] of carry.byTag) {
    const row = tags.get(id);
    const ids = [
      ...(row?.ids ?? []).filter((txId) => !later.has(txId)),
      ...carry.earlierList.filter((p) => (id === null ? p.tagIds.length === 0 : p.tagIds.includes(id))).map((p) => p.id),
    ];
    const amount = round2((row?.amount ?? 0) - moved.later + moved.earlier);
    if (ids.length === 0 && Math.abs(amount) < 0.05) tags.delete(id);
    else tags.set(id, { name: row?.name ?? state.tags.find((tag) => tag.id === id)?.name ?? 'Sem Tags', amount, ids });
  }

  settleCents(tags, new Map([...ledger.tags, ...[...tags].filter(([id]) => !ledger.tags.has(id))]), round2(ledger.spent - carry.later + carry.earlier));

  // Payments and purchases now meet in the same month; what remains has no match in the data
  const parts = new Map(ledger.parts);
  const timing = parts.get('CARD_TIMING');
  const unmatched = round2((timing?.amount ?? 0) + carry.later - carry.earlier);
  if (Math.abs(unmatched) < 0.005) parts.delete('CARD_TIMING');
  else {
    parts.set('CARD_TIMING', {
      label: timing?.label ?? '',
      amount: unmatched,
      ids: timing?.ids ?? [],
    });
  }
  return { ...ledger, tags, parts, carry };
}

/** `whole` holds the tags of the full period: its largest keep their place while days change. */
function buildFlow(
  state: FinanceState,
  ledger: CashLedger,
  whole: Ledger['tags'],
  period: Pick<MoneyFlow, 'from' | 'month' | 'day' | 'lastDay' | 'daysInMonth'>,
  months: string[],
  today: string
): MoneyFlow {
  const { spent, saved, invested, yieldIncome, carry } = ledger;
  const nodes: FlowNode[] = [];
  const add = (node: Omit<FlowNode, 'shortLabel' | 'estimated'> & Partial<FlowNode>) => {
    const amount = round2(node.amount);
    if (Math.abs(amount) < 0.005) return;
    nodes.push({ shortLabel: node.label, estimated: false, ...node, amount });
  };
  const base = { month: period.month, includeInternal: false, includeHidden: false };

  const only = (label: string, ids: string[]) => ({ ...base, only: { label, ids: [...new Set(ids)] } });

  for (const [id, part] of ledger.income) {
    add({
      id: `in-${id}`,
      side: 'from',
      kind: 'in',
      label: part.label,
      amount: part.amount,
      note:
        id === 'THIRTEENTH'
          ? 'Só acontece no fim do ano. Não conta como renda normal.'
          : id === 'FGTS'
            ? 'Saque único. Não conta como renda normal.'
            : undefined,
      transactionIds: part.ids,
      filter: only(part.label, part.ids),
    });
  }
  add({
    id: 'in-YIELD',
    side: 'from',
    kind: 'in',
    label: 'Rendimento dos cofrinhos',
    shortLabel: 'Rendimento',
    amount: yieldIncome,
    estimated: true,
    note: 'Estimado pelo CDI, já sem o imposto. O dinheiro continua no cofrinho.',
    transactionIds: [],
  });

  const mainTags = new Set(
    [...whole]
      .filter(([id, row]) => id !== null && row.amount > 0)
      .sort(([, a], [, b]) => b.amount - a.amount)
      .slice(0, MAIN_TAGS)
      .map(([id]) => id)
  );
  // A month with yield alone has nothing to open
  const moves = (label: string, ids: string[], kind: 'SAVED' | 'INVESTED', yielded: number) =>
    ids.length > 0 ? { ...base, only: { label, ids: [...new Set(ids)], put: { kind, yielded } } } : undefined;
  const rest = { amount: 0, ids: [] as string[], parts: [] as { label: string; amount: number }[], card: { later: 0, earlier: 0 } };
  for (const [id, row] of ledger.tags) {
    if (id === null || !mainTags.has(id) || row.amount <= 0) {
      rest.amount += row.amount;
      if (Math.abs(row.amount) >= 0.005) rest.parts.push({ label: id === null ? 'Sem tag' : row.name, amount: row.amount });
      rest.card.later += carry.byTag.get(id)?.later ?? 0;
      rest.card.earlier += carry.byTag.get(id)?.earlier ?? 0;
      rest.ids.push(...row.ids);
      continue;
    }
    add({
      id: `out-${id}`,
      side: 'to',
      kind: 'out',
      label: row.name,
      amount: row.amount,
      note: state.tags.find((tag) => tag.id === id)?.note || undefined,
      transactionIds: row.ids,
      card: carry.byTag.get(id),
      // The tag's own filter goes by the day of the purchase, not of the bill
      filter: carry.byTag.has(id) ? only(row.name, row.ids) : { ...base, flowScope: 'EXPENSE', tagId: id },
    });
  }
  add({
    id: 'out-REST',
    side: rest.amount < 0 ? 'from' : 'to',
    kind: 'out',
    label: rest.amount < 0 ? 'Estornos' : 'Outros gastos',
    amount: Math.abs(rest.amount),
    transactionIds: rest.ids,
    card: rest.card,
    parts: rest.parts
      .map((part) => ({ ...part, amount: rest.amount < 0 ? -part.amount : part.amount }))
      .sort((a, b) => b.amount - a.amount),
    filter: only(rest.amount < 0 ? 'Estornos' : 'Outros gastos', rest.ids),
  });
  if (carry.later > 0) {
    add({
      id: CARD_NODE,
      side: 'to',
      kind: 'out',
      label: 'Gastos no cartão',
      shortLabel: 'No cartão',
      amount: carry.later,
      isPending: true,
      transactionIds: carry.bills.flatMap((bill) => bill.transactionIds),
      filter: only('Gastos no cartão', carry.laterList.map((p) => p.id)),
    });
  }

  add({
    id: 'save',
    side: saved < 0 ? 'from' : 'to',
    kind: 'save',
    label: saved < 0 ? 'Retirado do guardado' : 'Guardado',
    shortLabel: saved < 0 ? 'Retirado' : 'Guardado',
    amount: Math.abs(saved),
    note: 'Depósitos menos retiradas dos seus cofrinhos, com o rendimento.',
    transactionIds: [],
    filter: moves(saved < 0 ? 'Retirado do guardado' : 'Guardado', ledger.savedIds, 'SAVED', ledger.yieldIncome),
  });
  add({
    id: 'invest',
    side: invested < 0 ? 'from' : 'to',
    kind: 'invest',
    label: invested < 0 ? 'Resgate de investimentos' : 'Investido',
    shortLabel: invested < 0 ? 'Resgate' : 'Investido',
    amount: Math.abs(invested),
    note: 'Compras menos resgates de ações, fundos, Tesouro, CDB e dólar. Cofrinho conta como Guardado.',
    transactionIds: [],
    filter: moves(invested < 0 ? 'Resgate de investimentos' : 'Investido', ledger.investedIds, 'INVESTED', 0),
  });

  for (const [id, part] of ledger.parts) {
    const side = part.amount < 0 ? 'from' : 'to';
    const words = describePart(id, side, part.label);
    add({
      id: `x-${id}`,
      side,
      kind: 'other',
      ...words,
      amount: Math.abs(part.amount),
      transactionIds: id === 'ACCOUNTS_CHANGE' ? [] : part.ids,
      filter: id !== 'ACCOUNTS_CHANGE' && part.ids.length > 0 ? only(words.label, part.ids) : undefined,
    });
  }
  if (Math.abs(ledger.unexplained) >= 0.005) {
    add({
      id: 'x-UNEXPLAINED',
      side: ledger.unexplained < 0 ? 'from' : 'to',
      kind: 'other',
      label: 'Falta explicar',
      amount: Math.abs(ledger.unexplained),
      note: 'Os lançamentos do período não explicam este valor.',
      transactionIds: [],
    });
  }
  const order: FlowKind[] = ['in', 'out', 'save', 'invest', 'other'];
  const place = (node: FlowNode) => (node.side === 'to' ? 0 : isInvestmentIncome(node) ? 1 : node.kind === 'in' ? 0 : 2);
  nodes.sort(
    (a, b) =>
      place(a) - place(b) ||
      // Last: its ribbon leaves from under the trunk, and would cross the others anywhere else
      Number(a.id === CARD_NODE) - Number(b.id === CARD_NODE) ||
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      Number(a.id === 'out-REST') - Number(b.id === 'out-REST') ||
      b.amount - a.amount
  );

  const income = round2([...ledger.income.values()].reduce((total, part) => total + part.amount, yieldIncome));
  return {
    ...period,
    nodes,
    groups: getGroups(nodes, getRecurringShares(state, [...months, ...carry.earlierList.map((p) => p.month)], today), getPaidShares(state, months, carry.earlierList), only),
    card: {
      later: carry.later,
      bills: carry.bills,
      earlier: carry.earlier,
      earlierMonths: carry.earlierMonths,
      earlierPaidOn: carry.earlierPaidOn,
    },
    totals: {
      income,
      spent,
      saved,
      invested,
      leftover: round2(income - spent - saved - invested + carry.later - carry.earlier),
    },
    outside: [
      ...[...ledger.parts].flatMap(([id, part]) =>
        id === 'ACCOUNTS_CHANGE' || Math.abs(part.amount) < 0.005
          ? []
          : [
              {
                label: describePart(id, part.amount < 0 ? 'from' : 'to', part.label).label,
                amount: part.amount,
              },
            ]
      ),
      ...(Math.abs(ledger.unexplained) >= 0.005 ? [{ label: 'Falta explicar', amount: ledger.unexplained }] : []),
    ],
    signed: new Map([
      ...[...ledger.income].map(([id, part]) => [`in-${id}`, part.amount] as const),
      ...[...ledger.tags].map(([id, row]) => [`${TAG}${id}`, row.amount] as const),
      [CARD_NODE, carry.later],
      ['save', round2(saved - ledger.yieldIncome)],
      ['invest', invested],
      ...[...ledger.parts].map(([id, part]) => [`x-${id}`, part.amount] as const),
      ['x-UNEXPLAINED', ledger.unexplained],
    ]),
  };
}

/** What the money itself earned, or came back from an investment, apart from what was received. */
export const isInvestmentIncome = (node: FlowNode) =>
  node.side === 'from' && ['in-YIELD', 'x-DIVIDENDS', 'x-INTEREST', 'invest'].includes(node.id);

type MethodId = 'g-CASH' | 'g-CREDIT';
const METHODS: { id: MethodId; label: string; note: string }[] = [
  { id: 'g-CASH', label: 'À vista', note: 'Pix, boletos e o que mais saiu direto da conta.' },
  { id: 'g-CREDIT', label: 'Cartão de crédito', note: 'Compras cuja fatura foi paga no período.' },
];
/** The bill of a card that is not connected: the app sees the payment, not the purchases. */
const CARD_BILL_TAG = 'tag-cartao-de-credito';

const getMethod = (tx: Transaction, cards: ReadonlySet<string>): MethodId =>
  cards.has(tx.accountId) || tx.tagIds.includes(CARD_BILL_TAG) ? 'g-CREDIT' : 'g-CASH';

type PaidShares = ReadonlyMap<string, { method: MethodId; amount: number }>;
/** How each expense of the months, or of a bill paid in them, was paid, and what it takes from each of its tags; a refund is below zero. */
function getPaidShares(state: FinanceState, months: string[], earlier: CardPurchase[]): PaidShares {
  const cards = getCardIds(state);
  const tags = new Set(state.tags.map((tag) => tag.id));
  const shares = new Map(
    earlier.map((p) => [p.id, { method: 'g-CREDIT' as MethodId, amount: p.amount / Math.max(1, p.tagIds.length) }])
  );
  for (const month of months) {
    // A month with bills and no date in it has nothing paid
    if (!getTransactionsByMonth(state).has(month)) continue;
    for (const { tx, kind, amount, tagIds } of classifyMonthTransactions(state, month)) {
      if (kind !== 'EXPENSE' && kind !== 'REFUND') continue;
      const parts = Math.max(1, tagIds.filter((id) => tags.has(id)).length);
      shares.set(tx.id, { method: getMethod(tx, cards), amount: (kind === 'REFUND' ? -amount : amount) / parts });
    }
  }
  return shares;
}

/** What each way of paying took from a node; together they are always the node. */
function splitByMethod(node: FlowNode, paid: PaidShares): Map<MethodId, number> {
  const sums = new Map<MethodId, number>();
  for (const id of node.transactionIds) {
    const share = paid.get(id);
    if (share) sums.set(share.method, (sums.get(share.method) ?? 0) + share.amount);
  }
  const list = [...sums].map(([id, sum]) => ({ id, sum: Math.max(0, round2(sum)) })).sort((a, b) => b.sum - a.sum);
  if (list.length === 0) list.push({ id: 'g-CASH', sum: 0 });
  // Cents of rounding, or a refund larger than what was paid the same way
  let extra = round2(node.amount - list.reduce((sum, item) => sum + item.sum, 0));
  for (const item of list) {
    const next = Math.max(0, round2(item.sum + extra));
    extra = round2(extra - (next - item.sum));
    item.sum = next;
  }
  return new Map(list.map(({ id, sum }) => [id, sum]));
}

/**
 * Spending from top to bottom, for the groups on screen: what is only in the first one, what is in
 * both, then what is only in the second. In any other order ribbons cross that did not need to.
 */
export function getDrawingOrder(nodes: FlowNode[], groups: FlowGroup[]): FlowNode[] {
  const [first, second] = groups.filter((g) => g.side === 'to').map((g) => new Set(g.links.map((l) => l.nodeId)));
  if (!second) return nodes;
  const band = (node: FlowNode) => (node.side === 'from' ? 0 : !second.has(node.id) ? (first.has(node.id) ? 1 : 4) : first.has(node.id) ? 2 : 3);
  return [...nodes].sort((a, b) => band(a) - band(b));
}

function getGroups(
  nodes: FlowNode[],
  recurring: ReadonlyMap<string, number> | null,
  paid: PaidShares,
  only: (label: string, ids: string[]) => TransactionFilterPreset
): FlowGroup[] {
  const build = (
    id: FlowGroupId,
    side: FlowGroup['side'],
    label: string,
    note: string | undefined,
    members: { node: FlowNode; amount: number; ids: string[] }[],
    view?: SpendingView
  ): FlowGroup[] => {
    const links = members.filter((m) => m.amount >= 0.005);
    if (links.length === 0) return [];
    const ids = [...new Set(links.flatMap((m) => m.ids))];
    return [
      {
        id,
        side,
        ...(view ? { view } : {}),
        label,
        note,
        amount: round2(links.reduce((sum, m) => sum + m.amount, 0)),
        links: links.map((m) => ({ nodeId: m.node.id, amount: m.amount })),
        transactionIds: ids,
        // The yield of the cofrinhos has no transactions, so a list would not add up to the group
        filter: id !== 'g-INVEST' && ids.length > 0 ? only(label, ids) : undefined,
      },
    ];
  };
  const all = (list: FlowNode[]) => list.map((node) => ({ node, amount: node.amount, ids: node.transactionIds }));
  const earned = nodes.filter(isInvestmentIncome);
  const groups = [
    ...build('g-INCOME', 'from', 'Renda', undefined, all(nodes.filter((n) => n.side === 'from' && n.kind === 'in' && !isInvestmentIncome(n)))),
    ...build(
      'g-INVEST',
      'from',
      'Investimentos',
      earned.some((n) => n.estimated) ? 'O rendimento dos cofrinhos é estimado.' : undefined,
      all(earned)
    ),
  ];
  const spent = nodes.filter((n) => n.side === 'to' && n.kind === 'out' && !n.isPending);
  const byMethod = spent.map((node) => ({ node, sums: splitByMethod(node, paid) }));
  for (const { id, label, note } of METHODS) {
    groups.push(
      ...build(
        id,
        'to',
        label,
        note,
        byMethod.map(({ node, sums }) => ({
          node,
          amount: sums.get(id) ?? 0,
          ids: node.transactionIds.filter((txId) => (paid.get(txId)?.method ?? 'g-CASH') === id),
        })),
        'METHOD'
      )
    );
  }
  if (!recurring) return groups;
  const spending = spent.map((node) => {
      const paid = round2(node.transactionIds.reduce((sum, id) => sum + (recurring.get(id) ?? 0), 0));
      // A cent of rounding is not a purchase
      const fixed = Math.abs(node.amount - paid) <= 0.02 ? node.amount : Math.min(paid, node.amount);
      return { node, fixed, loose: round2(node.amount - fixed) };
    });
  return [
    ...groups,
    ...build(
      'g-RECURRING',
      'to',
      'Recorrente',
      'O que você confirmou em Contas fixas.',
      spending.map(({ node, fixed }) => ({ node, amount: fixed, ids: node.transactionIds.filter((id) => recurring.has(id)) })),
      'RHYTHM'
    ),
    ...build(
      'g-SPORADIC',
      'to',
      'Esporádico',
      'O que não faz parte das suas recorrências.',
      spending.map(({ node, loose }) => ({ node, amount: loose, ids: node.transactionIds.filter((id) => !recurring.has(id)) })),
      'RHYTHM'
    ),
  ];
}

const TAG = 'out-';
const CARD_NODE = 'card';
/** Below this a difference is rounding, not money that moved. */
const NOTICEABLE = 0.05;

/**
 * What a node gained since `before`; negative when it shrank. Yield does not count: it comes
 * almost every day, and would hide what is really new.
 */
export function getNodeChange(before: MoneyFlow | null, now: MoneyFlow, node: FlowNode): number {
  if (node.id === 'in-YIELD' || node.id === 'x-INTEREST') return 0;
  const drawn = new Set(now.nodes.map((n) => n.id));
  const ids =
    node.id === 'out-REST'
      ? [...new Set([...now.signed.keys(), ...(before?.signed.keys() ?? [])])].filter(
          (id) => id.startsWith(TAG) && !drawn.has(id)
        )
      : [node.id];
  const change = ids.reduce((sum, id) => sum + (now.signed.get(id) ?? 0) - (before?.signed.get(id) ?? 0), 0);
  // On the left, money that is not income is an amount below zero
  const grown = round2(node.side === 'from' && node.kind !== 'in' ? -change : change);
  return Math.abs(grown) < NOTICEABLE ? 0 : grown;
}

/**
 * The same item in an earlier month; null when it was not there, or was on the other side.
 * "Outros gastos" holds other tags each month, so it compares the tags it has now.
 */
export function getNodeBefore(before: MoneyFlow, now: MoneyFlow, node: FlowNode): number | null {
  let amount = before.nodes.find((n) => n.id === node.id && n.side === node.side)?.amount ?? 0;
  if (node.kind === 'out' && !node.isPending) {
    const drawn = new Set(now.nodes.map((n) => n.id));
    const ids =
      node.id === 'out-REST'
        ? [...now.signed].flatMap(([id, value]) => (id.startsWith(TAG) && value !== 0 && !drawn.has(id) ? [id] : []))
        : [node.id];
    const sum = ids.reduce((total, id) => total + (before.signed.get(id) ?? 0), 0);
    amount = node.side === 'to' ? sum : -sum;
  }
  return amount >= 0.005 ? round2(amount) : null;
}

/** Amount of a node in each of the flows, below zero while it was on the other side. */
export function getNodeHistory(flows: MoneyFlow[], node: FlowNode): number[] {
  return flows.map((flow) => {
    const same = flow.nodes.find((n) => n.id === node.id);
    return same ? (same.side === node.side ? same.amount : -same.amount) : 0;
  });
}

/** What the month would have been without income that does not repeat, such as the 13º. */
export function getWithoutExtra(
  flow: MoneyFlow,
  node: FlowNode,
  referenceIncome: number
): { income: number; without: number; reference: number | null } | null {
  if (node.id !== 'in-THIRTEENTH' && node.id !== 'in-FGTS') return null;
  return {
    income: flow.totals.income,
    without: round2(flow.totals.income - node.amount),
    reference: referenceIncome > 0 ? round2(referenceIncome) : null,
  };
}

const NOT_INCOME = 'O app não conta como renda.';
const OUTSIDE_WORDS: Record<OutsideId, Pick<FlowNode, 'label' | 'shortLabel' | 'note'>> = {
  DIVIDENDS: { label: 'Dividendos', shortLabel: 'Dividendos', note: NOT_INCOME },
  INTEREST: { label: 'Rendimento das contas', shortLabel: 'Rendimento', note: `O que o banco pagou pelo dinheiro parado. ${NOT_INCOME}` },
  TAXES: { label: 'Impostos de resgates', shortLabel: 'Impostos', note: 'Descontados quando você resgatou um investimento.' },
  HIDDEN_IN: { label: 'Entradas ocultas', shortLabel: 'Ocultas', note: 'Entraram nas contas, mas estão fora dos relatórios.' },
  HIDDEN_OUT: { label: 'Saídas ocultas', shortLabel: 'Ocultas', note: 'Saíram das contas, mas estão fora dos relatórios.' },
};

function describePart(
  id: PartId,
  side: 'from' | 'to',
  label: string
): Pick<FlowNode, 'label' | 'shortLabel' | 'note'> {
  const from = side === 'from';
  if (id === 'CARD_TIMING') {
    return from
      ? {
          label: 'Fatura paga por fora',
          shortLabel: 'Paga por fora',
          note: 'A fatura foi paga, mas o dinheiro não aparece saindo das suas contas.',
        }
      : {
          label: 'Fatura sem compra',
          shortLabel: 'Sem compra',
          note: 'Parte do que foi pago na fatura não tem compra correspondente no app.',
        };
  }
  if (id === 'DEBT_PAID') {
    return {
      label: `Dívida paga: ${label.match(/\(([^)]+)\)/)?.[1] ?? 'outra pessoa'}`,
      shortLabel: 'Dívida paga',
      note: 'Não conta como gasto: você devolveu um dinheiro que devia.',
    };
  }
  if (id === 'THIRD_PARTY') {
    const owner = label.match(/\(([^)]+)\)/)?.[1] ?? 'outra pessoa';
    return {
      label: `Cofrinho de terceiros: ${owner}`,
      shortLabel: `Cofrinho: ${owner}`,
      note: from
        ? 'Não é renda sua. Voltou desse cofrinho para a sua conta.'
        : 'Não é gasto seu. Saiu da sua conta para esse cofrinho.',
    };
  }
  if (id === 'ACCOUNTS_CHANGE') {
    return from
      ? {
          label: 'Queda em conta corrente',
          shortLabel: 'Queda em conta',
          note: 'O saldo das suas contas diminuiu. Cofrinhos não entram aqui.',
        }
      : {
          label: 'Aumento em conta corrente',
          shortLabel: 'Aumento em conta',
          note: 'O saldo das suas contas cresceu. Cofrinhos não entram aqui.',
        };
  }
  if (id === 'UNPAIRED_INTERNAL') {
    return {
      label: from ? 'Veio de outra conta sua' : 'Foi para outra conta sua',
      shortLabel: 'Outra conta sua',
      note: from
        ? 'Chegou de uma conta sua, mas a saída correspondente não aparece.'
        : 'Enviado para uma conta sua, mas a entrada correspondente não aparece.',
    };
  }
  return OUTSIDE_WORDS[id];
}
