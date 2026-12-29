import {
  classifyMonthTransactions,
  createCofrinhoResolver,
  getCofrinhoMoves,
  getMonthlySummary,
  round2,
  shiftMonth,
} from './calculations';
import { todayIso } from './localDate';
import { getPayeeText, getRecurrenceViews, getRecurringShares } from './recurrences';
import type { CofrinhoSnapshot, DebtContract, FinanceState, Goal, GoalDebt, IncomePlan, MonthAgreement, PathPlan, PurchaseType, SpendingEase } from './types';

/** Complete months that averages are made of. */
export const AVERAGE_MONTHS = 3;
const INCOME_MONTHS = 12;
/** Fifty years: past this a goal has no date. */
const MAX_MONTHS = 600;

export const EMPTY_PATH: PathPlan = { goals: [], order: 'TOGETHER', agreements: [] };
export const getPath = (state: Pick<FinanceState, 'path'>): PathPlan => state.path ?? EMPTY_PATH;
/** The screen the app opens on: the month, unless another was chosen. */
export const getFirstRoute = (state: Pick<FinanceState, 'preferences'>): 'path' | 'home' => state.preferences.firstRoute ?? 'home';

const sumOf = <T>(list: readonly T[], valueOf: (item: T) => number) => round2(list.reduce((sum, item) => sum + valueOf(item), 0));
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const list = [...values].sort((a, b) => a - b);
  const half = Math.floor(list.length / 2);
  return round2(list.length % 2 ? list[half] : (list[half - 1] + list[half]) / 2);
}
export const countMonths = (from: string, to: string): number =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

/* --------------------------------------------------------------------------
 * What a month leaves
 * ------------------------------------------------------------------------ */

export interface Habit {
  /** Null for spending without a tag. */
  tagId: string | null;
  name: string;
  average: number;
  /** What was agreed, or the average. */
  limit: number;
}

export interface MonthRoom {
  /** The income the plan counts on. */
  income: number;
  /** Complete months with any record, oldest first. */
  history: { month: string; income: number; spent: number }[];
  /** Confirmed bills of every month, by the user's part. */
  bills: number;
  essentialBills: number;
  /** Spending that is not one of the bills, largest first. */
  habits: Habit[];
  dayToDay: number;
  investing: number;
  /** What is left for the goals. Negative when the month does not close. */
  free: number;
  /** How far a month usually is from the average, for the range of dates. */
  swing: number;
}

/** Complete months, from the first one whole in the records. */
function listCompleteMonths(state: FinanceState, count: number, today: string): string[] {
  const first = state.transactions.reduce((min, tx) => (tx.date < min ? tx.date : min), '9999');
  const start = first.slice(8, 10) === '01' ? first.slice(0, 7) : first === '9999' ? '9999' : shiftMonth(first.slice(0, 7), 1);
  const now = today.slice(0, 7);
  return Array.from({ length: count }, (_, i) => shiftMonth(now, i - count)).filter((month) => month >= start);
}

function getHabits(state: FinanceState, months: string[], today: string): { habits: Omit<Habit, 'limit'>[]; byMonth: number[] } {
  const recurring = getRecurringShares(state, months, today);
  const names = new Map(state.tags.map((tag) => [tag.id, tag.name]));
  const totals = new Map<string | null, number>();
  const byMonth = months.map((month) => {
    let total = 0;
    for (const { tx, kind, amount, tagIds } of classifyMonthTransactions(state, month)) {
      if ((kind !== 'EXPENSE' && kind !== 'REFUND') || tx.date > today || recurring?.has(tx.id)) continue;
      const signed = kind === 'REFUND' ? -amount : amount;
      const known = tagIds.filter((id) => names.has(id));
      total += signed;
      for (const id of known.length > 0 ? known : [null]) {
        totals.set(id, (totals.get(id) ?? 0) + signed / Math.max(1, known.length));
      }
    }
    return round2(total);
  });
  const habits = [...totals]
    .map(([tagId, total]) => ({
      tagId,
      name: tagId === null ? 'Sem tag' : names.get(tagId)!,
      average: round2(Math.max(0, total) / Math.max(1, months.length)),
    }))
    .filter((h) => h.average > 0)
    .sort((a, b) => b.average - a.average);
  return { habits, byMonth };
}

/** Half the distance between a light month and a heavy one, without the extremes. */
function getSwing(values: number[]): number {
  if (values.length < 4) return 0;
  const list = [...values].sort((a, b) => a - b);
  return round2((list[Math.floor(list.length * 0.75)] - list[Math.floor(list.length * 0.25)]) / 2);
}

