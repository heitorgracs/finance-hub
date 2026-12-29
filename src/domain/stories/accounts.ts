import type { Runway } from '../ahead';
import {
  getAccountBalancesSummary,
  getCreditCardInvoices,
  getDebtsSummary,
  round2,
  shiftMonth,
  type ClassifiedTransaction,
  type CreditCardBillWithPayments,
  type CreditCardInvoicesGroup,
} from '../calculations';
import { getMonthName, getMonthTitle } from '../narrative';
import type { DebtContract, FinanceState, FinancialAccount, PluggyItemConnection } from '../types';
import { getOwedBills } from '../../utils/billStatus';
import { formatDateBR } from '../../utils/format';

/**
 * Sentences and figures of Transações, Contas, Faturas and Dívidas. Every number comes from
 * `calculations.ts`; what is added here is only how to say it.
 */
export type StoryPart =
  | string
  | {
      /** Name of the figure, so the screen can explain it. */
      figure: string;
      amount: number;
      /** A plain number, not money. */
      count?: boolean;
    };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/* --------------------------------------------------------------------------
 * Transações
 * ------------------------------------------------------------------------ */

export interface FlowTotals {
  income: number;
  spent: number;
  invested: number;
  /** Income minus spending. */
  result: number;
  /** How many transactions are in the totals. */
  counted: number;
}

/** Refunds reduce spending, and redemptions reduce what was invested. */
export function sumFlows(items: ClassifiedTransaction[]): FlowTotals {
  const sum = (kind: ClassifiedTransaction['kind']) =>
    items.reduce((acc, item) => (item.kind === kind ? acc + item.amount : acc), 0);
  const income = round2(sum('INCOME'));
  const spent = round2(sum('EXPENSE') - sum('REFUND'));
  const invested = round2(sum('APORTE') - sum('RESGATE'));
  return { income, spent, invested, result: round2(income - spent), counted: items.length };
}

export interface TransactionsStoryInput {
  /** Transactions shown by the current filter. */
  count: number;
  totals: FlowTotals;
  /** Month on screen, or null when the filter covers every month. */
  month: string | null;
  filtered: boolean;
  currentYear: string;
  /** The list is what was saved or invested on Home, complete. */
  put?: { kind: 'SAVED' | 'INVESTED'; more: number; less: number; yielded: number };
}

