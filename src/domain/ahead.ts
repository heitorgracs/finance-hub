import { getAccountBalancesSummary, getCreditCardInvoices, round2, shiftMonth } from './calculations';
import { createGoal, getFreeAhead, getFreeIn, getPath, getPathView, median, planGoals, type GoalPlan } from './goals';
import { getBillStories } from './habits';
import { getNextIncome } from './incomes';
import { todayIso } from './localDate';
import { getRecurrenceViews } from './recurrences';
import type { DebtContract, FinanceState, PathPlan } from './types';

/* --------------------------------------------------------------------------
 * Until the next income
 * ------------------------------------------------------------------------ */

export interface RunwayEvent {
  id: string;
  date: string;
  name: string;
  /** Money going out is negative. */
  amount: number;
  kind: 'BILL' | 'INVOICE' | 'INCOME';
}
export interface Runway {
  /** In the accounts today. */
  start: number;
  /** What nothing takes before the income arrives. Negative when it does not reach. */
  free: number;
  /** By date, without the income. */
  events: RunwayEvent[];
  income: { date: string; name: string; amount: number };
}

const toDate = (month: string, day: number) => {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return `${month}-${String(Math.min(last, Math.max(1, Math.round(day)))).padStart(2, '0')}`;
};

/** What already has a day to leave before the next income. Null when nobody knows when that is. */
export function getRunway(state: FinanceState, today: string = todayIso()): Runway | null {
  const now = today.slice(0, 7);
  // What the user said about each income comes before what the records suggest
  const said = getNextIncome(state, getPath(state).incomes ?? [], today);
  const [main] = getRecurrenceViews(state, now, 6, today)
    .filter(({ rec, usual }) => rec.type === 'INCOME' && rec.enabled && rec.frequency !== 'SOMETIMES' && usual > 0)
    .sort((a, b) => b.usual - a.usual);
  const days = main?.months.flatMap((m) => (m.payment ? [Number(m.payment.date.slice(8, 10))] : [])) ?? [];
  const day = days.length > 0 ? median(days) : getPath(state).payDay;
  if (!said && !day) return null;
  const isHere = main ? main.current.payment !== undefined : toDate(now, day ?? 1) <= today;
  // Late, but still expected: it may come any day now
  const due = toDate(isHere ? shiftMonth(now, 1) : now, day ?? 1);
  const date = said?.date ?? (due <= today ? today : due);
  const amount = said?.amount ?? main?.usual ?? state.preferences.referenceMonthlyIncome;
  if (!amount) return null;

  const cards = new Set(state.accounts.filter((a) => a.type === 'CREDIT_CARD').map((a) => a.id));
  const months = date.slice(0, 7) > now ? [now, date.slice(0, 7)] : [now];
  const bills = months.flatMap((month) =>
    getBillStories(state, month, today).flatMap(({ view, day: usualDay }): RunwayEvent[] => {
      const { rec, current, own, usual } = view;
      // What is paid by card is already in the invoice
      if (!rec.enabled || rec.frequency === 'SOMETIMES' || cards.has(rec.accountId) || current.payment || (rec.endsOn && rec.endsOn < month)) return [];
      const value = own > 0 ? own : usual;
      const at = usualDay ? toDate(month, usualDay) : null;
      if (!at || value <= 0 || at > date) return [];
      // A bill that did not come long after its day may not come at all
      if (month === now && current.status === 'MISSING') return [];
      return [{ id: `${month}-${rec.id}`, date: at < today ? today : at, name: rec.description, amount: -value, kind: 'BILL' }];
    })
  );
  const invoices = getCreditCardInvoices(state, now, today).flatMap((group) =>
    group.allBills.flatMap((bill): RunwayEvent[] =>
      bill.remainingAmount > 0 && bill.dueDateKnown && bill.dueDate <= date
        ? [{ id: bill.id, date: bill.dueDate < today ? today : bill.dueDate, name: `Fatura ${group.account.name}`, amount: -bill.remainingAmount, kind: 'INVOICE' }]
        : []
    )
  );
  const events = [...bills, ...invoices].sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
  const start = getAccountBalancesSummary(state, now, today).totalAvailable;
  return {
    start,
    events,
    free: round2(start + events.reduce((sum, e) => sum + e.amount, 0)),
    income: { date, amount, name: said?.name ?? main?.rec.description ?? 'Renda' },
  };
}