/** What a usual month has left for the goals, all from what the bank showed. */
export function getMonthRoom(state: FinanceState, today: string = todayIso()): MonthRoom {
  const path = getPath(state);
  const history = listCompleteMonths(state, INCOME_MONTHS, today).map((month) => {
    const { receitas, despesas } = getMonthlySummary(state, month, today);
    return { month, income: receitas, spent: despesas };
  });
  const months = history.slice(-AVERAGE_MONTHS).map((m) => m.month);
  const active = getRecurrenceViews(state, today.slice(0, 7), 6, today).filter(
    ({ rec }) =>
      rec.enabled &&
      rec.type === 'EXPENSE' &&
      rec.frequency !== 'SOMETIMES' &&
      rec.cashFlowCategory !== 'APORTE' &&
      (!rec.endsOn || rec.endsOn > today.slice(0, 7))
  );
  const cut = new Set((path.agreements.at(-1)?.cuts ?? []).map((c) => c.id));
  const bills = sumOf(active.filter((v) => !cut.has(v.rec.id)), (v) => v.usual);
  const agreed = new Map((path.agreements.at(-1)?.limits ?? []).map((l) => [l.tagId, l.limit]));
  const read = getHabits(state, months, today);
  const habits = read.habits.map((h) => ({ ...h, limit: (h.tagId !== null ? agreed.get(h.tagId) : undefined) ?? h.average }));
  const dayToDay = sumOf(habits, (h) => h.limit);
  const invested = months.map((month) => {
    const { investBolsa, investMetas } = getMonthlySummary(state, month, today);
    return investBolsa + investMetas;
  });
  const investing = path.investing ?? round2(Math.max(0, invested.reduce((sum, v) => sum + v, 0)) / Math.max(1, months.length));
  const income = state.preferences.referenceMonthlyIncome || median(history.map((m) => m.income));
  const { typed } = path;
  if (typed && history.length === 0) {
    const typedBills = bills || sumOf(typed.bills, (b) => b.amount);
    const typedHabits = typed.habits.map((h) => ({ tagId: null, name: h.name, average: h.amount, limit: h.amount }));
    const spent = sumOf(typedHabits, (h) => h.limit);
    return {
      income, history, investing, swing: 0,
      bills: typedBills,
      essentialBills: bills ? sumOf(active.filter((v) => v.rec.essential), (v) => v.usual) : sumOf(typed.bills.filter((b) => b.essential), (b) => b.amount),
      habits: typedHabits.sort((a, b) => b.average - a.average),
      dayToDay: spent,
      free: round2(income - typedBills - spent - investing),
    };
  }
  return {
    income,
    history,
    bills,
    essentialBills: sumOf(active.filter((v) => v.rec.essential), (v) => v.usual),
    habits,
    dayToDay,
    investing,
    free: round2(income - bills - dayToDay - investing),
    swing: getSwing(getHabits(state, history.map((m) => m.month), today).byMonth),
  };
}

/** The same month with something still being decided. */
export function adjustRoom(
  room: MonthRoom,
  { income = room.income, investing = room.investing, bills = room.bills, limits }: { income?: number; investing?: number; bills?: number; limits?: Readonly<Record<string, number>> }
): MonthRoom {
  const habits = limits ? room.habits.map((h) => ({ ...h, limit: (h.tagId !== null ? limits[h.tagId] : undefined) ?? h.average })) : room.habits;
  const dayToDay = sumOf(habits, (h) => h.limit);
  return { ...room, income, investing, bills, habits, dayToDay, free: round2(income - bills - dayToDay - investing) };
}

/** Months until the purchases reach what was chosen. */
export const EASE_MONTHS = 6;
/** The most the purchases take in that month, by what was chosen. */
export const getEasedSpending = ({ cut, from, was }: SpendingEase, month: string): number =>
  round2(was * (1 - cut * Math.min(1, Math.max(0, countMonths(from, month)) / EASE_MONTHS)));

/**
 * What each of the next months has for the goals, by how many months from now. What already fell is in the
 * averages, so only the rest of the way counts: the same cut is never counted twice.
 */
export function getFreeAhead(path: Pick<PathPlan, 'ease'>, room: MonthRoom, today: string = todayIso(), free = room.free): number | ((month: number) => number) {
  const { ease } = path;
  if (!ease || ease.cut <= 0) return free;
  const now = today.slice(0, 7);
  return (month) => round2(free + Math.max(0, room.dayToDay - getEasedSpending(ease, shiftMonth(now, month))));
}
export const getFreeIn = (free: ReturnType<typeof getFreeAhead>, month: number): number => (typeof free === 'number' ? free : free(month));

/* --------------------------------------------------------------------------
 * What a goal needs
 * ------------------------------------------------------------------------ */

export const isOwnCofrinho = (c: CofrinhoSnapshot): boolean => !c.excludeFromTotals && !c.closed;