export function getTransactionsStory({ count, totals, month, filtered, currentYear, put }: TransactionsStoryInput): {
  headline: StoryPart[];
  detail: StoryPart[];
} {
  const title = month ? getMonthTitle(month, currentYear) : null;
  if (count === 0) {
    return {
      headline: [
        filtered
          ? `Nenhum lançamento com esses filtros${title ? `\nem ${title}` : ''}.`
          : `Nenhum lançamento${title ? `\nem ${title}` : ''}.`,
      ],
      detail: [],
    };
  }

  if (put) {
    const { kind, more, less, yielded } = put;
    const [added, taken] = kind === 'SAVED' ? ['Guardou', 'retirou'] : ['Investiu', 'resgatou'];
    const net = round2(more - less);
    const both = more > 0 && less > 0;
    const detail: StoryPart[] = both
      ? [`${added} `, { figure: 'more', amount: more }, ` e ${taken} `, { figure: 'less', amount: less }, '. ']
      : [];
    if (Math.abs(yielded) >= 0.005) {
      detail.push('Com ', { figure: 'yield', amount: yielded }, ' de rendimento estimado, dá o valor mostrado em Mês.');
    }
    return {
      headline: [
        { figure: 'count', amount: count, count: true },
        ` ${plural(count, 'lançamento', 'lançamentos')}${title ? ` de ${title}` : ''}:\n`,
        { figure: 'net', amount: Math.abs(net) },
        net < 0
          ? kind === 'SAVED' ? ' retirados.' : ' resgatados.'
          : kind === 'SAVED' ? ' guardados.' : ' investidos.',
      ],
      detail,
    };
  }

  const { income, spent, invested, result, counted } = totals;
  const moves = [
    { figure: 'income', amount: income, one: 'soma', many: 'somam' },
    spent < 0
      ? { figure: 'spent', amount: -spent, one: 'devolveu', many: 'devolveram' }
      : { figure: 'spent', amount: spent, one: 'soma', many: 'somam' },
    invested < 0
      ? { figure: 'invested', amount: -invested, one: 'resgatou', many: 'resgataram' }
      : { figure: 'invested', amount: invested, one: 'soma', many: 'somam' },
  ].filter((move) => move.amount > 0);

  const noun = plural(count, 'lançamento', 'lançamentos');
  const left = count - counted;
  const leftOut =
    left > 0
      ? counted === 0
        ? 'Nada aqui entra nas somas do mês: são transferências suas, pagamentos de fatura ou itens ocultos.'
        : `${left} ${plural(left, 'não entra', 'não entram')} na soma: transferências suas, pagamentos de fatura ou itens ocultos.`
      : '';

  if (moves.length === 1) {
    const [move] = moves;
    return {
      headline: [
        { figure: 'count', amount: count, count: true },
        ` ${noun}${title ? ` de ${title}` : ''}\n${plural(count, move.one, move.many)} `,
        { figure: move.figure, amount: move.amount },
        '.',
      ],
      detail: leftOut ? [leftOut] : [],
    };
  }

  const detail: StoryPart[] = [];
  const say = (before: string, figure: string, amount: number, after = '') => {
    detail.push(before, { figure, amount }, after);
  };
  if (income > 0) say('Entraram ', 'income', income);
  if (spent !== 0) {
    say(income > 0 ? (spent > 0 ? ' e saíram ' : ' e voltaram ') : spent > 0 ? 'Saíram ' : 'Voltaram ', 'spent', Math.abs(spent));
  }
  if (detail.length > 0) detail.push('. ');
  if (invested > 0) say('Para investimentos foram ', 'invested', invested, '. ');
  if (invested < 0) say('Dos investimentos voltaram ', 'invested', -invested, '. ');
  if (income > 0 && spent > 0) {
    if (Math.abs(result) < 0.005) detail.push('O que entrou é igual ao que saiu. ');
    else say(result > 0 ? 'Entrou mais do que saiu: ' : 'Saiu mais do que entrou: ', 'result', Math.abs(result), '. ');
  }
  if (leftOut) detail.push(leftOut);
  return {
    headline: [
      { figure: 'count', amount: count, count: true },
      ` ${noun}${title ? `\nem ${title}` : ''}.`,
    ],
    detail,
  };
}

export function getReviewSentence(count: number): string {
  return count === 1
    ? '1 lançamento espera a sua confirmação'
    : `${count} lançamentos esperam a sua confirmação`;
}

/* --------------------------------------------------------------------------
 * Contas
 * ------------------------------------------------------------------------ */

export interface MoneyPlace {
  id: string;
  accountId: string;
  kind: 'account' | 'reserve';
  label: string;
  amount: number;
  /** For a cofrinho, what it earns. */
  rateLabel?: string;
}

/**
 * Where the money is: one place per account with balance and one per cofrinho. Adds up to the
 * available balances plus the reserves (overdrawn accounts have nothing to show). Cofrinhos of
 * other people are left out, as in every total.
 */
export function getMoneyPlaces(
  state: FinanceState,
  labelOf: (account: FinancialAccount) => string = (account) => account.name
): MoneyPlace[] {
  const banks = state.accounts.filter((a) => a.type !== 'CREDIT_CARD');
  const cofrinhos = state.cofrinhos ?? [];
  const own = cofrinhos.filter((c) => !c.excludeFromTotals && c.currentBalance > 0);
  const ownSum = round2(own.reduce((sum, c) => sum + c.currentBalance, 0));
  const withReserves = banks.filter((a) => a.reservesBalance > 0);

  const places: MoneyPlace[] = banks
    .filter((a) => a.availableBalance > 0)
    .map((a) => ({
      id: `account-${a.id}`,
      accountId: a.id,
      kind: 'account' as const,
      label: labelOf(a),
      amount: a.availableBalance,
    }))
    .sort((a, b) => b.amount - a.amount);

  const reserves = withReserves.flatMap((account): MoneyPlace[] => {
    const place = (id: string, label: string, amount: number, rateLabel?: string): MoneyPlace => ({
      id: `reserve-${id}`,
      accountId: account.id,
      kind: 'reserve',
      label,
      amount,
      rateLabel,
    });
    // What the bank reports one by one, when it matches the account's total
    const listed = (account.reserves ?? []).flatMap((reserve) => {
      const known = cofrinhos.find((c) => c.pluggyReserveId === reserve.id);
      if (known?.excludeFromTotals || reserve.amount <= 0) return [];
      return [place(reserve.id, known?.name ?? reserve.name, reserve.amount, known?.rateLabel)];
    });
    const matches = (total: number) => Math.abs(total - account.reservesBalance) < 0.02;
    if (listed.length > 0 && matches(listed.reduce((sum, p) => sum + p.amount, 0))) return listed;
    if (withReserves.length === 1 && own.length > 0 && matches(ownSum)) {
      return own.map((c) => place(c.id, c.name, c.currentBalance, c.rateLabel));
    }
    return [
      place(
        account.id,
        account.reservesCount > 1
          ? `${account.reservesCount} cofrinhos em ${labelOf(account)}`
          : `Cofrinho em ${labelOf(account)}`,
        account.reservesBalance
      ),
    ];
  });

  return [...places, ...reserves.sort((a, b) => b.amount - a.amount)];
}

