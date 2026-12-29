import { classifyMonthTransactions, getMonthlySummary, round2 } from './calculations';
import { AVERAGE_MONTHS, median } from './goals';
import { todayIso } from './localDate';
import { getPayeeKey, groupByPayee } from './payeeGroups';
import { getFullPayeeName, getRecurringShares } from './recurrences';
import type { SetupMonth } from './setupAnswers';

const SHOWN = 6;
/** A payee of a single month is out of the common from this part of the usual purchases on. */
const RARE = 0.25;

export type LeftPartId = 'bills' | 'buys' | 'rare' | 'aside' | 'kept';
type Parts = Record<LeftPartId, number> & { income: number };
export interface LeftMonth extends Parts {
  month: string;
  /** What came in and was not spent: put aside, invested or still in the account. */
  left: number;
  /** Who received the purchases out of the common of this month, the largest first. */
  rareNames: string[];
  isCounted: boolean;
  /** Almost nothing came in: the records may be missing, so it is not a month to learn from. */
  isOdd: boolean;
}
export interface ExtraReceipt {
  id: string;
  date: string;
  name: string;
  amount: number;
  /** The user said it is no income, such as a loan or money given back. */
  isOut: boolean;
}
export interface MonthsLeft {
  /** Oldest first. */
  list: LeftMonth[];
  /** Of the counted months. */
  average: Parts & { left: number; rareNames: string[] };
  extras: ExtraReceipt[];
  /** No whole month yet: only what there is of this one. */
  isPartial: boolean;
}

/** What came in and what went out, month by month. No tag is needed. */
export function getMonthsLeft(
  { preview: state, room }: Pick<SetupMonth, 'preview' | 'room'>,
  income: number,
  /** Payees of the confirmed incomes: what comes from anyone else is extra. */
  incomeKeys: readonly string[],
  outside: Readonly<Record<string, boolean>> = {},
  today: string = todayIso()
): MonthsLeft {
  const whole = room.history.slice(-SHOWN);
  const isPartial = whole.length === 0;
  const months = isPartial ? [today.slice(0, 7)] : whole.map((m) => m.month);
  const known = new Set(incomeKeys);
  const recurring = getRecurringShares(state, months, today);
  const items = months.map((month) => classifyMonthTransactions(state, month).filter(({ tx }) => tx.date <= today));
  const spending = items.map((list) =>
    list.flatMap(({ tx, kind, amount }) => (kind === 'EXPENSE' ? [{ tx, amount }] : kind === 'REFUND' ? [{ tx, amount: -amount }] : []))
  );
  const groups = groupByPayee(spending.flat().filter(({ tx }) => !recurring?.has(tx.id)));
  const usual = groups.reduce((sum, g) => sum + g.total, 0) / months.length;
  const rare = new Map(months.length < 2 ? [] : groups.filter((g) => g.months === 1 && g.total > 0 && g.total >= usual * RARE).map((g) => [g.key, g.name]));

  const extras = items.flatMap((list) =>
    list
      .filter(({ tx, kind }) => kind === 'INCOME' && !known.has(getPayeeKey(tx)))
      .map(({ tx, amount }): ExtraReceipt => ({ id: tx.id, date: tx.date, name: getFullPayeeName(tx) || tx.description, amount, isOut: outside[tx.id] === true }))
  );
  const read = months.map((month, i) => {
    const s = getMonthlySummary(state, month, today);
    const out = extras.filter((e) => e.isOut && e.date.startsWith(month)).reduce((sum, e) => sum + e.amount, 0);
    let bills = 0;
    const unusual = new Map<string, number>();
    for (const { tx, amount } of spending[i]) {
      if (recurring?.has(tx.id)) bills += amount;
      else if (rare.has(getPayeeKey(tx))) unusual.set(getPayeeKey(tx), (unusual.get(getPayeeKey(tx)) ?? 0) + amount);
    }
    const odd = [...unusual].sort((a, b) => b[1] - a[1]);
    const oddTotal = odd.reduce((sum, [, amount]) => sum + amount, 0);
    const came = round2(s.receitas - out);
    const left = round2(came - s.despesas);
    const aside = round2(s.investimentos + s.guardado);
    return { month, income: came, bills: round2(bills), rare: round2(oddTotal), rareNames: odd.map(([key]) => rare.get(key)!), buys: round2(s.despesas - bills - oddTotal), aside, kept: round2(left - aside), left };
  });
  const expected = income > 0 ? income : median(read.map((m) => m.income));
  const isOdd = (m: { income: number }) => !isPartial && m.income < expected / 2;
  const good = read.filter((m) => !isOdd(m));
  const counted = new Set((good.length > 0 ? good : read).slice(-AVERAGE_MONTHS).map((m) => m.month));
  const list = read.map((m) => ({ ...m, isOdd: isOdd(m), isCounted: counted.has(m.month) }));
  const mean = (valueOf: (m: LeftMonth) => number) => round2(list.reduce((sum, m) => (m.isCounted ? sum + valueOf(m) : sum), 0) / Math.max(1, counted.size));
  return {
    list,
    average: {
      income: mean((m) => m.income), bills: mean((m) => m.bills), buys: mean((m) => m.buys), rare: mean((m) => m.rare),
      aside: mean((m) => m.aside), kept: mean((m) => m.kept), left: mean((m) => m.left),
      rareNames: list.flatMap((m) => (m.isCounted ? m.rareNames : [])),
    },
    extras: extras.sort((a, b) => b.amount - a.amount),
    isPartial,
  };
}