/** The price of a trip is told by its parts. */
export function getPrice(goal: Pick<Goal, 'price' | 'purchase'>): number {
  const trip = goal.purchase?.trip;
  return trip ? round2(trip.people * (trip.fare + trip.days * trip.daily)) : goal.price;
}

/** What the installments still to come are worth today. */
export function getDebtBalance({ installment, left, rate }: GoalDebt): number {
  const j = rate / 100;
  return round2(j > 0 ? (installment * (1 - (1 + j) ** -left)) / j : installment * left);
}

/** The contract as the bank last reported it, or what was typed. Null when it is paid or gone. */
export function getGoalDebt(goal: Goal, debts: readonly DebtContract[]): GoalDebt | null {
  if (!goal.debtId) return goal.debt ?? null;
  const contract = debts.find((d) => d.id === goal.debtId);
  if (!contract) return goal.debt ?? null;
  const left = contract.status === 'PAID_OFF' ? 0 : Math.max(0, contract.totalInstallments - contract.paidInstallments);
  return { installment: contract.monthlyInstallment, left, rate: contract.interestRateMonthly };
}

/** Months to pay a debt with the same extra every month, and all that is paid. */
export function payDebt(debt: GoalDebt, extra: number): { months: number; paid: number } {
  let balance = getDebtBalance(debt);
  let paid = 0;
  let months = 0;
  while (balance > 0.005 && months < MAX_MONTHS) {
    balance += (balance * debt.rate) / 100;
    const part = Math.min(balance, debt.installment + extra);
    balance -= part;
    paid += part;
    months += 1;
  }
  return { months, paid: round2(paid) };
}

/** The least extra, to the real, that ends the debt in time. */
function getExtraFor(debt: GoalDebt, months: number): number {
  let low = 0;
  let high = Math.ceil(getDebtBalance(debt) * (1 + debt.rate / 100));
  while (low < high) {
    const middle = (low + high) >> 1;
    if (payDebt(debt, middle).months <= months) high = middle;
    else low = middle + 1;
  }
  return low;
}

export interface GoalNeed {
  price: number;
  /** What has to be in hand to reach it: the price, or the down payment, with the costs around it. */
  target: number;
  /** Already put aside, never counting the same money for two goals. */
  have: number;
  need: number;
  /** After it is bought: installments, their interest and the costs that stay. */
  installment: number;
  installments: number;
  interest: number;
  after: number;
}

/** Follows the order of the goals: the money of a cofrinho goes to the first that asks for it. */
export const getGoalNeeds = (goals: readonly Goal[], cofrinhos: readonly CofrinhoSnapshot[], debts: readonly DebtContract[]) =>
  shareCofrinhos(goals, cofrinhos, debts).needs;
/** What each cofrinho has that none of these goals takes. */
export const getFreeCofrinhos = (goals: readonly Goal[], cofrinhos: readonly CofrinhoSnapshot[]) => shareCofrinhos(goals, cofrinhos, []).left;

function shareCofrinhos(goals: readonly Goal[], cofrinhos: readonly CofrinhoSnapshot[], debts: readonly DebtContract[]) {
  const left = new Map(cofrinhos.filter(isOwnCofrinho).map((c) => [c.id, Math.max(0, c.currentBalance)]));
  const needs = new Map<string, GoalNeed>(
    goals.map((goal): [string, GoalNeed] => {
      if (goal.kind === 'DEBT') {
        const debt = getGoalDebt(goal, debts);
        const need = debt ? getDebtBalance(debt) : 0;
        return [goal.id, { price: need, target: need, have: 0, need, installment: 0, installments: 0, interest: 0, after: 0 }];
      }
      const price = getPrice(goal);
      const p = goal.kind === 'BUY' ? goal.purchase : undefined;
      const down = p && p.payment !== 'CASH' ? Math.min(p.down, price) : price;
      const target = round2(Math.max(0, down + (p ? p.once - p.tradeIn : 0)));
      let have = 0;
      for (const { id, amount } of goal.cofrinhos) {
        const free = left.get(id) ?? 0;
        const taken = Math.min(free, amount ?? free, Math.max(0, target - have));
        have += taken;
        left.set(id, free - taken);
      }
      have = round2(have);
      const later = price - down;
      const j = p?.payment === 'FINANCED' ? p.rate / 100 : 0;
      const count = p && later > 0 ? Math.max(1, p.installments) : 0;
      const installment = count === 0 ? 0 : round2(j > 0 ? (later * j) / (1 - (1 + j) ** -count) : later / count);
      return [
        goal.id,
        {
          price,
          target,
          have,
          need: round2(Math.max(0, target - have)),
          installment,
          installments: count,
          interest: j > 0 ? round2(Math.max(0, installment * count - later)) : 0,
          after: p?.after ?? 0,
        },
      ];
    })
  );
  return { needs, left };
}

