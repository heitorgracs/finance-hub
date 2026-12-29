import { classifyMonthTransactions, round2, shiftMonth } from './calculations';
import { median } from './goals';
import { addDays, getBusinessDays, getDayNumber, getNextBusinessDay, isBankHoliday } from './localDate';
import { getPayeeKey, groupByPayee } from './payeeGroups';
import type { FinanceState, IncomePayment, IncomePlan, Transaction } from './types';

/* --------------------------------------------------------------------------
 * When an income arrives
 * ------------------------------------------------------------------------ */

/** A working day after any month has ended means the last one. */
export const LAST_WORKING_DAY = 31;

const lastDayOf = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const dateIn = (month: string, day: number) => `${month}-${String(Math.min(day, lastDayOf(month))).padStart(2, '0')}`;
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** The date itself when banks open on it, or the last day before it when they did. */
const orBefore = (date: string) => getBusinessDays(date.slice(0, 7)).filter((d) => d <= date).at(-1) ?? date;

/**
 * The day the money should be in the account. For a salary, Saturday counts as a working day, but no bank
 * pays on it: the 5th working day that falls on one, like any date without banks, is paid before.
 */
export function getPayDate(month: string, { day, isBusiness }: Pick<IncomePayment, 'day' | 'isBusiness'>): string {
  if (!isBusiness) return orBefore(dateIn(month, day));
  let count = 0;
  for (let d = 1; d <= lastDayOf(month); d += 1) {
    const date = dateIn(month, d);
    if (weekdayOf(date) === 0 || isBankHoliday(date)) continue;
    count += 1;
    if (count === day) return orBefore(date);
  }
  return orBefore(dateIn(month, 31));
}

/** What an income brings in a usual month. */
export function getMonthlyIncome({ rhythm, payments }: Pick<IncomePlan, 'rhythm' | 'payments'>): number {
  const sum = payments.reduce((acc, p) => acc + p.amount, 0);
  return round2(rhythm === 'WEEK' ? (sum * 52) / 12 : rhythm === 'HALF' ? (sum * 26) / 12 : sum);
}

/** The next date of something that comes every so many days, from any of its dates. */
export const getNextInSteps = (known: string, step: number, from: string): string =>
  addDays(from, (((getDayNumber(known) - getDayNumber(from)) % step) + step) % step);

/** Early or late by this much, it is still the same payment. */
const EARLY = 2;
const LATE = 5;

/** The next money expected, from what the user said about each income. Null when none has a date. */
export function getNextIncome(state: FinanceState, incomes: readonly IncomePlan[], today: string): { date: string; name: string; amount: number } | null {
  const months = [-1, 0, 1, 2].map((n) => shiftMonth(today.slice(0, 7), n));
  const from = addDays(today, -LATE);
  const expected = incomes.flatMap((income) => {
    if (income.rhythm === 'LOOSE') return [];
    const keys = new Set(income.keys);
    const received = state.transactions.filter((t) => t.type === 'INCOME' && t.date <= today && t.date >= addDays(from, -EARLY) && keys.has(getPayeeKey(t)));
    const dates =
      income.rhythm === 'MONTH'
        ? income.payments.flatMap((p) => months.map((m) => ({ date: getPayDate(m, p), amount: p.amount })))
        : (() => {
            const step = income.rhythm === 'WEEK' ? 7 : 14;
            const first = getNextInSteps(income.since ?? today, step, from);
            return [0, 1, 2].map((n) => ({ date: addDays(first, n * step), amount: income.payments[0]?.amount ?? 0 }));
          })();
    return dates
      .filter(({ date, amount }) => amount > 0 && date >= from && !received.some((t) => t.date >= addDays(date, -EARLY) && t.date <= addDays(date, LATE)))
      // Nobody can tell that a typed income is late: only its next date counts
      .filter(({ date }) => date >= today || keys.size > 0)
      .map(({ date, amount }) => ({ date: date < today ? today : date, amount, name: income.name }));
  });
  const date = expected.map((e) => e.date).sort()[0];
  if (!date) return null;
  const list = expected.filter((e) => e.date === date);
  return { date, amount: round2(list.reduce((sum, e) => sum + e.amount, 0)), name: list.length === 1 ? list[0].name : 'Renda' };
}

/* --------------------------------------------------------------------------
 * What comes in again and again
 * ------------------------------------------------------------------------ */

/** A receipt that does not repeat, or one more than usual from who pays every month. */
export interface LooseReceipt {
  id: string;
  key: string;
  name: string;
  date: string;
  amount: number;
  /** It comes from an income that was found, out of its days. */
  isExtra: boolean;
}

