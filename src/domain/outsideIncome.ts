import { round2 } from './calculations';
import { getBankCashEffect } from './reconciliation';
import type { B3Position, FinanceState, Transaction } from './types';

/** Banks pay interest on the balance and dividends of shares as the same kind of credit. */
export function isShareIncome(tx: Transaction): boolean {
  return /dividend|capital|jcp|provento/i.test(tx.pluggyOriginal?.description ?? tx.description);
}

export interface SharePayment {
  tx: Transaction;
  /** Null when the bank does not say which share paid. */
  ticker: string | null;
  company: string | null;
  kind: string;
  /** Shares it was paid on, when the bank says so. */
  quantity: number | null;
  amount: number;
}

/** "Itaú Unibanco Holding S.A." as people say it; "Companhia … - SANEPAR" is SANEPAR. */
export function getCompanyName(positions: readonly B3Position[], ticker: string): string | null {
  const full = positions.find((p) => p.ticker.toUpperCase() === ticker)?.companyName;
  if (!full) return null;
  const known = full.match(/ - ([^-]+)$/)?.[1].trim();
  if (known) return known;
  const short = full.replace(/\s+(holding|participa[cç][oõ]es|s\.?\/?a\.?)(?=\s|$|,).*$/i, '').trim();
  return short || full;
}

/** Which share paid, read from what the bank wrote: "JUROS S/ CAPITAL DE CLIENTES ITUB4 S/ 11". */
export function describeSharePayment(state: Pick<FinanceState, 'b3Positions'>, tx: Transaction): SharePayment {
  const text = (tx.pluggyOriginal?.description ?? tx.description).toUpperCase();
  const ticker = text.match(/\b[A-Z]{4}\d{1,2}\b/)?.[0] ?? null;
  const quantity = Number(text.match(/\bS\/\s*(\d+)\s*$/)?.[1] ?? 0);
  return {
    tx,
    ticker,
    company: ticker && getCompanyName(state.b3Positions, ticker),
    kind: /CAPITAL|JCP/.test(text) ? 'Juros sobre capital próprio' : 'Dividendo',
    quantity: quantity > 0 ? quantity : null,
    amount: getBankCashEffect(tx),
  };
}

export interface OutsideIncome {
  payments: SharePayment[];
  /** Interest on the balance, by account. */
  interest: { accountId: string; amount: number; days: number }[];
}

/** Who paid the dividends and the interest that reached the accounts without counting as income. */
export function getOutsideIncome(state: FinanceState, ids: readonly string[]): OutsideIncome {
  const wanted = new Set(ids);
  const list = state.transactions.filter((tx) => wanted.has(tx.id));
  const interest = new Map<string, Transaction[]>();
  const result: OutsideIncome = { payments: [], interest: [] };
  for (const tx of list) {
    if (tx.cashFlowCategory !== 'DIVIDEND_REINVEST') continue;
    if (isShareIncome(tx)) result.payments.push(describeSharePayment(state, tx));
    else interest.set(tx.accountId, [...(interest.get(tx.accountId) ?? []), tx]);
  }
  result.payments.sort((a, b) => b.amount - a.amount);
  result.interest = [...interest].map(([accountId, txs]) => ({
    accountId,
    amount: round2(txs.reduce((sum, tx) => sum + getBankCashEffect(tx), 0)),
    days: new Set(txs.map((tx) => tx.date)).size,
  }));
  return result;
}

export type OutsideId = 'DIVIDENDS' | 'INTEREST' | 'TAXES' | 'HIDDEN_IN' | 'HIDDEN_OUT';

/** Each kind of money that no report counts, apart from the others. */
export function getOutsideId(tx: Transaction): OutsideId {
  if (tx.cashFlowCategory === 'DIVIDEND_REINVEST') return isShareIncome(tx) ? 'DIVIDENDS' : 'INTEREST';
  const cash = getBankCashEffect(tx);
  if (cash > 0) return 'HIDDEN_IN';
  return tx.cashFlowCategory === 'RESGATE' ? 'TAXES' : 'HIDDEN_OUT';
}