/* --------------------------------------------------------------------------
 * When each goal is reached
 * ------------------------------------------------------------------------ */

export interface GoalPlan extends GoalNeed {
  goal: Goal;
  /** What it takes from the first month in which it receives anything. */
  monthly: number;
  /** What it takes from the next month: 0 while it waits for its turn. */
  now: number;
  /** Months until it is reached. Null when it never is, at this pace. */
  months: number | null;
  /** The month it is reached. */
  end: string | null;
  /** Months it waits before receiving the first part. */
  waits: number;
  /** What is in hand at the end of each month; for a debt, what is still owed. Starts with today. */
  steps: number[];
  /** Installments and interest a debt no longer has. */
  installmentsCut: number;
  interestCut: number;
}

/**
 * Month after month, from the next one. What fits is divided among the goals that take whatever
 * fits, or goes to the first of them; when one is reached its part goes to the others, and what a
 * purchase costs afterwards leaves less for them.
 */
export function planGoals(
  path: Pick<PathPlan, 'goals' | 'order'>,
  /** The same every month, or by how many months from now. */
  free: number | ((month: number) => number),
  cofrinhos: readonly CofrinhoSnapshot[],
  debts: readonly DebtContract[],
  today: string = todayIso()
): GoalPlan[] {
  const now = today.slice(0, 7);
  const needs = getGoalNeeds(path.goals, cofrinhos, debts);
  const items = path.goals.map((goal) => {
    const need = needs.get(goal.id)!;
    const debt = goal.kind === 'DEBT' ? getGoalDebt(goal, debts) : null;
    // A date already gone asks for everything next month
    const time = Math.max(1, goal.by ? countMonths(now, goal.by) : 1);
    const fixed =
      goal.pace === 'FREE' ? 0 : goal.pace === 'AMOUNT' ? (goal.monthly ?? 0) : debt ? getExtraFor(debt, time) : Math.ceil((need.need / time) * 100) / 100;
    return {
      goal, need, debt, fixed,
      left: need.need,
      done: need.need <= 0 ? 0 : (null as number | null),
      first: null as number | null,
      monthly: 0,
      now: 0,
      paid: 0,
      steps: [debt ? need.need : need.have],
    };
  });

  for (let month = 1; month <= MAX_MONTHS && items.some((i) => i.done === null); month += 1) {
    let room = typeof free === 'number' ? free : free(month);
    for (const { done, need, debt } of items) {
      if (done === null || done >= month) continue;
      // The installment of a debt was part of the spending the room was made of
      if (debt) room += debt.installment;
      room -= need.after + (month - done <= need.installments ? need.installment : 0);
    }
    const open = items.filter((i) => i.done === null);
    const give = new Map<(typeof items)[number], number>();
    const ask = (i: (typeof items)[number]) =>
      Math.max(0, i.debt ? i.left * (1 + i.debt.rate / 100) - i.debt.installment : i.left);
    const fixed = open.filter((i) => i.goal.pace !== 'FREE');
    for (const i of [...fixed.filter((f) => f.goal.isFirm), ...fixed.filter((f) => !f.goal.isFirm)]) {
      const wanted = Math.min(i.fixed, ask(i));
      const part = i.goal.isFirm ? wanted : Math.min(wanted, Math.max(0, room));
      give.set(i, part);
      room -= part;
    }
    let waiting = open.filter((i) => i.goal.pace === 'FREE');
    // What one does not need goes to the next ones, in the same month
    while (waiting.length > 0 && room > 0.005) {
      const part = path.order === 'ONE_BY_ONE' ? room : room / waiting.length;
      const small = path.order === 'ONE_BY_ONE' ? waiting.slice(0, 1) : waiting.filter((i) => ask(i) <= part);
      const served = small.length > 0 ? small : waiting;
      for (const i of served) {
        const amount = Math.min(ask(i), part);
        give.set(i, amount);
        room -= amount;
      }
      waiting = waiting.filter((i) => !served.includes(i));
    }
    for (const i of open) {
      const part = give.get(i) ?? 0;
      if (month === 1) i.now = part;
      if (part > 0.005 && i.first === null) {
        i.first = month;
        i.monthly = part;
      }
      if (i.debt) {
        const owed = i.left * (1 + i.debt.rate / 100);
        const paid = Math.min(owed, i.debt.installment + part);
        i.paid += paid;
        i.left = owed - paid;
      } else i.left -= part;
      if (i.left <= 0.005) {
        i.left = 0;
        i.done = month;
      }
      i.steps.push(round2(i.debt ? i.left : i.need.target - i.left));
    }
    // Nothing can move any more: every date stays unknown
    if (typeof free === 'number' && free <= 0 && open.every((i) => !i.debt && (give.get(i) ?? 0) <= 0.005) && items.every((i) => i.done === null || i.need.installments === 0)) break;
  }

  return items.map(({ goal, need, debt, done, first, monthly, now: next, paid, steps }) => {
    const alone = debt ? payDebt(debt, 0) : null;
    return {
      ...need,
      goal,
      monthly: round2(monthly),
      now: round2(next),
      months: done,
      end: done === null ? null : shiftMonth(now, done),
      waits: Math.max(0, (first ?? 1) - 1),
      steps,
      installmentsCut: alone && done !== null ? Math.max(0, alone.months - done) : 0,
      interestCut: alone && done !== null ? round2(Math.max(0, alone.paid - paid)) : 0,
    };
  });
}

