import {
  classifyMonthTransactions,
  createCofrinhoResolver,
  getCofrinhoIncomeYieldItems,
  getCofrinhoMovement,
  round2,
  shiftMonth,
} from './calculations';
import { getBankCashEffect } from './reconciliation';
import { createPicker } from './stateCache';
import type { B3Position, CofrinhoSnapshot, FinanceState, FinancialAccount, Transaction } from './types';

export function shiftDay(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** An installment was owed since the purchase, months before its own date. */
const boughtOn = (tx: Transaction): string =>
  tx.installment
    ? `${shiftMonth(tx.date.slice(0, 7), 1 - tx.installment.current)}${tx.date.slice(7, 10)}`
    : tx.date.slice(0, 10);

/** Estimated yield of one cofrinho after `date`, whether or not it counts as income. */
function getYieldSince(state: FinanceState, snap: CofrinhoSnapshot, date: string, until: string): number {
  const isIt = (other: CofrinhoSnapshot) => other === snap && !snap.excludeFromTotals;
  const upTo = (month: string, day: string) =>
    getCofrinhoIncomeYieldItems(state, month, day, isIt).reduce((sum, item) => sum + item.amount, 0);
  let total = -upTo(date.slice(0, 7), date);
  for (let month = date.slice(0, 7); month <= until.slice(0, 7); month = shiftMonth(month, 1)) {
    total += upTo(month, until);
  }
  return total;
}

/** Close of `date`, or of the last trading day before it, if the saved prices reach it. */
export function getCloseAt(position: Pick<B3Position, 'closes'>, date: string): number | null {
  return position.closes?.filter((c) => c.date <= date).at(-1)?.price ?? null;
}

const getCardIds = (accounts: FinancialAccount[]) =>
  new Set(accounts.filter((a) => a.type === 'CREDIT_CARD').map((a) => a.id));

const pickBetween = createPicker(
  (_state: FinanceState, after: string, until: string) => (tx) => tx.date.slice(0, 10) > after && tx.date.slice(0, 10) <= until
);
const pickUntil = createPicker((_state: FinanceState, date: string, accounts: FinancialAccount[]) => {
  const cards = getCardIds(accounts);
  return (tx) => (cards.has(tx.accountId) ? boughtOn(tx) : tx.date.slice(0, 10)) <= date;
});

/**
 * The state as it was at the end of a past day, so that the same calculations can be run on it.
 * Balances are today's with every later movement undone; the cofrinhos also lose the estimated
 * yield since then. Null when the transactions do not reach that day.
 */
export function getStateAt(state: FinanceState, date: string, today: string): FinanceState | null {
  if (!state.transactions.some((tx) => tx.date.slice(0, 10) <= date)) return null;
  const cards = getCardIds(state.accounts);
  const later = pickBetween(state, date, today);

  const resolve = createCofrinhoResolver(state.cofrinhos);
  const cofrinhos = (state.cofrinhos ?? []).map((snap) => {
    const balanceDate = snap.lastUpdatedDate?.slice(0, 10) || today;
    if (balanceDate <= date) return snap;
    const moved = later.reduce((sum, tx) => {
      const movement = tx.date.slice(0, 10) <= balanceDate ? getCofrinhoMovement(tx) : null;
      return movement && resolve(movement.rawName)?.id === snap.id ? sum + movement.flow : sum;
    }, 0);
    const balance = snap.currentBalance - moved - getYieldSince(state, snap, date, balanceDate);
    return { ...snap, currentBalance: round2(Math.max(0, balance)) };
  });
  const own = (list: CofrinhoSnapshot[]) =>
    list.reduce((sum, c) => (c.excludeFromTotals ? sum : sum + c.currentBalance), 0);
  let undone = round2(own(state.cofrinhos ?? []) - own(cofrinhos));

  return {
    ...state,
    cofrinhos,
    accounts: state.accounts.map((account) => {
      if (cards.has(account.id)) return account;
      const cash = later.reduce((sum, tx) => (tx.accountId === account.id ? sum + getBankCashEffect(tx) : sum), 0);
      // The cofrinhos do not say which account holds them; only the sum of the reserves is used
      const reserves = account.reservesBalance > 0 ? round2(account.reservesBalance - undone) : account.reservesBalance;
      if (account.reservesBalance > 0) undone = 0;
      return { ...account, availableBalance: round2(account.availableBalance - cash), reservesBalance: reserves };
    }),
    transactions: pickUntil(state, date, state.accounts),
    b3Positions: state.b3Positions.map((position) => {
      const price = position.closes ? getCloseAt(position, date) : null;
      return price === null ? position : { ...position, currentPrice: price, netValue: round2(position.quantity * price) };
    }),
  };
}

/** Money sent to the stock exchange after `date`, already out of the accounts it came from. */
export function getInvestedSince(state: FinanceState, date: string, today: string): number {
  let total = 0;
  const end = shiftMonth(today.slice(0, 7), 1);
  for (let month = shiftMonth(date.slice(0, 7), -1); month <= end; month = shiftMonth(month, 1)) {
    for (const { tx, kind, amount } of classifyMonthTransactions(state, month)) {
      const day = tx.date.slice(0, 10);
      if (day <= date || day > today) continue;
      if (kind === 'APORTE') total += amount;
      if (kind === 'RESGATE') total -= amount;
    }
  }
  return round2(total);
}
