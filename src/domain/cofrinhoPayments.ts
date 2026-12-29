import { createCofrinhoResolver, getCofrinhoMovement, getCofrinhoMoves, round2 } from './calculations';
import type { CofrinhoSnapshot, FinanceState, Transaction } from './types';

/**
 * A payment made straight from a cofrinho is kept as the two things it is: money that left the
 * cofrinho and a purchase. They cancel out in the account, so its balance does not change.
 */

/** The account the bank keeps the cofrinho in. */
export function getCofrinhoAccountId(state: Pick<FinanceState, 'accounts'>, cofrinho: CofrinhoSnapshot): string | undefined {
  const banks = state.accounts.filter((a) => a.type !== 'CREDIT_CARD');
  return (
    banks.find((a) => cofrinho.pluggyReserveId && a.reserves?.some((r) => r.id === cofrinho.pluggyReserveId)) ??
    banks.find((a) => a.reservesBalance > 0) ??
    banks[0]
  )?.id;
}

/** Cofrinhos the user can pay from. */
export const getPayingCofrinhos = (state: Pick<FinanceState, 'cofrinhos'>): CofrinhoSnapshot[] =>
  (state.cofrinhos ?? []).filter((c) => !c.excludeFromTotals && !c.closed);

/** The purchase and the withdrawal that paid it, each pointing to the other. */
export function linkCofrinhoPayment(expense: Transaction, cofrinho: CofrinhoSnapshot, withdrawalId: string): [Transaction, Transaction] {
  return [
    { ...expense, cofrinhoPairId: withdrawalId },
    {
      id: withdrawalId,
      accountId: expense.accountId,
      description: `Dinheiro retirado ${cofrinho.name}`,
      amount: expense.amount,
      type: 'INCOME',
      date: expense.date,
      bucketId: null,
      tagIds: [],
      isInternalTransfer: true,
      isHiddenFromReports: false,
      cashFlowCategory: 'INTERNAL',
      cofrinhoPairId: expense.id,
    },
  ];
}

/** After one half was edited, the other keeps the same value, day and account. */
export function followCofrinhoPair(transactions: Transaction[], ids: ReadonlySet<string>): Transaction[] {
  const edited = new Map(
    transactions.flatMap((tx) => (ids.has(tx.id) && tx.cofrinhoPairId ? [[tx.cofrinhoPairId, tx] as const] : []))
  );
  if (edited.size === 0) return transactions;
  return transactions.map((tx) => {
    const other = ids.has(tx.id) ? undefined : edited.get(tx.id);
    if (!other || tx.cofrinhoPairId !== other.id) return tx;
    const { amount, date, accountId } = other;
    return tx.amount === amount && tx.date === date && tx.accountId === accountId ? tx : { ...tx, amount, date, accountId };
  });
}

/** The same ids with the other half of each payment: one without the other would change a balance. */
export function withCofrinhoPairs(transactions: readonly Transaction[], ids: ReadonlySet<string>): Set<string> {
  const all = new Set(ids);
  for (const tx of transactions) if (ids.has(tx.id) && tx.cofrinhoPairId) all.add(tx.cofrinhoPairId);
  return all;
}

/** Name of the cofrinho that paid it. */
export function getPaidFrom(state: FinanceState, tx: Transaction): string | null {
  const other = tx.type === 'EXPENSE' && tx.cofrinhoPairId ? state.transactions.find((t) => t.id === tx.cofrinhoPairId) : undefined;
  const movement = other && getCofrinhoMovement(other);
  return movement ? (createCofrinhoResolver(state.cofrinhos)(movement.rawName)?.name ?? movement.rawName) : null;
}

/** Below this it can be a rounding of the bank. */
const MIN_GAP = 1;

/**
 * By cofrinho, the least that left it without a record: more went in than its balance shows, and
 * yield only adds to it. Movements of the day of the balance count in whichever way explains more.
 */
export function getCofrinhoGaps(state: FinanceState): Map<string, number> {
  const resolve = createCofrinhoResolver(state.cofrinhos);
  const sums = new Map<string, { before: number; until: number }>();
  for (const { tx, movement } of getCofrinhoMoves(state)) {
    const snap = resolve(movement.rawName);
    const [date, last] = [tx.date.slice(0, 10), snap?.lastUpdatedDate?.slice(0, 10) ?? ''];
    if (!snap || date > last) continue;
    const sum = sums.get(snap.id) ?? { before: 0, until: 0 };
    sum.until += movement.flow;
    // On that day only what lowers the expected balance is taken for granted
    if (date < last || movement.flow < 0) sum.before += movement.flow;
    sums.set(snap.id, sum);
  }
  const gaps = new Map<string, number>();
  for (const snap of getPayingCofrinhos(state)) {
    const sum = sums.get(snap.id);
    const gap = sum ? round2(Math.min(sum.before, sum.until) - snap.currentBalance) : 0;
    if (gap >= MIN_GAP && gap > (snap.ignoredGap ?? 0) + 0.005) gaps.set(snap.id, gap);
  }
  return gaps;
}