export interface PathView {
  room: MonthRoom;
  plans: GoalPlan[];
  /** The months each goal would be reached in lighter and heavier months. */
  range: Map<string, { early: string | null; late: string | null }>;
  /** Income minus everything the next month would take. Negative when it does not fit. */
  left: number;
}

/** `freed` is what the user is trying: spending less, or more, than the plan has. */
export function getPathView(state: FinanceState, today: string = todayIso(), freed = 0, known?: MonthRoom): PathView {
  const room = known ?? getMonthRoom(state, today);
  const path = getPath(state);
  const plan = (free: number) => planGoals(path, getFreeAhead(path, room, today, free), state.cofrinhos ?? [], state.debts, today);
  const free = round2(room.free + freed);
  const plans = plan(free);
  const early = plan(free + room.swing);
  const late = plan(free - room.swing);
  return {
    room,
    plans,
    range: new Map(plans.map((p, i) => [p.goal.id, { early: early[i].end, late: late[i].end }])),
    left: round2(getFreeIn(getFreeAhead(path, room, today, free), 1) - plans.reduce((sum, p) => sum + p.now, 0)),
  };
}

/* --------------------------------------------------------------------------
 * Behind and ahead
 * ------------------------------------------------------------------------ */

/** What the cofrinhos of a goal had at the end of each of the last months, by what moved since. */
export function getGoalPast(state: FinanceState, plan: GoalPlan, count: number, today: string = todayIso()): number[] {
  if (plan.goal.kind === 'DEBT') return [];
  const ids = new Set(plan.goal.cofrinhos.map((c) => c.id));
  const list = state.cofrinhos ?? [];
  const balance = sumOf(list.filter((c) => ids.has(c.id)), (c) => c.currentBalance);
  if (balance <= 0 || plan.have <= 0) return [];
  const resolve = createCofrinhoResolver(list);
  const moves = getCofrinhoMoves(state).filter(({ movement }) => ids.has(resolve(movement.rawName)?.id ?? ''));
  const first = moves.reduce((min, { tx }) => (tx.date < min ? tx.date : min), '9999').slice(0, 7);
  const now = today.slice(0, 7);
  return Array.from({ length: count }, (_, i) => shiftMonth(now, i - count))
    .filter((month) => month >= first)
    .map((month) => {
      const since = moves.reduce((sum, { tx, movement }) => (tx.date.slice(0, 7) > month ? sum + movement.flow : sum), 0);
      // Only the share of the cofrinho that is for this goal
      return round2(Math.max(0, balance - since) * (plan.have / balance));
    });
}

export interface RoomEvent {
  month: string;
  name: string;
  /** What each month has back from then on. */
  amount: number;
}

/** Purchases in installments and debts that end, and what leaves the month with them. */
export function getRoomEvents(state: FinanceState, today: string = todayIso()): RoomEvent[] {
  const now = today.slice(0, 7);
  const last = new Map<string, RoomEvent>();
  for (const tx of state.transactions) {
    if (!tx.installment || tx.type !== 'EXPENSE' || tx.isInternalTransfer || tx.isHiddenFromReports) continue;
    const month = shiftMonth((tx.invoiceMonth ?? tx.date).slice(0, 7), tx.installment.total - tx.installment.current + 1);
    if (month <= now) continue;
    // The same purchase, not another one in the same shop
    const key = `${tx.accountId}|${getPayeeText(tx.description)}|${tx.installment.total}|${month}`;
    if (!last.has(key)) last.set(key, { month, name: tx.description.replace(/[\s,]*(parc(ela)?\.?\s*)?\d+\s*(\/|de)\s*\d+\s*$/i, ''), amount: Math.abs(tx.amount) });
  }
  const debts = state.debts.flatMap((d): RoomEvent[] => {
    const left = d.totalInstallments - d.paidInstallments;
    return d.status === 'ACTIVE' && left > 0 && d.nextDueDate
      ? [{ month: shiftMonth(d.nextDueDate.slice(0, 7), left), name: d.name, amount: d.monthlyInstallment }]
      : [];
  });
  return [...last.values(), ...debts].sort((a, b) => a.month.localeCompare(b.month) || b.amount - a.amount);
}

