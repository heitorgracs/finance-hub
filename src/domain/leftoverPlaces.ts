import { round2 } from './calculations';
import type { MoneyFlow } from './moneyFlow';
import { describeSharePayment, isShareIncome } from './outsideIncome';
import { getBankCashEffect } from './reconciliation';
import { getTransactionsByAccount } from './stateCache';
import type { FinanceState, FinancialAccount } from './types';

export interface AccountChange {
  account: FinancialAccount;
  /** Balance before the period, rebuilt from today's balance and the transactions since then. */
  opening: number;
  closing: number;
  incoming: number;
  outgoing: number;
  change: number;
  /** What the money earned by itself, already inside `change`. */
  yielded: number;
  dividends: number;
  /** Shares that paid them. */
  tickers: string[];
  transactionIds: string[];
}

export interface LeftoverPlaces {
  /** Accounts whose balance changed, the largest change first. */
  accounts: AccountChange[];
  /** Changed the balances without being income or spending, with the sign it has in the leftover. */
  others: { label: string; amount: number }[];
  leftover: number;
}

/** In which accounts the leftover of a period is, or from which ones the shortfall came. */
export function getLeftoverPlaces(
  state: FinanceState,
  flow: Pick<MoneyFlow, 'from' | 'month' | 'day' | 'lastDay' | 'outside' | 'totals'>,
  today: string
): LeftoverPlaces {
  const end = `${flow.month}-${String(flow.day).padStart(2, '0')}`;
  const isWhole = flow.day === flow.lastDay;
  const isInside = (date: string) => {
    const month = date.slice(0, 7);
    return month >= flow.from && month <= flow.month && (isWhole || date.slice(0, 10) <= end);
  };
  const accounts = state.accounts.flatMap((account): AccountChange[] => {
    if (account.type === 'CREDIT_CARD') return [];
    let since = 0;
    let incoming = 0;
    let outgoing = 0;
    let yielded = 0;
    let dividends = 0;
    const tickers = new Set<string>();
    const transactionIds: string[] = [];
    for (const tx of getTransactionsByAccount(state).get(account.id) ?? []) {
      if (tx.date.slice(0, 7) < flow.from) continue;
      const cash = getBankCashEffect(tx);
      if (tx.date.slice(0, 10) <= today) since += cash;
      if (cash === 0 || !isInside(tx.date)) continue;
      if (cash > 0) incoming += cash;
      else outgoing -= cash;
      transactionIds.push(tx.id);
      if (tx.cashFlowCategory === 'DIVIDEND_REINVEST') {
        if (isShareIncome(tx)) {
          dividends += cash;
          const { ticker } = describeSharePayment(state, tx);
          if (ticker) tickers.add(ticker);
        } else yielded += cash;
      }
    }
    const change = round2(incoming - outgoing);
    if (change === 0) return [];
    const opening = round2(account.availableBalance - since);
    return [
      {
        account,
        opening,
        closing: round2(opening + change),
        incoming: round2(incoming),
        outgoing: round2(outgoing),
        change,
        yielded: round2(yielded),
        dividends: round2(dividends),
        tickers: [...tickers].sort(),
        transactionIds,
      },
    ];
  });
  accounts.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return { accounts, others: flow.outside, leftover: flow.totals.leftover };
}