export function getAccountsStory(state: FinanceState, today: string, runway: Runway | null = null): {
  headline: StoryPart[];
  detail: StoryPart[];
} {
  if (state.accounts.length === 0) {
    return { headline: ['Nenhuma conta cadastrada.'], detail: [] };
  }
  const { totalAvailable, totalReserves, totalCardDebts } = getAccountBalancesSummary(
    state,
    today.slice(0, 7),
    today
  );
  const hasPlan = runway !== null && runway.events.length > 0 && totalAvailable > 0;
  const until = runway ? `até o dia ${Number(runway.income.date.slice(8, 10))}` : '';
  const headline: StoryPart[] = hasPlan
    ? runway.free >= 0
      ? [{ figure: 'free', amount: runway.free }, ` livres\n${until}.`]
      : ['Faltam ', { figure: 'free', amount: -runway.free }, `\n${until}.`]
    : totalAvailable < 0
      ? ['Suas contas estão ', { figure: 'available', amount: -totalAvailable }, '\nno negativo.']
      : totalAvailable === 0
        ? ['Nada disponível nas contas hoje.']
        : [{ figure: 'available', amount: totalAvailable }, ' disponíveis hoje.'];
  const detail: StoryPart[] = hasPlan ? ['Há ', { figure: 'available', amount: totalAvailable }, ' nas contas, e parte já tem data para sair. '] : [];
  if (totalReserves > 0) {
    detail.push(
      totalAvailable > 0 ? 'Outros ' : 'Há ',
      { figure: 'reserves', amount: totalReserves },
      ' estão guardados em cofrinhos. '
    );
  }
  if (totalCardDebts > 0) {
    const hasFuture = getCreditCardInvoices(state, today.slice(0, 7), today).some((g) => getOwedBills(g).future > 0);
    detail.push(
      'No cartão já há ',
      { figure: 'cards', amount: totalCardDebts },
      hasFuture ? ' a pagar, com as parcelas futuras.' : ' a\u00a0pagar.'
    );
  }
  return { headline, detail };
}

/* --------------------------------------------------------------------------
 * Faturas
 * ------------------------------------------------------------------------ */

/** past: nothing left to pay. due: receiving purchases now, or closed and unpaid. */
export type BillMonthKind = 'past' | 'due' | 'future';

export interface CardBill {
  card: FinancialAccount;
  bill: CreditCardBillWithPayments;
}

export interface BillMonth {
  month: string;
  kind: BillMonthKind;
  amount: number;
  bills: CardBill[];
}

/** What a bill is worth on screen: its total once paid, what is left before that. */
export function getBillAmount(bill: CreditCardBillWithPayments): number {
  return bill.status === 'PAID' ? bill.totalAmount : bill.remainingAmount;
}

