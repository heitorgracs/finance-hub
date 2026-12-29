import { classifyMonthTransactions, round2, shiftMonth } from './calculations';
import { getMonthRoom, getPath, median, type MonthRoom } from './goals';
import { todayIso } from './localDate';
import { getPayee, getRecurrenceViews, getRecurringShares, type RecurrenceView } from './recurrences';
import { getOrAdd } from './stateCache';
import type { FinanceState } from './types';

/** Complete months that a habit is read from. */
const MONTHS = 12;
const RECENT = 3;

/** One purchase of the day to day, by the user's part. */
interface Visit {
  id: string;
  date: string;
  month: string;
  amount: number;
  tagIds: string[];
  key: string;
  name: string;
}

export interface Place {
  key: string;
  name: string;
  tagIds: string[];
  /** Newest first. */
  visits: { id: string; date: string; amount: number }[];
  /** Times in a month, by the last three complete ones. */
  perMonth: number;
  /** The middle purchase. */
  ticket: number;
  /** Months in a row with at least one purchase, up to the last complete one or this one. */
  streak: number;
  /** 0 is Sunday. Only when most purchases fall on it. */
  weekday: number | null;
}

export interface HabitStory {
  /** Null for spending without a tag. */
  tagId: string | null;
  name: string;
  /** Complete months, oldest first. */
  months: { month: string; amount: number }[];
  average: number;
  limit: number;
  /** Times in a month and how much each one takes. */
  perMonth: number;
  ticket: number;
  /** Share of the purchases of the last six months on each day, from Sunday. */
  weekdays: number[];
  places: Place[];
}

export interface OddPurchase {
  id: string;
  name: string;
  date: string;
  amount: number;
  reason: 'FIRST' | 'ABOVE';
  /** Purchases there usually stay between these. Absent the first time. */
  usual?: { low: number; high: number };
  times?: number;
}

export interface HabitsView {
  room: MonthRoom;
  habits: HabitStory[];
  odd: OddPurchase[];
}

const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

function getVisits(state: FinanceState, months: string[], today: string): Visit[] {
  const recurring = getRecurringShares(state, months, today);
  return months.flatMap((month) =>
    classifyMonthTransactions(state, month).flatMap(({ tx, kind, amount, tagIds }): Visit[] =>
      kind !== 'EXPENSE' || tx.date > today || recurring?.has(tx.id) ? [] : [{ id: tx.id, date: tx.date, month, amount, tagIds, ...getPayee(tx) }]
    )
  );
}

function countStreak(months: ReadonlySet<string>, now: string): number {
  let month = months.has(now) ? now : shiftMonth(now, -1);
  let count = 0;
  for (; months.has(month); month = shiftMonth(month, -1)) count += 1;
  return count;
}

function toPlace(key: string, list: Visit[], now: string): Place {
  const visits = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const since = shiftMonth(now, -RECENT);
  const days = Array.from({ length: 7 }, (_, day) => visits.filter((v) => weekdayOf(v.date) === day).length);
  const top = Math.max(...days);
  return {
    key,
    name: visits[0].name,
    tagIds: visits[0].tagIds,
    visits: visits.map(({ id, date, amount }) => ({ id, date, amount })),
    perMonth: visits.filter((v) => v.month >= since && v.month < now).length / RECENT,
    ticket: median(visits.map((v) => v.amount)),
    streak: countStreak(new Set(visits.map((v) => v.month)), now),
    weekday: visits.length >= 4 && top / visits.length >= 0.6 ? days.indexOf(top) : null,
  };
}

const groupByPlace = (visits: Visit[], now: string): Place[] => {
  const byKey = new Map<string, Visit[]>();
  for (const v of visits) if (v.key) getOrAdd(byKey, v.key, () => []).push(v);
  return [...byKey].map(([key, list]) => toPlace(key, list, now));
};

/** A place by one of its purchases: how often, and for how many months in a row. */
export function getPlaceOf(state: FinanceState, txId: string, today: string = todayIso()): Place | null {
  const now = today.slice(0, 7);
  const visits = getVisits(state, Array.from({ length: MONTHS + 1 }, (_, i) => shiftMonth(now, i - MONTHS)), today);
  const key = visits.find((v) => v.id === txId)?.key;
  return key ? toPlace(key, visits.filter((v) => v.key === key), now) : null;
}