/* --------------------------------------------------------------------------
 * New goals
 * ------------------------------------------------------------------------ */

export interface PurchaseStart {
  label: string;
  name: string;
  price: number;
  maxPrice: number;
  purchase: Purchase;
  onceLabel: string;
  afterLabel: string;
}
type Purchase = NonNullable<Goal['purchase']>;

const start = (
  type: PurchaseType, label: string, name: string, price: number, maxPrice: number,
  [once, after, down, installments, rate]: [number, number, number, number, number],
  payment: Purchase['payment'], onceLabel: string, afterLabel: string
): PurchaseStart => ({
  label, name, price, maxPrice, onceLabel, afterLabel,
  purchase: { type, once, after, tradeIn: 0, payment, down, installments, rate },
});

/** Only somewhere to start from, for the user to correct. */
export const PURCHASES: Record<PurchaseType, PurchaseStart> = {
  CAR: start('CAR', 'Carro', 'um carro', 60000, 300000, [2400, 650, 20000, 36, 1.6], 'FINANCED', 'Documentos e transferência', 'Seguro, imposto e combustível'),
  MOTORCYCLE: start('MOTORCYCLE', 'Moto', 'uma moto', 18000, 80000, [900, 220, 6000, 24, 0], 'INSTALLMENTS', 'Documentos', 'Seguro e combustível'),
  HOME: start('HOME', 'Casa', 'uma casa', 400000, 2000000, [20000, 700, 80000, 360, 0.85], 'FINANCED', 'Imposto e cartório', 'Condomínio e IPTU'),
  TRIP: start('TRIP', 'Viagem', 'uma viagem', 9800, 60000, [0, 0, 0, 10, 0], 'CASH', 'Seguro e documentos', 'Custos depois'),
  DEVICE: start('DEVICE', 'Eletrônico', 'um computador', 6000, 30000, [0, 0, 0, 10, 0], 'INSTALLMENTS', 'Acessórios', 'Assinaturas'),
  WORKS: start('WORKS', 'Reforma', 'uma reforma', 25000, 200000, [0, 0, 0, 12, 0], 'CASH', 'Imprevistos', 'Manutenção'),
  COURSE: start('COURSE', 'Curso', 'um curso', 9000, 80000, [300, 0, 0, 12, 0], 'INSTALLMENTS', 'Matrícula e material', 'Transporte e material'),
  PARTY: start('PARTY', 'Festa', 'uma festa', 15000, 100000, [0, 0, 0, 10, 0], 'CASH', 'Imprevistos', 'Custos depois'),
  OTHER: start('OTHER', 'Outra coisa', 'outra coisa', 5000, 100000, [0, 0, 0, 10, 0], 'CASH', 'Custos à parte', 'Custos depois'),
};

export function withPurchaseType(goal: Goal, type: PurchaseType): Goal {
  const { name, price, purchase } = PURCHASES[type];
  return {
    ...goal,
    name,
    price,
    purchase: { ...purchase, ...(type === 'TRIP' ? { trip: { people: 2, days: 10, fare: 1400, daily: 350 } } : {}) },
  };
}

/** What the months of a reserve are made of. */
export type ReserveBase = 'BILLS' | 'ESSENTIAL' | 'ALL';
export const getReserveMonth = (room: MonthRoom, base: ReserveBase): number =>
  base === 'BILLS' ? room.bills : base === 'ESSENTIAL' ? room.essentialBills : round2(room.bills + sumOf(room.habits, (h) => h.average));

export function createGoal(kind: Goal['kind'], id: string, room?: MonthRoom, debt?: DebtContract): Goal {
  const base: Goal = { id, kind, name: '', price: 0, cofrinhos: [], pace: 'FREE' };
  if (kind === 'BUY') return withPurchaseType(base, 'CAR');
  if (kind === 'SAVE') {
    const month = room ? getReserveMonth(room, 'BILLS') || getReserveMonth(room, 'ALL') : 0;
    return { ...base, name: 'emergências', price: Math.round((month * 6) / 100) * 100 || 5000 };
  }
  return debt
    ? {
        ...base,
        name: debt.name,
        debtId: debt.id,
        // Used if the bank stops listing the contract
        debt: { installment: debt.monthlyInstallment, left: Math.max(0, debt.totalInstallments - debt.paidInstallments), rate: debt.interestRateMonthly },
      }
    : { ...base, name: 'Dívida', debt: { installment: 300, left: 12, rate: 2 } };
}