/** Bills of all cards by the month they are due, without holes between the first and the last. */
export function getBillTimeline(groups: readonly CreditCardInvoicesGroup[], today: string): BillMonth[] {
  const byMonth = new Map<string, BillMonth>();
  for (const group of groups) {
    const { openMonth } = getOwedBills(group);
    for (const bill of group.allBills) {
      if (bill.transactions.length === 0) continue;
      const kind: BillMonthKind =
        bill.status === 'PAID' ? 'past' : bill.status === 'CLOSED' || bill.month === openMonth ? 'due' : 'future';
      const entry = byMonth.get(bill.month) ?? { month: bill.month, kind, amount: 0, bills: [] };
      const rank = { due: 2, future: 1, past: 0 };
      if (rank[kind] > rank[entry.kind]) entry.kind = kind;
      entry.amount = round2(entry.amount + getBillAmount(bill));
      entry.bills.push({ card: group.account, bill });
      byMonth.set(bill.month, entry);
    }
  }
  const months = [...byMonth.keys()].sort();
  if (months.length === 0) return [];
  const timeline: BillMonth[] = [];
  for (let month = months[0]; month <= months[months.length - 1]; month = shiftMonth(month, 1)) {
    timeline.push(
      byMonth.get(month) ?? {
        month,
        kind: month < today.slice(0, 7) ? 'past' : 'future',
        amount: 0,
        bills: [],
      }
    );
  }
  return timeline;
}

/** Unpaid bills, the one due first at the start. */
function getUnpaidBills(groups: readonly CreditCardInvoicesGroup[]): CardBill[] {
  const dueOf = ({ bill }: CardBill) => bill.dueDate || `${bill.month}-31`;
  return groups
    .flatMap((group) => group.allBills.map((bill) => ({ card: group.account, bill })))
    .filter(({ bill }) => bill.remainingAmount > 0)
    .sort((a, b) => dueOf(a).localeCompare(dueOf(b)));
}

/** Month to open first: the next one to pay, or the latest with purchases. */
export function getNextBillMonth(groups: readonly CreditCardInvoicesGroup[], today: string): string | null {
  return getUnpaidBills(groups)[0]?.bill.month ?? getBillTimeline(groups, today).at(-1)?.month ?? null;
}

export function getBillsStory(
  groups: readonly CreditCardInvoicesGroup[],
  today: string,
  labelOf: (card: FinancialAccount) => string = (card) => card.name
): { headline: StoryPart[]; detail: StoryPart[] } {
  if (groups.length === 0) return { headline: ['Nenhum cartão cadastrado.'], detail: [] };
  const unpaid = getUnpaidBills(groups);
  if (unpaid.length === 0) return { headline: ['Nenhuma fatura a pagar.'], detail: [] };

  const year = today.slice(0, 4);
  const sum = (list: CardBill[]) => round2(list.reduce((acc, { bill }) => acc + bill.remainingAmount, 0));
  const isOverdue = ({ bill }: CardBill) => bill.dueDateKnown && bill.dueDate < today;
  const overdue = unpaid.filter(isOverdue);
  const ahead = unpaid.filter((item) => !isOverdue(item));
  const sameDue = (a: CardBill, b: CardBill) => a.bill.month === b.bill.month && a.bill.dueDate === b.bill.dueDate;
  const [first] = ahead;
  const next = first ? ahead.filter((item) => sameDue(item, first)) : [];
  const when = ({ bill }: CardBill) =>
    bill.dueDateKnown
      ? `${bill.dueDate === today ? 'vencem hoje' : `vencem em ${formatDateBR(bill.dueDate)}`}`
      : `na fatura de ${getMonthTitle(bill.month, year)}`;

  const detail: StoryPart[] = [];
  const headline: StoryPart[] = first
    ? [{ figure: 'next', amount: sum(next) }, ` ${when(first)}.`.replace(/ (em|na) /, '\n$1 ')]
    : [{ figure: 'overdue', amount: sum(overdue) }, ' em faturas vencidas.'];

  if (overdue.length > 0) {
    const [oldest] = overdue;
    if (first) detail.push({ figure: 'overdue', amount: sum(overdue) }, ' já venceram. ');
    detail.push(
      `Não encontramos o pagamento da fatura de ${getMonthName(oldest.bill.month)} do ${labelOf(oldest.card)}. `
    );
  }
  // The other cards' bill of the same cycle
  const later = ahead.find(
    (item) =>
      !next.includes(item) &&
      !next.some((n) => n.card.id === item.card.id) &&
      item.bill.month <= shiftMonth(first.bill.month, 1)
  );
  if (later) {
    detail.push(
      'Depois, ',
      { figure: 'later', amount: later.bill.remainingAmount },
      ` ${when(later)}, no ${labelOf(later.card)}. `
    );
  }
  const future = round2(groups.reduce((acc, group) => acc + getOwedBills(group).future, 0));
  if (future > 0) {
    const last = unpaid.map(({ bill }) => bill.month).sort().at(-1) as string;
    detail.push(
      'Parcelas já compradas somam ',
      { figure: 'future', amount: future },
      ` e vão até ${getMonthTitle(last, year)}.`
    );
  }
  return { headline, detail };
}