type Rule = Pick<IncomePayment, 'day' | 'isBusiness'>;
const everyDay = (days: number[], isBusiness: boolean): Rule[] => days.map((day) => ({ day, isBusiness }));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
/** The usual ones first: with few months, more than one may explain the same dates. */
const RULES: Rule[] = [
  { day: 5, isBusiness: true },
  ...everyDay([5, 10, 15, 20, 25, 30, 1], false),
  { day: LAST_WORKING_DAY, isBusiness: true },
  ...everyDay(upTo(31), false),
  ...everyDay([1, 2, 3, 4, 6, 7, 8, 9, 10], true),
];
/** Some pay on the date whatever the day, some before and some after. */
const datesOf = (month: string, rule: Rule): string[] =>
  rule.isBusiness
    ? [getPayDate(month, rule), getBusinessDays(month)[rule.day - 1] ?? '']
    : [getPayDate(month, rule), dateIn(month, rule.day), getNextBusinessDay(dateIn(month, rule.day))];

const MIN_MONTHS = 3;
const LOOK_BACK = 6;

/** The payments of a month that explain the most receipts, and the receipts left out of them. */
function findPayments(receipts: Transaction[], whole: string[], now: string): { payments: IncomePayment[]; left: Transaction[] } {
  let left = [...receipts];
  const payments: IncomePayment[] = [];
  for (;;) {
    let best: { rule: Rule; hits: Transaction[] } | null = null;
    for (const rule of RULES) {
      const hits = [...whole, now].flatMap((month) => {
        const dates = datesOf(month, rule);
        return left.find((t) => dates.includes(t.date)) ?? [];
      });
      const inWhole = hits.filter((t) => t.date.slice(0, 7) < now).length;
      if (hits.length >= MIN_MONTHS && inWhole >= whole.length * 0.6 && hits.length > (best?.hits.length ?? 0)) best = { rule, hits };
    }
    if (!best) return { payments: payments.sort((a, b) => Number(b.isBusiness) - Number(a.isBusiness) || a.day - b.day), left };
    const { rule, hits } = best;
    payments.push({ ...rule, amount: round2(median(hits.map((t) => t.amount))) });
    left = left.filter((t) => !hits.includes(t));
  }
}

/** Who paid in at least three of the last months, with the days found, and everything else that came in. */
export function getIncomeSources(state: FinanceState, today: string): { sources: IncomePlan[]; loose: LooseReceipt[] } {
  const now = today.slice(0, 7);
  const months = Array.from({ length: LOOK_BACK + 1 }, (_, i) => shiftMonth(now, i - LOOK_BACK));
  const all = months
    .flatMap((month) => classifyMonthTransactions(state, month))
    .filter(({ kind, tx }) => kind === 'INCOME' && tx.type === 'INCOME' && tx.date <= today)
    .map(({ tx, amount }) => ({ tx, amount }));
  const sources: IncomePlan[] = [];
  const loose: LooseReceipt[] = [];
  const keepLoose = (txs: Transaction[], key: string, name: string, isExtra: boolean) =>
    loose.push(...txs.map((t) => ({ id: t.id, key, name, date: t.date, amount: t.amount, isExtra })));

  for (const { key, name, items, months: seen, lastDate, total } of groupByPayee(all)) {
    const receipts = [...items].sort((a, b) => a.date.localeCompare(b.date));
    // Who stopped paying is not an income anymore
    if (seen < MIN_MONTHS || lastDate.slice(0, 7) < shiftMonth(now, -2)) {
      keepLoose(receipts, key, name, false);
      continue;
    }
    const base = { id: `income-${key}`, name, keys: [key] };
    const gaps = receipts.slice(1).map((t, i) => getDayNumber(t.date) - getDayNumber(receipts[i].date));
    const gap = median(gaps);
    const isSteady = gaps.filter((g) => Math.abs(g - gap) <= 1).length >= gaps.length * 0.8;
    if (isSteady && (gap === 7 || gap === 14)) {
      sources.push({ ...base, rhythm: gap === 7 ? 'WEEK' : 'HALF', since: lastDate, payments: [{ amount: round2(median(receipts.map((t) => t.amount))), day: 1, isBusiness: false }] });
      continue;
    }
    const whole = months.filter((m) => m >= receipts[0].date.slice(0, 7) && m < now);
    const { payments, left } = findPayments(receipts, whole, now);
    if (payments.length > 0) {
      sources.push({ ...base, rhythm: 'MONTH', payments });
      keepLoose(left, key, name, true);
    } else {
      sources.push({ ...base, rhythm: 'LOOSE', payments: [{ amount: round2(total / Math.max(1, whole.length)), day: 1, isBusiness: false }] });
    }
  }
  return {
    sources: sources.sort((a, b) => getMonthlyIncome(b) - getMonthlyIncome(a)),
    loose: loose.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount),
  };
}
