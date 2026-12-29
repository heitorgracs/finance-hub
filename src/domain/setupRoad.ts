import { round2 } from './calculations';
import { getFreeAhead, getFreeIn, planGoals, type GoalPlan } from './goals';
import { todayIso } from './localDate';
import { makeEase, type SetupAnswers, type SetupPreview } from './setupAnswers';

/** How much less to spend, little by little. */
export const CUTS = [0, 0.1, 0.2, 0.3] as const;
/** Without a goal, how far the figure looks. */
export const YEAR = 12;

export interface Pace {
  cut: number;
  plans: GoalPlan[];
  /** What the goal has at the end of each month: what was put aside, or paid of a debt. */
  sums: number[];
  /** The most the purchases take in each of those months. */
  spending: number[];
  /** Null when it never arrives. */
  months: number | null;
}

/** The first goal at each pace; without a goal, what a year would leave. */
export function getPaces({ room, state }: Pick<SetupPreview, 'room' | 'state'>, answers: Pick<SetupAnswers, 'goals' | 'order'>, extra = 0, today: string = todayIso()): Pace[] {
  return CUTS.map((cut) => {
    const ease = makeEase(room, cut, today);
    const free = getFreeAhead({ ease }, room, today, round2(room.free + extra));
    const spendingIn = (month: number) => round2(room.dayToDay - (getFreeIn(free, month) - room.free - extra));
    const plans = planGoals(answers, free, state.cofrinhos ?? [], state.debts, today);
    const plan = plans[0];
    let sums: number[];
    if (plan) sums = plan.steps.slice(1).map((v) => (plan.goal.kind === 'DEBT' ? round2(plan.target - v) : v));
    else {
      let sum = 0;
      sums = Array.from({ length: YEAR }, (_, i) => (sum = round2(Math.max(0, sum + getFreeIn(free, i + 1) + room.investing))));
    }
    return { cut, plans, sums, spending: sums.map((_, i) => spendingIn(i + 1)), months: plan ? plan.months : YEAR };
  });
}