/* --------------------------------------------------------------------------
 * Sincronização
 * ------------------------------------------------------------------------ */

/** What a sync brought and how old the banks' data is: asking again does not make it newer. */
export function describeSync(
  added: number,
  connections: readonly PluggyItemConnection[],
  formatWhen: (iso: string) => string
): string {
  const news = added === 0 ? 'Nenhum lançamento novo.' : plural(added, '1 lançamento novo.', `${added} lançamentos novos.`);
  const oldest = connections
    .filter((c) => c.category !== 'B3_DIRECT' && c.nextSyncAt)
    .sort((a, b) => a.lastSyncedAt.localeCompare(b.lastSyncedAt))[0];
  if (!oldest) return news;
  return `${news} O banco lido há mais tempo é ${oldest.institutionName} (${formatWhen(oldest.lastSyncedAt).toLowerCase()}). A Pluggy lê de novo a partir de ${formatWhen(oldest.nextSyncAt!)}.`;
}

/* --------------------------------------------------------------------------
 * Dívidas
 * ------------------------------------------------------------------------ */

export function getInstallmentsLeft(debt: DebtContract): number {
  return debt.status === 'PAID_OFF' ? 0 : Math.max(0, debt.totalInstallments - debt.paidInstallments);
}

/** Month of the last instalment, counting one per month from the next due date. */
export function getDebtEndMonth(debt: DebtContract): string | null {
  const left = getInstallmentsLeft(debt);
  return left > 0 && debt.nextDueDate ? shiftMonth(debt.nextDueDate.slice(0, 7), left - 1) : null;
}

export function getDebtsStory(state: FinanceState, currentYear: string): {
  headline: StoryPart[];
  detail: StoryPart[];
} {
  const active = state.debts.filter((d) => d.status === 'ACTIVE');
  if (state.debts.length === 0) return { headline: ['Nenhuma dívida cadastrada.'], detail: [] };
  if (active.length === 0) return { headline: ['Nenhuma dívida em aberto.'], detail: [] };
  const { totalRemainingBalance, monthlyCommitment } = getDebtsSummary(state);
  const end = active.flatMap((d) => getDebtEndMonth(d) ?? []).sort().at(-1);
  const income = state.preferences.referenceMonthlyIncome;
  if (active.length === 1 && end) {
    const [debt] = active;
    const left = getInstallmentsLeft(debt);
    return {
      headline: [`${debt.name.length <= 22 ? debt.name : 'A dívida'} acaba\nem ${getMonthTitle(end, currentYear)}.`],
      detail: [
        'Faltam ',
        { figure: 'owed', amount: totalRemainingBalance },
        `, em ${left} ${plural(left, 'parcela', 'parcelas')} de `,
        { figure: 'monthly', amount: monthlyCommitment },
        income > 0 ? `. Cada uma leva ${Math.round((monthlyCommitment / income) * 100)}% da sua renda de referência.` : '.',
      ],
    };
  }
  const detail: StoryPart[] = [];
  if (monthlyCommitment > 0) {
    detail.push(
      plural(active.length, 'A parcela é de ', 'As parcelas somam '),
      { figure: 'monthly', amount: monthlyCommitment },
      income > 0
        ? ` por mês, ${Math.round((monthlyCommitment / income) * 100)}% da sua renda de referência.`
        : ' por mês.'
    );
  }
  if (end) detail.push(`${detail.length > 0 ? ' ' : ''}A última parcela é em ${getMonthTitle(end, currentYear)}.`);
  return {
    headline: [
      'Faltam ',
      { figure: 'owed', amount: totalRemainingBalance },
      plural(active.length, '\npara quitar a dívida.', '\npara quitar as dívidas.'),
    ],
    detail,
  };
}
