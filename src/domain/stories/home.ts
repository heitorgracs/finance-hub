import {
  classifyMonthTransactions,
  getCreditCardInvoices,
  getMonthlySummary,
  getNetWorthSnapshot,
  round2,
  shiftMonth,
  type CreditCardBillWithPayments,
  type NetWorthSnapshot,
} from '../calculations';
import { todayIso } from '../localDate';
import { getCloseAt, getInvestedSince, getStateAt, shiftDay } from '../past';
import { getEssentialCost, type EssentialCost } from '../recurrences';
import type { FinanceState } from '../types';

/** Every fact of Home is compared over the same stretch, whatever the day of the month. */
export const COMPARE_DAYS = 30;

const SPENDING_WINDOW_MONTHS = 2;

/** Spending of a stretch of days, refunds already out, by the day of each purchase. */
export function getSpendingBetween(state: FinanceState, from: string, to: string): number {
  // A purchase may belong to the month of its bill, not of its day
  const end = shiftMonth(to.slice(0, 7), SPENDING_WINDOW_MONTHS);
  let total = 0;
  for (let month = shiftMonth(from.slice(0, 7), -1); month <= end; month = shiftMonth(month, 1)) {
    for (const { tx, kind, amount } of classifyMonthTransactions(state, month)) {
      const day = tx.date.slice(0, 10);
      if (day < from || day > to) continue;
      if (kind === 'EXPENSE') total += amount;
      if (kind === 'REFUND') total -= amount;
    }
  }
  return round2(total);
}

const RUNWAY_MONTHS = 3;
/** Past this the number says nothing more. */
const MAX_ESSENTIAL_MONTHS = 240;

export interface SavingsRunway {
  /** Own cofrinhos only. */
  balance: number;
  monthlySpending: number;
  /** Months the average was taken from, oldest first. */
  months: string[];
  /** One decimal. */
  covers: number;
  /** Paying only essential bills and installments already bought. Null until a bill is marked as essential. */
  essential: (EssentialCost & { covers: number }) | null;
}

/** Pays month after month from the next one, as bills and installments end. */
function getEssentialRunway(state: FinanceState, balance: number, today: string): SavingsRunway['essential'] {
  const cost = getEssentialCost(state, today);
  if (cost.bills.length === 0) return null;
  let left = balance;
  let covers = MAX_ESSENTIAL_MONTHS;
  for (let i = 0; i < MAX_ESSENTIAL_MONTHS; i++) {
    const month = shiftMonth(today.slice(0, 7), i + 1);
    const due = cost.bills
      .filter((b) => !b.endsOn || month <= b.endsOn)
      .reduce((sum, b) => sum + b.monthly, cost.installments.get(month) ?? 0);
    if (due > left) {
      covers = i + left / due;
      break;
    }
    left -= due;
  }
  return { ...cost, covers: Math.round(covers * 10) / 10 };
}

/** How many months of spending the cofrinhos hold, by the average of the last complete months. */
export function getSavingsRunway(state: FinanceState, today: string = todayIso()): SavingsRunway | null {
  const balance = round2(
    (state.cofrinhos ?? []).filter((c) => !c.excludeFromTotals).reduce((sum, c) => sum + c.currentBalance, 0)
  );
  const spent = Array.from({ length: RUNWAY_MONTHS }, (_, i) => shiftMonth(today.slice(0, 7), i - RUNWAY_MONTHS))
    .map((month) => ({ month, total: getMonthlySummary(state, month, today).despesas }))
    .filter((m) => m.total > 0);
  if (balance <= 0 || spent.length === 0) return null;
  const monthlySpending = round2(spent.reduce((sum, m) => sum + m.total, 0) / spent.length);
  return {
    balance,
    monthlySpending,
    months: spent.map((m) => m.month),
    covers: Math.round((balance / monthlySpending) * 10) / 10,
    essential: getEssentialRunway(state, balance, today),
  };
}

/** The bill to pay next: closed and not paid yet, or the one still open. */
export function getNextBill(state: FinanceState, today: string): CreditCardBillWithPayments | null {
  return (
    getCreditCardInvoices(state, today.slice(0, 7), today)
      .flatMap((group) => group.openBill ?? [])
      .filter((b) => b.remainingAmount > 0)
      .sort((a, b) => a.month.localeCompare(b.month))[0] ?? null
  );
}

export interface HomeFacts {
  /** The day everything is compared with. */
  since: string;
  worth: NetWorthSnapshot;
  /** Null when some part of it is not known for that day; `worthMissing` says which. */
  worthBefore: number | null;
  worthMissing: 'HISTORY' | 'PRICES' | 'DEBTS' | null;
  bill: CreditCardBillWithPayments | null;
  billBefore: CreditCardBillWithPayments | null;
  /** Of the last 30 days, and of the 30 before them. */
  spent: number;
  spentBefore: number | null;
  runway: SavingsRunway | null;
  runwayBefore: SavingsRunway | null;
}

export function getHomeFacts(state: FinanceState, today: string = todayIso()): HomeFacts {
  const since = shiftDay(today, -COMPARE_DAYS);
  const past = getStateAt(state, since, today);
  const shares = state.b3Positions.filter((p) => p.quantity !== 0 && p.assetClass !== 'RENDA_FIXA');
  const worthMissing = !past
    ? 'HISTORY'
    : state.debts.some((d) => d.status === 'ACTIVE')
      ? 'DEBTS'
      : shares.some((p) => getCloseAt(p, since) === null)
        ? 'PRICES'
        : null;
  const windowStart = shiftDay(since, 1 - COMPARE_DAYS);
  const reaches = state.transactions.some((tx) => tx.date.slice(0, 10) <= windowStart);
  return {
    since,
    worth: getNetWorthSnapshot(state, today.slice(0, 7), today),
    // Shares bought since then were still money in an account
    worthBefore:
      past && !worthMissing
        ? round2(getNetWorthSnapshot(past, since.slice(0, 7), since).netWorth - getInvestedSince(state, since, today))
        : null,
    worthMissing,
    bill: getNextBill(state, today),
    billBefore: past && getNextBill(past, since),
    spent: getSpendingBetween(state, shiftDay(since, 1), today),
    spentBefore: reaches ? getSpendingBetween(state, windowStart, since) : null,
    runway: getSavingsRunway(state, today),
    runwayBefore: past && getSavingsRunway(past, since),
  };
}

/** "4,2% a mais que há 30 dias". Null when there is nothing to compare with. */
export function getChangeText(now: number, before: number | null | undefined): string | null {
  if (before === null || before === undefined || before <= 0) return null;
  const percent = (now / before - 1) * 100;
  const size = Math.abs(percent);
  if (size < 0.05) return `igual a ${COMPARE_DAYS} dias atrás`;
  const shown = size.toLocaleString('pt-BR', { maximumFractionDigits: size < 100 ? 1 : 0 });
  return `${shown}% a ${percent > 0 ? 'mais' : 'menos'} que há ${COMPARE_DAYS} dias`;
}