/* --------------------------------------------------------------------------
 * Before deciding
 * ------------------------------------------------------------------------ */

export interface Trial {
  before: GoalPlan | null;
  after: GoalPlan | null;
}

/** The first goal with a purchase in installments taking part of each of the next months. */
export function tryPurchase(state: FinanceState, installment: number, count: number, today: string = todayIso()): Trial {
  const { room, plans } = getPathView(state, today);
  const ahead = getFreeAhead(getPath(state), room, today);
  const after = planGoals(getPath(state), (month) => getFreeIn(ahead, month) - (month <= count ? installment : 0), state.cofrinhos ?? [], state.debts, today);
  return { before: plans[0] ?? null, after: after[0] ?? null };
}

/** The plan with something extra for a debt every month, as one of its goals. */
export function withDebtExtra(path: PathPlan, debt: DebtContract, extra: number): PathPlan {
  const known = path.goals.find((g) => g.debtId === debt.id);
  const goal = { ...(known ?? createGoal('DEBT', `goal-debt-${debt.id}`, undefined, debt)), pace: 'AMOUNT' as const, monthly: extra, isFirm: true };
  return { ...path, goals: known ? path.goals.map((g) => (g.id === known.id ? goal : g)) : [...path.goals, goal] };
}

/** The first goal that is not this debt, before and after paying more of it. */
export function tryDebtExtra(state: FinanceState, debt: DebtContract, extra: number, today: string = todayIso()): Trial {
  const { room, plans } = getPathView(state, today);
  const path = withDebtExtra(getPath(state), debt, extra);
  const after = planGoals(path, getFreeAhead(path, room, today), state.cofrinhos ?? [], state.debts, today);
  const pick = (list: GoalPlan[]) => list.find((p) => p.goal.debtId !== debt.id) ?? null;
  return { before: pick(plans), after: pick(after) };
}

/* --------------------------------------------------------------------------
 * What the money pays by itself
 * ------------------------------------------------------------------------ */

export interface Coverage {
  bills: { id: string; name: string; amount: number; share: number }[];
  /** Bills paid whole. */
  count: number;
  total: number;
}

/** The bills of the month, the smallest first, as far as this amount goes. */
export function getCoverage(state: FinanceState, month: string, amount: number, today: string = todayIso()): Coverage {
  let left = Math.max(0, amount);
  const bills = getBillStories(state, month, today)
    .filter(({ view }) => view.rec.enabled && view.rec.frequency !== 'SOMETIMES' && view.usual > 0 && (!view.rec.endsOn || view.rec.endsOn >= month))
    .map(({ view }) => ({ id: view.rec.id, name: view.rec.description, amount: view.usual }))
    .sort((a, b) => a.amount - b.amount)
    .map((bill) => {
      const share = Math.min(1, left / bill.amount);
      left = round2(Math.max(0, left - bill.amount));
      return { ...bill, share };
    });
  return { bills, count: bills.filter((b) => b.share >= 1).length, total: round2(bills.reduce((sum, b) => sum + b.amount, 0)) };
}

/** The first goal if the spending were what the slices of the income say, not what it has been. */
export function trySlices(state: FinanceState, spending: number, today: string = todayIso()): Trial {
  const { room, plans } = getPathView(state, today);
  const free = round2(state.preferences.referenceMonthlyIncome - spending - room.investing);
  return { before: plans[0] ?? null, after: planGoals(getPath(state), free, state.cofrinhos ?? [], state.debts, today)[0] ?? null };
}