const capital = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
/** "um carro" as a title: "Carro". */
export const getGoalTitle = (goal: Pick<Goal, 'kind' | 'name'>): string =>
  capital(goal.name.trim().replace(/^(um|uma|uns|umas|o|a|os|as)\s+/i, '')) || (goal.kind === 'SAVE' ? 'Guardar' : goal.kind === 'DEBT' ? 'Dívida' : 'Compra');

/* --------------------------------------------------------------------------
 * What was agreed
 * ------------------------------------------------------------------------ */

/** The choice of a month takes the place of an older one for the same month. */
export function withAgreement(path: PathPlan, agreement: PathPlan['agreements'][number]): PathPlan {
  return {
    ...path,
    agreements: [...path.agreements.filter((a) => a.month !== agreement.month), agreement].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/** What is being tried on any screen, as the choice of a month. The other choices of the last one stay. */
export function makeAgreement(path: PathPlan, month: string, room: MonthRoom, plans: readonly GoalPlan[], cuts = path.agreements.at(-1)?.cuts): MonthAgreement {
  return {
    month,
    limits: room.habits.flatMap((h) => (h.tagId !== null && Math.abs(h.limit - h.average) >= 1 ? [{ tagId: h.tagId, was: h.average, limit: h.limit }] : [])),
    goals: plans.map((p) => ({ goalId: p.goal.id, amount: p.now, end: p.end })),
    ...(cuts && cuts.length > 0 ? { cuts } : {}),
  };
}

export class PathError extends Error {}

/** Checks what came from outside and keeps only the known fields. Throws `PathError` in Portuguese. */
export function parsePath(raw: unknown): PathPlan {
  const bad = (what: string) => new PathError(`Valor inválido em ${what}.`);
  type Dict = Record<string, unknown>;
  const dict = (v: unknown, what: string): Dict => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(what);
    return v as Dict;
  };
  const list = (v: unknown, what: string, max: number): unknown[] => {
    if (!Array.isArray(v) || v.length > max) throw bad(what);
    return v;
  };
  const num = (v: unknown, what: string, max = 1e9): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) throw bad(what);
    return v;
  };
  const int = (v: unknown, what: string, min: number, max: number): number => {
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw bad(what);
    return v as number;
  };
  const text = (v: unknown, what: string, max = 80): string => {
    if (typeof v !== 'string' || v.length > max) throw bad(what);
    return v;
  };
  const month = (v: unknown, what: string): string => {
    if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw bad(what);
    return v;
  };
  const oneOf = <T extends string>(v: unknown, options: readonly T[], what: string): T => {
    if (!options.includes(v as T)) throw bad(what);
    return v as T;
  };
  const debtOf = (v: unknown): GoalDebt => {
    const d = dict(v, 'dívida');
    return { installment: num(d.installment, 'parcela'), left: int(d.left, 'parcelas que faltam', 0, MAX_MONTHS), rate: num(d.rate, 'juros', 100) };
  };
  const purchaseOf = (v: unknown): Purchase => {
    const p = dict(v, 'compra');
    const trip = p.trip === undefined ? undefined : dict(p.trip, 'viagem');
    return {
      type: oneOf(p.type, Object.keys(PURCHASES) as PurchaseType[], 'tipo de compra'),
      once: num(p.once, 'custos à parte'),
      after: num(p.after, 'custos por mês'),
      tradeIn: num(p.tradeIn, 'troca'),
      payment: oneOf(p.payment, ['CASH', 'INSTALLMENTS', 'FINANCED'], 'forma de pagamento'),
      down: num(p.down, 'entrada'),
      installments: int(p.installments, 'parcelas', 1, MAX_MONTHS),
      rate: num(p.rate, 'juros', 100),
      ...(trip
        ? { trip: { people: int(trip.people, 'pessoas', 1, 100), days: int(trip.days, 'dias', 1, 1000), fare: num(trip.fare, 'passagem'), daily: num(trip.daily, 'gasto por dia') } }
        : {}),
    };
  };
  const goalOf = (v: unknown): Goal => {
    const g = dict(v, 'destino');
    const kind = oneOf(g.kind, ['BUY', 'SAVE', 'DEBT'], 'tipo do destino');
    const pace = oneOf(g.pace, ['FREE', 'DATE', 'AMOUNT'], 'ritmo');
    if (kind === 'BUY' && g.purchase === undefined) throw bad('compra');
    if (kind === 'DEBT' && g.debtId === undefined && g.debt === undefined) throw bad('dívida');
    return {
      id: text(g.id, 'destino'),
      kind,
      name: text(g.name, 'nome').trim(),
      price: num(g.price, 'valor'),
      ...(kind === 'BUY' ? { purchase: purchaseOf(g.purchase) } : {}),
      ...(kind === 'DEBT' && g.debtId !== undefined ? { debtId: text(g.debtId, 'dívida') } : {}),
      ...(kind === 'DEBT' && g.debt !== undefined ? { debt: debtOf(g.debt) } : {}),
      cofrinhos: list(g.cofrinhos, 'cofrinhos', 200).map((c) => {
        const { id, amount } = dict(c, 'cofrinhos');
        return { id: text(id, 'cofrinhos'), ...(amount === undefined ? {} : { amount: num(amount, 'cofrinhos') }) };
      }),
      pace,
      ...(pace === 'DATE' ? { by: month(g.by, 'data') } : {}),
      ...(pace === 'AMOUNT' ? { monthly: num(g.monthly, 'valor por mês') } : {}),
      ...(g.isFirm === true ? { isFirm: true } : {}),
    };
  };
  const typedOf = (v: unknown): NonNullable<PathPlan['typed']> => {
    const t = dict(v, 'valores digitados');
    return {
      bills: list(t.bills, 'contas digitadas', 100).map((x) => {
        const b = dict(x, 'contas digitadas');
        return { name: text(b.name, 'nome da conta'), amount: num(b.amount, 'valor da conta'), essential: b.essential === true };
      }),
      habits: list(t.habits, 'gastos digitados', 100).map((x) => {
        const h = dict(x, 'gastos digitados');
        return { name: text(h.name, 'nome do gasto'), amount: num(h.amount, 'valor do gasto') };
      }),
    };
  };
  const incomeOf = (v: unknown): IncomePlan => {
    const i = dict(v, 'renda');
    if (i.since !== undefined && !(typeof i.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.since) && !Number.isNaN(Date.parse(i.since)))) throw bad('data da renda');
    return {
      id: text(i.id, 'renda', 300),
      name: text(i.name, 'nome da renda', 200).trim(),
      keys: list(i.keys, 'renda', 200).map((k) => text(k, 'renda', 300)),
      rhythm: oneOf(i.rhythm, ['MONTH', 'HALF', 'WEEK', 'LOOSE'], 'ritmo da renda'),
      ...(i.since === undefined ? {} : { since: i.since as string }),
      payments: list(i.payments, 'dias da renda', 31).map((x) => {
        const p = dict(x, 'dias da renda');
        return { amount: num(p.amount, 'valor da renda'), day: int(p.day, 'dia do pagamento', 1, 31), isBusiness: p.isBusiness === true };
      }),
    };
  };
  const p = dict(raw, 'plano');
  const ease = p.ease === undefined ? undefined : dict(p.ease, 'corte');
  const goals = list(p.goals, 'destinos', 50).map(goalOf);
  if (new Set(goals.map((g) => g.id)).size !== goals.length) throw bad('destinos');
  const agreements = list(p.agreements, 'combinados', 1200).map((v) => {
    const a = dict(v, 'combinado');
    return {
      month: month(a.month, 'mês'),
      limits: list(a.limits, 'limites', 500).map((l) => {
        const d = dict(l, 'limite');
        return { tagId: text(d.tagId, 'limite'), was: num(d.was, 'limite'), limit: num(d.limit, 'limite') };
      }),
      goals: list(a.goals, 'destinos', 50).map((x) => {
        const d = dict(x, 'destino');
        return { goalId: text(d.goalId, 'destino'), amount: num(d.amount, 'valor por mês'), end: d.end === null ? null : month(d.end, 'data') };
      }),
      ...(a.cuts === undefined
        ? {}
        : {
            cuts: list(a.cuts, 'contas cortadas', 200).map((x) => {
              const d = dict(x, 'conta cortada');
              return { id: text(d.id, 'conta cortada'), name: text(d.name, 'conta cortada', 200), amount: num(d.amount, 'conta cortada') };
            }),
          }),
    };
  });
  if (new Set(agreements.map((a) => a.month)).size !== agreements.length) throw bad('combinados');
  return {
    goals,
    order: oneOf(p.order, ['TOGETHER', 'ONE_BY_ONE'], 'ordem'),
    ...(p.incomeVaries === true ? { incomeVaries: true } : {}),
    ...(p.payDay === undefined ? {} : { payDay: int(p.payDay, 'dia do pagamento', 1, 31) }),
    ...(p.incomes === undefined ? {} : { incomes: list(p.incomes, 'rendas', 100).map(incomeOf) }),
    ...(p.investing === undefined ? {} : { investing: num(p.investing, 'investimento') }),
    ...(ease ? { ease: { cut: num(ease.cut, 'corte', 1), from: month(ease.from, 'começo do corte'), was: num(ease.was, 'compras') } } : {}),
    ...(p.typed === undefined ? {} : { typed: typedOf(p.typed) }),
    agreements: agreements.sort((a, b) => a.month.localeCompare(b.month)),
  };
}
