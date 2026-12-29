import type { BillChange, HabitStory, MonthDays, OddPurchase, Place } from '../habits';
import { getMonthName } from '../narrative';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
type Money = (value: number) => string;
const times = (value: number) => {
  const n = Math.round(value);
  return n <= 1 ? 'uma compra' : `${n} compras`;
};

/** The two days that take the most, when they do stand out. Null for a habit spread over the week. */
export function getTopDays(weekdays: readonly number[]): { days: number[]; share: number } | null {
  const order = weekdays.map((share, day) => ({ share, day })).sort((a, b) => b.share - a.share);
  const share = order[0].share + order[1].share;
  // Two days out of seven are 29% of any week
  if (share < 0.4 || order[1].share <= order[2].share) return null;
  return { days: [order[0].day, order[1].day].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)), share };
}

export function getHabitHeadline(habit: HabitStory, money: Money): string {
  const top = getTopDays(habit.weekdays);
  if (top && habit.perMonth >= 3) return `${DAYS[top.days[0]]} e ${DAYS[top.days[1]].toLowerCase()} levam\n${Math.round(top.share * 100)}% destas compras.`;
  return `${money(habit.average)} por mês,\nem ${times(habit.perMonth)}.`;
}

export function getHabitDetail(habit: HabitStory, money: Money): string {
  const { months, average } = habit;
  const before = months.slice(0, -3);
  const { length } = habit.places.filter((p) => p.perMonth > 0);
  const parts = [`${habit.name}: cada compra leva ${money(habit.ticket)} em média${length > 1 ? `, em ${length} lugares` : ''}.`];
  if (before.length >= 3) {
    const old = before.reduce((sum, m) => sum + m.amount, 0) / before.length;
    const change = average - old;
    if (old > 0 && Math.abs(change) / old >= 0.1) parts.push(`São ${money(Math.abs(change))} a ${change > 0 ? 'mais' : 'menos'} por mês do que antes.`);
  }
  return parts.join(' ');
}

/** "toda sexta", "4 vezes por mês", "de vez em quando". */
export function getFrequency(place: Pick<Place, 'perMonth' | 'weekday'>): string {
  const { perMonth, weekday } = place;
  if (weekday !== null && perMonth >= 3) return `${weekday === 0 || weekday === 6 ? 'todo' : 'toda'} ${DAYS[weekday].toLowerCase()}`;
  if (perMonth >= 1.5) return `${Math.round(perMonth)} vezes por mês`;
  if (perMonth >= 0.8) return 'uma vez por mês';
  return perMonth > 0 ? 'de vez em quando' : 'parou';
}

export const getStreakText = (streak: number): string => (streak === 0 ? 'nenhum mês seguido' : streak === 1 ? '1 mês' : `${streak} meses seguidos`);

export function getOddText(odd: OddPurchase): string {
  if (odd.reason === 'FIRST') return 'primeira vez neste lugar';
  const n = Math.round(odd.times!);
  return n === 2 ? 'o dobro do costume' : n === 3 ? 'o triplo do costume' : `${n} vezes o costume`;
}

export function getBillChangeText(change: BillChange, money: Money, short: (month: string) => string): string {
  switch (change.kind) {
    case 'ENDS': return `acaba em ${short(change.month)}`;
    case 'STEP': return `${change.by > 0 ? '+' : '-'}${money(Math.abs(change.by))} em ${short(change.month)}`;
    case 'VARIES': return `de ${money(change.low)} a ${money(change.high)}`;
    case 'SAME': return `igual há ${change.months} meses`;
    default: return 'ainda sem histórico';
  }
}

export function getDaysHeadline(view: MonthDays, month: string, today: string, money: Money): string {
  if (month < today.slice(0, 7)) return `${money(view.spent / view.days.length)} por dia\nem ${getMonthName(month)}.`;
  if (view.usual <= 0) return `${money(view.spent)} no dia a dia\nde ${getMonthName(month)}.`;
  if (view.left === 0) return `${getMonthName(month)[0].toUpperCase()}${getMonthName(month).slice(1)}\ntermina hoje.`;
  if (view.perDay <= 0) return 'O dia a dia deste mês\njá foi usado.';
  return `${money(view.perDay)} por dia\naté o dia ${view.days.length}.`;
}