/** What is spent out of habit: where, when, how often, and what was not usual this month. */
export function getHabitsView(state: FinanceState, today: string = todayIso()): HabitsView {
  const now = today.slice(0, 7);
  const room = getMonthRoom(state, today);
  const complete = Array.from({ length: MONTHS }, (_, i) => shiftMonth(now, i - MONTHS));
  const visits = getVisits(state, [...complete, now], today);
  const known = new Set(state.tags.map((tag) => tag.id));
  const tagsOf = (v: Visit): (string | null)[] => {
    const tags = v.tagIds.filter((id) => known.has(id));
    return tags.length > 0 ? tags : [null];
  };
  const byTag = new Map<string | null, Visit[]>();
  for (const v of visits) for (const id of tagsOf(v)) getOrAdd(byTag, id, () => []).push(v);
  const first = room.history[0]?.month ?? now;
  const recent = shiftMonth(now, -RECENT);
  const half = shiftMonth(now, -6);

  const habits = room.habits.map((habit): HabitStory => {
    const list = byTag.get(habit.tagId) ?? [];
    const times = list.filter((v) => v.month >= recent && v.month < now).length / Math.min(RECENT, Math.max(1, room.history.length));
    const days = Array.from({ length: 7 }, () => 0);
    const lately = list.filter((v) => v.month >= half);
    for (const v of lately) days[weekdayOf(v.date)] += 1;
    return {
      ...habit,
      months: complete
        .filter((month) => month >= first)
        .map((month) => ({ month, amount: round2(list.reduce((sum, v) => (v.month === month ? sum + v.amount / tagsOf(v).length : sum), 0)) })),
      perMonth: times,
      ticket: times > 0 ? round2(habit.average / times) : 0,
      weekdays: days.map((n) => (lately.length > 0 ? n / lately.length : 0)),
      places: groupByPlace(list, now).sort((a, b) => b.perMonth * b.ticket - a.perMonth * a.ticket || b.visits.length - a.visits.length),
    };
  });

  return { room, habits, odd: findOdd(visits, room, now) };
}

