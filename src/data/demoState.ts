import type { FinanceState, Transaction } from '../domain/types';
import { round2, shiftMonth } from '../domain/calculations';
import { DEMO_MONTH } from './demo';
import { createSeedState } from './seedData';

const pad = (n: number) => String(n).padStart(2, '0');
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/** Moves every date in the data by whole months; day 31 becomes the last day of a shorter month. */
export function moveDates<T>(data: T, months: number): T {
  if (months === 0) return data;
  const text = JSON.stringify(data).replace(/"(20\d\d-\d\d)(?:-(\d\d))?(T[^"]*)?"/g, (_all, month: string, day?: string, time = '') => {
    const next = shiftMonth(month, months);
    if (!day) return `"${next}"`;
    const last = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)), 0)).getUTCDate();
    return `"${next}-${pad(Math.min(Number(day), last))}${time}"`;
  });
  return JSON.parse(text) as T;
}

const SAVINGS = [
  { id: 'demo-viagem', name: 'Viagem', perMonth: 600, start: 3200, day: 8, cdiPercent: 115 },
  { id: 'demo-emergencia', name: 'Emergência', perMonth: 900, start: 11800, day: 9, cdiPercent: 105 },
];

/** The invented data as if today were the day it was written for, with cofrinhos and shared bills. */
export function createDemoState(today: string): FinanceState {
  const seed = createSeedState();
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(DEMO_MONTH, i - 11));
  const bank = 'acc-mp-checking';
  const base = { accountId: bank, bucketId: null, tagIds: [], isInternalTransfer: true, isHiddenFromReports: false, cashFlowCategory: 'INTERNAL' } as const;
  const moves = months.flatMap((month, i): Transaction[] => {
    const saved = SAVINGS.map((s) => ({
      ...base,
      tagIds: [],
      id: `tx-${s.id}-${i}`,
      description: `Dinheiro reservado ${s.name}`,
      amount: s.perMonth,
      type: 'EXPENSE' as const,
      date: `${month}-${pad(s.day)}`,
    }));
    const total = SAVINGS.reduce((sum, s) => sum + s.perMonth, 0);
    const pair = (id: string, accountId: string, type: 'INCOME' | 'EXPENSE', description: string): Transaction => ({
      ...base,
      tagIds: [],
      id: `tx-demo-${id}-${i}`,
      accountId,
      type,
      description,
      amount: total,
      date: `${month}-06`,
    });
    return [
      pair('out', 'acc-nubank-checking', 'EXPENSE', 'Pix enviado para a sua conta no Mercado Pago'),
      pair('in', bank, 'INCOME', 'Pix recebido da sua conta no Nubank'),
      ...saved,
    ];
  });
  // The sample pays round amounts: here each bill is paid in full, and the diagram has no unexplained part
  const now = `${DEMO_MONTH}-${today.slice(8)}`;
  // Only installments are known before they happen
  const purchases = seed.transactions.filter(
    (t) => !t.pluggyTransactionId?.startsWith('plg-tx-fat-') && (t.date <= now || t.installment)
  );
  const CARDS = [
    { card: 'acc-nubank-card', payer: 'acc-nubank-checking', name: 'Nubank' },
    { card: 'acc-mp-card', payer: bank, name: 'Mercado Pago' },
  ];
  const cardPayments = months.flatMap((month) => CARDS.flatMap(({ card, payer, name }): Transaction[] => {
    const amount = round2(
      purchases
        .filter((t) => t.accountId === card && t.invoiceMonth === month && !t.isHiddenFromReports)
        .reduce((sum, t) => sum + (t.type === 'EXPENSE' ? t.amount : -t.amount), 0)
    );
    if (amount <= 0) return [];
    const date = `${month}-01`;
    return [
      { ...base, tagIds: [], id: `tx-demo-bill-out-${card}-${month}`, accountId: payer, description: `Pagamento de fatura do ${name}`, amount, type: 'EXPENSE', date },
      { ...base, tagIds: [], id: `tx-demo-bill-in-${card}-${month}`, accountId: card, description: 'Pagamento recebido', amount, type: 'INCOME', date },
    ];
  }));
  const cofrinhos = SAVINGS.map((s) => ({
    id: s.id,
    name: s.name,
    rateLabel: `${s.cdiPercent}% CDI`,
    cdiPercent: s.cdiPercent,
    currentBalance: round2(s.start + s.perMonth * months.length),
    lastUpdatedDate: `${DEMO_MONTH}-21`,
    purpose: 'SAVINGS' as const,
    countYieldAsIncome: true,
  }));
  const reserves = round2(cofrinhos.reduce((sum, c) => sum + c.currentBalance, 0));
  const state: FinanceState = {
    ...seed,
    accounts: seed.accounts.map((a) =>
      a.id === bank ? { ...a, reservesBalance: reserves, reservesCount: cofrinhos.length } : { ...a, reservesBalance: 0, reservesCount: 0 }
    ),
    recurrences: seed.recurrences.map((r) => ({
      ...r,
      essential: ['rec-aluguel', 'rec-internet'].includes(r.id),
      ...(r.id === 'rec-aluguel' ? { share: { parts: 2, with: 'Bia', settle: 'I_PAY' as const } } : {}),
    })),
    cofrinhos,
    transactions: [...purchases, ...moves, ...cardPayments],
    path: {
      goals: [
        { id: 'demo-goal-reserve', kind: 'SAVE', name: 'emergências', price: 60000, cofrinhos: [{ id: 'demo-emergencia' }], pace: 'FREE' },
        {
          id: 'demo-goal-trip', kind: 'BUY', name: 'uma viagem', price: 14000, cofrinhos: [{ id: 'demo-viagem' }], pace: 'FREE',
          purchase: { type: 'TRIP', once: 0, after: 0, tradeIn: 0, payment: 'CASH', down: 0, installments: 1, rate: 0 },
        },
      ],
      order: 'TOGETHER',
      agreements: [],
    },
    preferences: { ...seed.preferences, userName: 'Exemplo' },
  };
  const moved = moveDates(state, monthIndex(today) - monthIndex(DEMO_MONTH));
  const transactions = moved.transactions
    .filter((t) => t.date <= today || t.installment)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return { ...moved, transactions };
}
