import { round2, type CreditCardInvoicesGroup } from '../domain/calculations';
import type { CreditCardBill, FinancialAccount } from '../domain/types';

export const BILL_STATUS_META: Record<
  CreditCardBill['status'],
  { label: string; color: string }
> = {
  OPEN: { label: 'Em aberto', color: 'var(--accent)' },
  CLOSED: { label: 'Fechada · a pagar', color: 'var(--semantic-warning)' },
  PAID: { label: 'Paga', color: 'var(--semantic-income)' },
};

/** Closing and due days of a card, saying so when the bank did not report them. */
export function formatCardDays(card: FinancialAccount): string {
  const closing = card.closingDay ? `Fecha dia ${card.closingDay}` : 'Fechamento não informado';
  return card.dueDay ? `${closing} · Vence dia ${card.dueDay}` : closing;
}

export interface OwedBills {
  /** Month of the bill receiving purchases now. */
  openMonth: string | null;
  open: number;
  closed: number;
  future: number;
}

/**
 * Splits what is owed on a card by kind of bill; the three amounts add up to `totalUnpaid`.
 * `group.futureBills` cannot tell them apart: when a closed bill is unpaid, it also holds
 * the bill that is open now.
 */
export function getOwedBills(group: CreditCardInvoicesGroup): OwedBills {
  const openMonth =
    group.allBills
      .filter((bill) => bill.status === 'OPEN')
      .map((bill) => bill.month)
      .sort()[0] ?? null;
  const owed: OwedBills = { openMonth, open: 0, closed: 0, future: 0 };
  for (const bill of group.allBills) {
    if (bill.status === 'CLOSED') owed.closed += bill.remainingAmount;
    else if (bill.status === 'OPEN' && bill.month === openMonth) owed.open += bill.remainingAmount;
    else if (bill.status === 'OPEN') owed.future += bill.remainingAmount;
  }
  return {
    openMonth,
    open: round2(owed.open),
    closed: round2(owed.closed),
    future: round2(owed.future),
  };
}
