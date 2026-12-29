import { classifyMonthTransactions, createCofrinhoResolver, getCofrinhoMoves, round2, shiftMonth } from './calculations';
import { getFreeAhead, getMonthRoom, getPath, getPathView, makeAgreement, planGoals, type GoalPlan } from './goals';
import { todayIso } from './localDate';
import { getRecurrenceViews, getRecurringShares } from './recurrences';
import type { FinanceState, MonthAgreement } from './types';

export interface ClosingLimit {
  tagId: string;
  name: string;
  was: number;
  limit: number;
  spent: number;
}
export interface ClosingGoal {
  plan: GoalPlan;
  /** What was agreed, and what the cofrinhos of the goal received. */
  agreed: number;
  saved: number;
  /** The date it had when the month was agreed. */
  before: string | null;
}
export interface Closing {
  month: string;
  agreement: MonthAgreement;
  isOver: boolean;
  limits: ClosingLimit[];
  goals: ClosingGoal[];
  cuts: { id: string; name: string; amount: number; stillPaid: boolean }[];
}

/** Months with something agreed that already began, the newest first. */
export const getClosingMonths = (state: FinanceState, today: string = todayIso()): string[] =>
  getPath(state).agreements.map((a) => a.month).filter((month) => month <= today.slice(0, 7)).reverse();

/** What was agreed for a month beside what the bank shows. */
export function getClosing(state: FinanceState, month: string, today: string = todayIso()): Closing | null {
  const path = getPath(state);
  const agreement = path.agreements.find((a) => a.month === month);
  if (!agreement || month > today.slice(0, 7)) return null;
  const recurring = getRecurringShares(state, [month], today);
  const names = new Map(state.tags.map((tag) => [tag.id, tag.name]));
  const spent = new Map<string, number>();
  for (const { tx, kind, amount, tagIds } of classifyMonthTransactions(state, month)) {
    if ((kind !== 'EXPENSE' && kind !== 'REFUND') || tx.date > today || recurring?.has(tx.id)) continue;
    const known = tagIds.filter((id) => names.has(id));
    for (const id of known) spent.set(id, (spent.get(id) ?? 0) + (kind === 'REFUND' ? -amount : amount) / known.length);
  }
  const resolve = createCofrinhoResolver(state.cofrinhos ?? []);
  const saved = new Map<string, number>();
  for (const { tx, movement } of getCofrinhoMoves(state)) {
    const id = tx.date.startsWith(month) && tx.date <= today ? resolve(movement.rawName)?.id : undefined;
    if (id) saved.set(id, (saved.get(id) ?? 0) + movement.flow);
  }
  const plans = getPathView(state, today).plans;
  const views = new Map(getRecurrenceViews(state, month, 1, today).map((v) => [v.rec.id, v]));
  return {
    month,
    agreement,
    isOver: month < today.slice(0, 7),
    limits: agreement.limits.flatMap((l) => {
      const name = names.get(l.tagId);
      return name ? [{ ...l, name, spent: round2(Math.max(0, spent.get(l.tagId) ?? 0)) }] : [];
    }),
    goals: agreement.goals.flatMap(({ goalId, amount, end }) => {
      const plan = plans.find((p) => p.goal.id === goalId);
      // What a debt received is in its installments, not in a cofrinho
      if (!plan) return [];
      const total = plan.goal.cofrinhos.reduce((sum, c) => sum + (saved.get(c.id) ?? 0), 0);
      return [{ plan, agreed: amount, saved: round2(total), before: end }];
    }),
    cuts: (agreement.cuts ?? []).map((cut) => ({ ...cut, stillPaid: views.get(cut.id)?.current.payment !== undefined })),
  };
}

/** The same choices for the next month, with the dates of today. */
export function repeatAgreement(state: FinanceState, agreement: MonthAgreement, today: string = todayIso()): MonthAgreement {
  const room = getMonthRoom(state, today);
  const plans = planGoals(getPath(state), getFreeAhead(getPath(state), room, today), state.cofrinhos ?? [], state.debts, today);
  const month = [shiftMonth(agreement.month, 1), today.slice(0, 7)].sort().at(-1)!;
  return { ...makeAgreement(getPath(state), month, room, plans, agreement.cuts), limits: agreement.limits };
}