/** Purchases of this month far above the usual there, and the large ones in a new place. */
function findOdd(visits: Visit[], room: MonthRoom, now: string): OddPurchase[] {
  if (room.history.length < RECENT) return [];
  const before = new Map<string, number[]>();
  for (const v of visits) if (v.month < now && v.key) getOrAdd(before, v.key, () => []).push(v.amount);
  const common = median(visits.filter((v) => v.month < now).map((v) => v.amount));
  return visits
    .filter((v) => v.month === now && v.key)
    .flatMap((v): OddPurchase[] => {
      const past = before.get(v.key);
      const base = { id: v.id, name: v.name, date: v.date, amount: v.amount };
      if (!past) return v.amount >= Math.max(50, common * 2) ? [{ ...base, reason: 'FIRST' }] : [];
      if (past.length < 4) return [];
      const middle = median(past);
      const list = [...past].sort((a, b) => a - b);
      const usual = { low: list[Math.floor(list.length * 0.15)], high: list[Math.floor(list.length * 0.85)] };
      return v.amount >= middle * 2 && v.amount > usual.high * 1.25 && v.amount - middle >= 30
        ? [{ ...base, reason: 'ABOVE', usual, times: v.amount / middle }]
        : [];
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
}

/* --------------------------------------------------------------------------
 * Bills
 * ------------------------------------------------------------------------ */

export type BillChange =
  | { kind: 'ENDS'; month: string }
  /** The price moved and stayed there. */
  | { kind: 'STEP'; by: number; month: string }
  | { kind: 'VARIES'; low: number; high: number }
  | { kind: 'SAME'; months: number }
  | { kind: 'NEW' };

export interface BillStory {
  view: RecurrenceView;
  /** The day it is usually paid. */
  day: number | null;
  change: BillChange;
  perYear: number;
}

export function getBillChange(view: RecurrenceView): BillChange {
  if (view.rec.endsOn) return { kind: 'ENDS', month: view.rec.endsOn };
  const paid = view.months.flatMap((m) => (m.payment ? [{ month: m.month, amount: m.payment.total / (view.rec.share?.parts ?? 1) }] : []));
  if (paid.length < 3) return { kind: 'NEW' };
  const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.05, b * 0.01);
  const last = paid.at(-1)!.amount;
  let start = paid.length - 1;
  while (start > 0 && same(paid[start - 1].amount, last)) start -= 1;
  if (start === 0) return { kind: 'SAME', months: paid.length };
  const before = paid[start - 1].amount;
  // Every month a different amount is a bill that varies, not one that went up
  const steps = paid.filter((p, i) => i > 0 && !same(p.amount, paid[i - 1].amount)).length;
  if (steps <= Math.max(1, paid.length / 4)) return { kind: 'STEP', by: round2(last - before), month: paid[start].month };
  const amounts = paid.map((p) => p.amount);
  return { kind: 'VARIES', low: Math.min(...amounts), high: Math.max(...amounts) };
}

/** Confirmed bills of every month, the largest first. */
export function getBillStories(state: FinanceState, month: string, today: string = todayIso()): BillStory[] {
  return getRecurrenceViews(state, month, MONTHS, today)
    // What goes to an investment is still the user's, and the plan already counts it apart
    .filter(({ rec }) => rec.type === 'EXPENSE' && rec.cashFlowCategory !== 'APORTE')
    .map((view) => {
      const days = view.months.flatMap((m) => (m.payment ? [Number(m.payment.date.slice(8, 10))] : []));
      return { view, day: days.length > 0 ? Math.round(median(days)) : null, change: getBillChange(view), perYear: round2(view.usual * MONTHS) };
    })
    .sort((a, b) => Number(b.view.rec.enabled) - Number(a.view.rec.enabled) || b.view.usual - a.view.usual);
}

/* --------------------------------------------------------------------------
 * The days of a month
 * ------------------------------------------------------------------------ */

export interface MonthDay {
  day: number;
  date: string;
  /** Without the bills. */
  spent: number;
  /** The purchase that made most of it. */
  top?: string;
  ids: string[];
}
export interface MonthBill {
  id: string;
  name: string;
  day: number;
  amount: number;
  isPaid: boolean;
}
export interface MonthDays {
  days: MonthDay[];
  bills: MonthBill[];
  spent: number;
  /** What the day to day takes in a usual month, with what was agreed. */
  usual: number;
  /** Days after today; 0 in a month that is over. */
  left: number;
  /** For each day left. Negative is never shown as room. */
  perDay: number;
}

export function getMonthDays(state: FinanceState, month: string, today: string = todayIso(), room: MonthRoom = getMonthRoom(state, today)): MonthDays {
  const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const recurring = getRecurringShares(state, [month], today);
  const days = Array.from({ length: count }, (_, i): MonthDay & { max: number } => ({
    day: i + 1, date: `${month}-${String(i + 1).padStart(2, '0')}`, spent: 0, ids: [], max: 0,
  }));
  for (const { tx, kind, amount } of classifyMonthTransactions(state, month)) {
    if ((kind !== 'EXPENSE' && kind !== 'REFUND') || tx.date > today || recurring?.has(tx.id)) continue;
    // An installment counts in this month, on a day of another one
    const cell = days[tx.date.startsWith(month) ? Math.min(count, Number(tx.date.slice(8, 10))) - 1 : 0];
    cell.spent = round2(cell.spent + (kind === 'REFUND' ? -amount : amount));
    cell.ids.push(tx.id);
    if (kind === 'EXPENSE' && amount > cell.max) {
      cell.max = amount;
      cell.top = getPayee(tx).name;
    }
  }
  const bills = getBillStories(state, month, today).flatMap(({ view, day }): MonthBill[] => {
    const { rec, current, own } = view;
    if (!rec.enabled || current.status === 'NONE' || own <= 0) return [];
    const at = current.payment ? Number(current.payment.date.slice(8, 10)) : day;
    return at ? [{ id: rec.id, name: rec.description, day: Math.min(count, at), amount: own, isPaid: current.payment !== undefined }] : [];
  });
  const agreed = new Map((getPath(state).agreements.filter((a) => a.month <= month).at(-1)?.limits ?? []).map((l) => [l.tagId, l.limit]));
  const usual = round2(room.habits.reduce((sum, h) => sum + ((h.tagId !== null ? agreed.get(h.tagId) : undefined) ?? h.average), 0));
  const now = today.slice(0, 7);
  const left = month > now ? count : month < now ? 0 : count - Number(today.slice(8, 10));
  const spent = round2(days.reduce((sum, d) => sum + d.spent, 0));
  return {
    days: days.map(({ max: _, ...d }) => d),
    bills: bills.sort((a, b) => a.day - b.day),
    spent,
    usual,
    left,
    perDay: left > 0 ? round2(Math.max(0, usual - spent) / left) : 0,
  };
}
