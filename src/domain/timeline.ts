import { getCofrinhoYieldForecast, getCreditCardInvoices, getMonthlySummary, round2, splitPutAside } from './calculations';
import { todayIso } from './localDate';
import { getCardTiming } from './moneyFlow';
import { getTransactionsByMonth } from './stateCache';
import type { FinanceState } from './types';

export interface TimelineBill {
  /** Empty when the card's due day is unknown. */
  dueDate: string;
  amount: number;
}

export interface TimelineMonth {
  month: string;
  phase: 'past' | 'current' | 'future';
  income: number;
  spent: number;
  saved: number;
  invested: number;
  /** Bought on the card and still to be paid at the end of the month. */
  cardLater: number;
  /** Bought in earlier months and paid in this one. */
  cardEarlier: number;
  /** What was left (or, negative, missing) after spending, saving and investing, as on Home. */
  result: number;
  /** Future months only: what is already bought on the cards and due then. */
  bills: TimelineBill[];
  billsTotal: number;
  /** Still to come: the rest of the current month, or all of a future one. */
  yieldForecast: number;
}

/** Saved and invested, less what came back from either. */
export const getPutAside = (m: Pick<TimelineMonth, 'saved' | 'invested'>): number => round2(m.saved + m.invested);

/**
 * Every month with something to tell, oldest first: what became of the months lived, and the
 * card bills already known of the months ahead. `selected` is always there, even when empty.
 */
export function getMonthTimeline(
  state: FinanceState,
  selected: string,
  today: string = todayIso()
): TimelineMonth[] {
  const now = today.slice(0, 7);
  const billsByMonth = new Map<string, TimelineBill[]>();
  for (const group of getCreditCardInvoices(state, now, today)) {
    for (const bill of group.allBills) {
      if (bill.month <= now || bill.remainingAmount <= 0) continue;
      const list = billsByMonth.get(bill.month) ?? [];
      list.push({ dueDate: bill.dueDate, amount: bill.remainingAmount });
      billsByMonth.set(bill.month, list);
    }
  }

  const months = new Set([now, selected, ...billsByMonth.keys()]);
  for (const month of getTransactionsByMonth(state).keys()) if (month <= now) months.add(month);

  const forecastOf = (month: string) =>
    round2(getCofrinhoYieldForecast(state, month, today).reduce((sum, item) => sum + item.amount, 0));
  return [...months].sort().flatMap((month): TimelineMonth[] => {
    if (month > now) {
      const bills = (billsByMonth.get(month) ?? []).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const billsTotal = round2(bills.reduce((sum, bill) => sum + bill.amount, 0));
      return [{ month, phase: 'future', income: 0, spent: 0, saved: 0, invested: 0, cardLater: 0, cardEarlier: 0, result: 0, bills, billsTotal, yieldForecast: forecastOf(month) }];
    }
    const s = getMonthlySummary(state, month, month === now ? today : undefined);
    const { saved, invested } = splitPutAside(s);
    const card = getCardTiming(state, `${month}-01`, month === now ? today : `${month}-31`, today);
    const isEmpty = [s.receitas, s.despesas, saved, invested, card.later, card.earlier].every((v) => Math.abs(v) < 0.005);
    if (isEmpty && month !== now && month !== selected) return [];
    return [
      {
        month,
        phase: month === now ? 'current' : 'past',
        income: s.receitas,
        spent: s.despesas,
        saved,
        invested,
        cardLater: card.later,
        cardEarlier: card.earlier,
        result: round2(s.receitas - s.despesas - saved - invested + card.later - card.earlier),
        bills: [],
        billsTotal: 0,
        yieldForecast: month === now ? forecastOf(month) : 0,
      },
    ];
  });
}
