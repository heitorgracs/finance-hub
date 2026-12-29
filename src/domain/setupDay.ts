import { classifyMonthTransactions, round2 } from './calculations';
import { AVERAGE_MONTHS } from './goals';
import { todayIso } from './localDate';
import { getPayeeKey, groupByPayee, type PayeeGroup } from './payeeGroups';
import { getRecurringShares } from './recurrences';
import type { SetupAnswers, SetupMonth } from './setupAnswers';
import { getOrAdd } from './stateCache';
import type { FinanceState, Transaction } from './types';

export interface DayPayee extends PayeeGroup {
  /** What it takes from a month. */
  value: number;
  purchases: { id: string; date: string; text: string; amount: number }[];
}
export interface DayGroup {
  /** Null for spending without a tag. */
  tagId: string | null;
  name: string;
  value: number;
  count: number;
  payees: DayPayee[];
}

/** The day to day by tag, and inside each one by who was paid. Adds up to the average of the month. */
export function getDayGroups(month: SetupMonth, today: string = todayIso()): { groups: DayGroup[]; isPartial: boolean } {
  const state = month.preview;
  const whole = month.room.history.slice(-AVERAGE_MONTHS).map((m) => m.month);
  // Without a whole month, what there is so far
  const months = whole.length > 0 ? whole : [today.slice(0, 7)];
  const recurring = getRecurringShares(state, months, today);
  const names = new Map(state.tags.map((t) => [t.id, t.name]));
  const found = new Map<string | null, { tx: Transaction; amount: number }[]>();
  for (const m of months) {
    for (const { tx, kind, amount, tagIds } of classifyMonthTransactions(state, m)) {
      if ((kind !== 'EXPENSE' && kind !== 'REFUND') || tx.date > today || recurring?.has(tx.id)) continue;
      const known = tagIds.filter((id) => names.has(id));
      const part = (kind === 'REFUND' ? -amount : amount) / Math.max(1, known.length);
      for (const id of known.length > 0 ? known : [null]) getOrAdd(found, id, () => []).push({ tx, amount: part });
    }
  }
  const groups = [...found]
    .map(([tagId, list]): DayGroup => {
      const amounts = new Map(list.map(({ tx, amount }) => [tx.id, amount]));
      return {
        tagId,
        name: tagId === null ? 'Sem tag' : names.get(tagId)!,
        value: round2(Math.max(0, list.reduce((sum, i) => sum + i.amount, 0)) / months.length),
        count: list.length,
        payees: groupByPayee(list)
          .filter((g) => g.total > 0)
          .map(({ items, ...g }) => ({
            ...g,
            value: g.total / months.length,
            purchases: items
              .map((tx) => ({ id: tx.id, date: tx.date, text: tx.pluggyOriginal?.description ?? tx.description, amount: amounts.get(tx.id)! }))
              .sort((a, b) => b.date.localeCompare(a.date)),
          })),
      };
    })
    .filter((g) => g.value > 0)
    .sort((a, b) => Number(a.tagId === null) - Number(b.tagId === null) || b.value - a.value);
  return { groups, isPartial: whole.length === 0 };
}

/** Every purchase, in any month, that goes with a name inside a tag: the ones shown and the ones before and after them. */
export function getPayeeIds(state: FinanceState, payee: DayPayee, tagId: string | null): string[] {
  const names = new Set(state.tags.map((t) => t.id));
  const shown = new Set(payee.ids);
  return state.transactions
    .filter((tx) => {
      if (shown.has(tx.id)) return true;
      const has = tagId === null ? !tx.tagIds.some((id) => names.has(id)) : tx.tagIds.includes(tagId);
      return tx.type === 'EXPENSE' && !tx.isInternalTransfer && has && getPayeeKey(tx) === payee.key;
    })
    .map((tx) => tx.id);
}

/** Another tag for these purchases, or none. `state` is the saved one: what already had a tag there is moved. */
export function moveToTag(state: FinanceState, answers: SetupAnswers, ids: string[], from: string | null, to: string | null): Pick<SetupAnswers, 'picked' | 'moved'> {
  const names = new Set(state.tags.map((t) => t.id));
  const byId = new Map(state.transactions.map((t) => [t.id, t]));
  const picked = { ...answers.picked };
  const moved = { ...answers.moved };
  for (const id of ids) {
    const saved = byId.get(id)?.tagIds.filter((t) => names.has(t)) ?? [];
    if (saved.length === 0) {
      picked[id] = to ?? '';
      continue;
    }
    const first = moved[id]?.from ?? (from && saved.includes(from) ? from : saved[0]);
    if (first === to) delete moved[id];
    else moved[id] = { from: first, to };
  }
  return { picked, moved };
}
