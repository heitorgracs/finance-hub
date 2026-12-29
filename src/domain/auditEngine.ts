import {
  createCofrinhoResolver,
  getBucketProgress,
  getCofrinhoIncomeYieldItems,
  getCofrinhoMovement,
  getCofrinhoMoves,
  getCovered,
  getMonthlySummary,
  getMonthShortLabel,
  getMonthTransactions,
  getMovementsById,
  getNetWorthSnapshot,
  createIncomePartResolver,
  round2,
  shiftMonth,
} from './calculations';
import { todayIso } from './localDate';
import { findOrphanTransferHalves, getOwnTransferPairs } from './ownTransfers';
import { getCashReconciliation } from './reconciliation';
import { createPicker } from './stateCache';
import type { FinanceState, FinancialAccount, PluggyItemConnection, Transaction } from './types';

export interface AuditCheck {
  id: number; // 1..12
  title: string;
  status: 'PASS' | 'FAIL' | 'NOT_APPLICABLE';
  /** What was compared, or why it does not apply. PT-BR, ready for the screen. */
  detail: string;
  /** Months that failed. */
  months: string[];
}

export interface AccountingAudit {
  ok: boolean;
  months: string[];
  checks: AuditCheck[];
}

/** The functions the screens use. Tests replace one of them to prove a check can fail. */
export interface AuditCalculators {
  getMonthlySummary: typeof getMonthlySummary;
  getBucketProgress: typeof getBucketProgress;
  getCashReconciliation: typeof getCashReconciliation;
  getNetWorthSnapshot: typeof getNetWorthSnapshot;
  /** INTERNAL halves without partner, review or user choice. */
  findOrphanTransferHalves: (state: FinanceState) => Transaction[];
}

export interface AuditOptions {
  today?: string;
  calculators?: Partial<AuditCalculators>;
}

const TOLERANCE = 0.02;

const differs = (a: number, b: number) => Math.abs(round2(a - b)) > TOLERANCE + 1e-9;
const sum = (values: number[]) => round2(values.reduce((total, value) => total + value, 0));

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface RawTotals {
  receitas: number;
  despesas: number;
  investimentos: number;
  guardado: number;
  /** Part of `receitas` that is only an estimate. */
  yieldIncome: number;
}

/** The same withdrawal pays its expenses in order, until it runs out: what the earlier ones took. */
function getPaidBefore(state: FinanceState): Map<Transaction, number> {
  const before = new Map<Transaction, number>();
  const paid = new Map<string, number>();
  for (const tx of getCovered(state)) {
    const taken = paid.get(tx.coveredBy!) ?? 0;
    before.set(tx, taken);
    if (tx.type === 'EXPENSE') paid.set(tx.coveredBy!, taken + tx.amount);
  }
  return before;
}

const pickWithoutAccount = createPicker((_state: FinanceState, accounts: FinancialAccount[]) => {
  const accountIds = new Set(accounts.map((a) => a.id));
  return (tx) => !accountIds.has(tx.accountId);
});

/**
 * Totals read straight from the transactions. Written apart from calculations.ts on purpose:
 * sharing its classification would compare the reports with themselves.
 */
function getRawTotals(state: FinanceState, month: string, today: string): RawTotals {
  const accounts = new Map(state.accounts.map((a) => [a.id, a]));
  const bucketKinds = new Map(state.buckets.map((b) => [b.id, b.kind]));
  const resolveCofrinho = createCofrinhoResolver(state.cofrinhos);
  const raw: RawTotals = {
    receitas: 0,
    despesas: 0,
    investimentos: 0,
    guardado: 0,
    yieldIncome: 0,
  };

  const paidBefore = getPaidBefore(state);
  const coverOf = (tx: Transaction) => {
    const movement = tx.coveredBy ? getMovementsById(state).get(tx.coveredBy) : undefined;
    if (!movement || movement.flow >= 0 || !resolveCofrinho(movement.rawName)?.excludeFromTotals) return 0;
    return Math.max(0, Math.min(tx.amount, -movement.flow - (paidBefore.get(tx) ?? 0)));
  };

  for (const tx of getMonthTransactions(state, month, { includeInternal: true })) {
    const movement = getCofrinhoMovement(tx);
    if (movement) {
      const cofrinho = resolveCofrinho(movement.rawName);
      const paidToThem =
        cofrinho?.excludeFromTotals && movement.flow > 0 && tx.reserveUse === 'SPENDING' && !tx.isInternalTransfer;
      if (!paidToThem) {
        if (cofrinho?.excludeFromTotals) continue;
        if (cofrinho?.purpose === 'SAVINGS') raw.guardado += movement.flow;
        else raw.investimentos += movement.flow;
        continue;
      }
    }

    const category = tx.cashFlowCategory;
    if (tx.isInternalTransfer || category === 'INTERNAL') continue;
    const onCard = accounts.get(tx.accountId)?.type === 'CREDIT_CARD';
    if (onCard && tx.type === 'INCOME' && /pagamento\s+recebido/i.test(tx.description)) continue;

    if (category === 'RESGATE') {
      raw.investimentos += tx.type === 'EXPENSE' ? tx.amount : -tx.amount;
    } else if (tx.type === 'INCOME') {
      if (category === 'DIVIDEND_REINVEST') continue;
      if (onCard) raw.despesas -= tx.amount;
      else raw.receitas += tx.amount;
    } else if (tx.type === 'EXPENSE') {
      const invested =
        category === 'APORTE' || bucketKinds.get(tx.bucketId ?? '') === 'INVESTMENT';
      if (invested) raw.investimentos += tx.amount;
      else raw.despesas += tx.amount - coverOf(tx);
    }
  }

  for (const item of getCofrinhoIncomeYieldItems(state, month, today)) {
    raw.receitas += item.amount;
    raw.yieldIncome += item.amount;
    if (item.purpose === 'SAVINGS') raw.guardado += item.amount;
    else raw.investimentos += item.amount;
  }
  return raw;
}

export interface PairableTransfer {
  outgoing: Transaction;
  incoming: Transaction;
}

/**
 * Transfers between the user's own accounts still counted as spending and income. Uses the
 * same matching as the sync, so both always agree on what a transfer is.
 */
export function findPairableTransfers(state: FinanceState): PairableTransfer[] {
  return getOwnTransferPairs(state)
    .filter((pair) => !(pair.out.isInternalTransfer && pair.in.isInternalTransfer))
    .map((pair) => ({ outgoing: pair.out, incoming: pair.in }));
}

// Demo data uses ids such as "conn-nubank" and "plg-acc-nu-01". Accounts the user adds by
// hand ("conn-<time>-<random>", no Pluggy id) are neither demo nor Pluggy.
const isDemoConnection = (c: PluggyItemConnection) => /^conn-[a-z]+$/.test(c.id);
const isDemoAccount = (a: FinancialAccount) => Boolean(a.pluggyAccountId?.startsWith('plg-'));

/** Months the screens check: the current one and the ones just before it. */
export const AUDIT_MONTHS = 4;

export function runRecentAudit(state: FinanceState, options: AuditOptions = {}): AccountingAudit {
  const end = (options.today ?? todayIso()).slice(0, 7);
  const months = Array.from({ length: AUDIT_MONTHS }, (_, i) => shiftMonth(end, i - (AUDIT_MONTHS - 1)));
  return runAccountingAudit(state, months, options);
}

export function runAccountingAudit(
  state: FinanceState,
  months: string[],
  options: AuditOptions = {}
): AccountingAudit {
  const today = options.today ?? todayIso();
  const calc: AuditCalculators = {
    getMonthlySummary,
    getBucketProgress,
    getCashReconciliation,
    getNetWorthSnapshot,
    findOrphanTransferHalves,
    ...options.calculators,
  };

  const reports = months.map((month) => ({
    month,
    raw: getRawTotals(state, month, today),
    summary: calc.getMonthlySummary(state, month, today),
    budget: calc.getBucketProgress(state, month, today),
    cash: calc.getCashReconciliation(state, month, today),
    worth: calc.getNetWorthSnapshot(state, month, today),
  }));
  type Report = (typeof reports)[number];

  const checks: AuditCheck[] = [];

  /** Compares pairs of values month by month and reports the largest difference. */
  const checkMonths = (
    id: number,
    title: string,
    passDetail: string,
    pairsOf: (report: Report) => Array<[shown: number, expected: number]>
  ) => {
    const failed: string[] = [];
    let worst = { month: '', gap: 0 };
    for (const report of reports) {
      const gaps = pairsOf(report)
        .filter(([shown, expected]) => differs(shown, expected))
        .map(([shown, expected]) => Math.abs(round2(shown - expected)));
      if (gaps.length === 0) continue;
      failed.push(report.month);
      const gap = Math.max(...gaps);
      if (gap > worst.gap) worst = { month: report.month, gap };
    }
    checks.push({
      id,
      title,
      status: failed.length > 0 ? 'FAIL' : 'PASS',
      detail:
        failed.length > 0
          ? `Diferença de ${formatBRL(worst.gap)} em ${getMonthShortLabel(worst.month)}.`
          : passDetail,
      months: failed,
    });
  };

  const checkOnce = (
    id: number,
    title: string,
    passDetail: string,
    problem: string | null,
    failedMonths: string[] = []
  ) => {
    checks.push({
      id,
      title,
      status: problem ? 'FAIL' : 'PASS',
      detail: problem ?? passDetail,
      months: failedMonths,
    });
  };

  const skip = (id: number, title: string, reason: string) => {
    checks.push({ id, title, status: 'NOT_APPLICABLE', detail: reason, months: [] });
  };

  checkMonths(
    1,
    'Receitas menos gastos',
    'O resultado do mês confere com a soma dos lançamentos.',
    ({ raw, summary }) => [
      [summary.receitas, raw.receitas],
      [summary.despesas, raw.despesas],
      [summary.resultado, raw.receitas - raw.despesas],
    ]
  );

  checkMonths(
    2,
    'Sobra do mês',
    'Resultado menos investido e guardado confere com a sobra.',
    ({ raw, summary }) => [
      [summary.investimentos, raw.investimentos],
      [summary.guardado, raw.guardado],
      [
        summary.depoisDeInvestir,
        raw.receitas - raw.despesas - raw.investimentos - raw.guardado,
      ],
    ]
  );

  const reference = Math.max(0, state.preferences.referenceMonthlyIncome);
  const expectedBase = (month: string, received: number) => {
    if (month >= today.slice(0, 7)) return Math.max(reference, received);
    return round2(received) > 0 ? received : reference;
  };

  checkMonths(
    3,
    'Mês igual aos Limites',
    'As duas telas mostram os mesmos valores.',
    ({ raw, summary, budget }) => [
      [budget.actualIncome, summary.receitas],
      [budget.totalExpenseActual, summary.despesas],
      [budget.totalInvestmentActual, summary.investimentos],
      [budget.guardado, summary.guardado],
      [budget.remainingBalance, summary.depoisDeInvestir],
      // Targets need a sane base: the estimated yield alone must never set it.
      [budget.effectiveIncome, expectedBase(budget.month, raw.receitas - raw.yieldIncome)],
    ]
  );

  const bucketTotal = (budget: Report['budget'], kind: 'EXPENSE' | 'INVESTMENT') =>
    sum(budget.buckets.filter((b) => b.bucket.kind === kind).map((b) => b.actualAmount));

  checkMonths(
    4,
    'Baldes de gastos',
    'Baldes e gastos sem meta somam o total gasto.',
    ({ raw, budget }) => {
      const total =
        bucketTotal(budget, 'EXPENSE') + budget.uncategorizedTotal - budget.unassignedRefunds;
      return [
        [total, budget.totalExpenseActual],
        [total, raw.despesas],
      ];
    }
  );

  if (state.buckets.some((b) => b.kind === 'INVESTMENT')) {
    checkMonths(
      5,
      'Baldes de investimento',
      'Os baldes de investimento somam o total investido.',
      ({ raw, budget }) => [
        [bucketTotal(budget, 'INVESTMENT'), budget.totalInvestmentActual],
        [bucketTotal(budget, 'INVESTMENT'), raw.investimentos],
      ]
    );
  } else {
    skip(5, 'Baldes de investimento', 'Não há balde de investimento cadastrado.');
  }

  const loosePairs = findPairableTransfers(state).filter(
    ({ outgoing, incoming }) =>
      months.includes(outgoing.date.slice(0, 7)) || months.includes(incoming.date.slice(0, 7))
  );
  const looseHalves = calc
    .findOrphanTransferHalves(state)
    .filter((tx) => months.includes(tx.date.slice(0, 7)));
  const transferProblems = [
    loosePairs.length > 0
      ? `${loosePairs.length} ${
          loosePairs.length === 1 ? 'transferência conta' : 'transferências contam'
        } como gasto e receita ao mesmo tempo.`
      : '',
    looseHalves.length > 0
      ? `${looseHalves.length} ${
          looseHalves.length === 1 ? 'transferência está' : 'transferências estão'
        } sem o outro lado.`
      : '',
  ].filter(Boolean);
  checkOnce(
    6,
    'Transferências entre suas contas',
    'Toda transferência entre contas suas tem os dois lados e fica fora de gastos e receitas.',
    transferProblems.join(' ') || null,
    months.filter((month) =>
      [...loosePairs.flatMap((p) => [p.outgoing, p.incoming]), ...looseHalves].some((tx) =>
        tx.date.startsWith(month)
      )
    )
  );

  const cofrinhos = state.cofrinhos ?? [];
  const ownReserves = sum(
    cofrinhos.filter((c) => !c.excludeFromTotals).map((c) => c.currentBalance)
  );
  const thirdParty = cofrinhos.filter((c) => c.excludeFromTotals);
  const thirdPartyReserves = sum(thirdParty.map((c) => c.currentBalance));
  const bankAccounts = state.accounts.filter((a) => a.type !== 'CREDIT_CARD');
  const accountReserves = sum(bankAccounts.map((a) => a.reservesBalance));
  const rawAssets = sum([
    ...bankAccounts.map((a) => a.availableBalance),
    accountReserves,
    ...state.b3Positions.map((p) => p.netValue),
  ]);
  const rawLoans = sum(
    state.debts.filter((d) => d.status === 'ACTIVE').map((d) => d.remainingBalance)
  );

  checkMonths(
    7,
    'Patrimônio',
    'O que você tem menos o que deve confere, em qualquer mês escolhido.',
    ({ worth }) => [
      [worth.assets.totalAssets, rawAssets],
      [worth.liabilities.loanDebts, rawLoans],
      [worth.netWorth, rawAssets - rawLoans - worth.liabilities.cardDebts],
      // The snapshot is about today: it cannot change with the selected month.
      [worth.netWorth, reports[0].worth.netWorth],
      ...(cofrinhos.length > 0
        ? [[worth.assets.reserves, ownReserves] as [number, number]]
        : []),
    ]
  );

  const thirdPartyTitle = 'Dinheiro de outras pessoas';
  if (thirdParty.length === 0) {
    skip(8, thirdPartyTitle, 'Nenhum cofrinho é de outra pessoa.');
  } else {
    const countedAsIncome = thirdParty.some((c) => c.countYieldAsIncome);
    const countedAsReserve =
      thirdPartyReserves > TOLERANCE &&
      accountReserves - ownReserves >= thirdPartyReserves - TOLERANCE;
    checkOnce(
      8,
      thirdPartyTitle,
      'Cofrinhos de outras pessoas ficam fora do seu saldo e da sua renda.',
      countedAsIncome
        ? 'O rendimento de um cofrinho de outra pessoa está marcado como renda sua.'
        : countedAsReserve
          ? `${formatBRL(thirdPartyReserves)} de outra pessoa estão no seu saldo guardado.`
          : null
    );
  }

  checkMonths(
    9,
    'Sobra explicada pelas contas',
    'A sobra confere com a variação das suas contas.',
    ({ summary, cash }) => [
      [cash.unexplained, 0],
      [sum(cash.parts.map((p) => p.amount)) + cash.unexplained, summary.depoisDeInvestir],
    ]
  );

  checkMonths(
    10,
    'Partes somam o total',
    'As partes mostradas em cada cartão somam o total.',
    ({ summary }) => [
      [sum(summary.incomeParts.map((p) => p.amount)), summary.receitas],
      [
        summary.investCofrinhos + summary.investBolsa + summary.investMetas,
        summary.investimentos,
      ],
      [summary.liberdadeFinanceira + summary.metas, summary.investimentos],
    ]
  );

  const originTitle = 'Origem dos dados';
  const hasDemo =
    state.connections.some(isDemoConnection) || state.accounts.some(isDemoAccount);
  const hasPluggy =
    state.connections.some((c) => !c.id.startsWith('conn-')) ||
    state.accounts.some((a) => a.pluggyAccountId && !isDemoAccount(a));
  if (state.accounts.length === 0 && state.transactions.length === 0) {
    skip(11, originTitle, 'Ainda não há contas nem lançamentos.');
  } else if (hasDemo && !hasPluggy) {
    skip(11, originTitle, 'Os dados atuais são de demonstração.');
  } else {
    const orphans = pickWithoutAccount(state, state.accounts);
    // Only a note: a cofrinho that was emptied and closed is legitimately not registered.
    const resolveCofrinho = createCofrinhoResolver(cofrinhos);
    const unregistered = new Set(
      cofrinhos.length === 0
        ? []
        : getCofrinhoMoves(state)
            .filter(({ tx, movement }) => months.includes(tx.date.slice(0, 7)) && !resolveCofrinho(movement.rawName))
            .map(({ movement }) => movement.rawName || 'sem nome')
    );
    checkOnce(
      11,
      originTitle,
      unregistered.size > 0
        ? `Todo lançamento tem conta conhecida. Contam como investimento seu, sem cadastro: ${[
            ...unregistered,
          ].join(', ')}.`
        : 'Todo lançamento pertence a uma conta conhecida.',
      hasDemo
        ? 'Há contas de demonstração misturadas com as suas.'
        : orphans.length > 0
          ? `${orphans.length} ${
              orphans.length === 1 ? 'lançamento não tem' : 'lançamentos não têm'
            } conta conhecida.`
          : null,
      months.filter((month) => orphans.some((tx) => tx.date.startsWith(month)))
    );
  }

  const reservesTitle = 'Saldo dos cofrinhos';
  const reporting = bankAccounts.filter((a) => a.reserves !== undefined);
  if (reporting.length === 0) {
    skip(12, reservesTitle, 'O banco não informou o saldo de cada cofrinho.');
  } else {
    const reserves = reporting.flatMap((a) => a.reserves ?? []);
    const cofrinhoByReserve = new Map(
      cofrinhos.filter((c) => c.pluggyReserveId).map((c) => [c.pluggyReserveId, c])
    );
    const reserveIds = new Set(reserves.map((r) => r.id));
    // One by one, or two wrong balances could cancel out in the total.
    const mismatched = [
      ...reserves.flatMap((r) => {
        const cofrinho = cofrinhoByReserve.get(r.id);
        return cofrinho ? [{ name: cofrinho.name, bank: r.amount, app: cofrinho.currentBalance }] : [];
      }),
      ...cofrinhos
        .filter((c) => c.pluggyReserveId && !reserveIds.has(c.pluggyReserveId))
        .map((c) => ({ name: c.name, bank: 0, app: c.currentBalance })),
    ].filter(({ bank, app }) => differs(bank, app));
    const reported = sum(reserves.map((r) => r.amount));
    const registered = round2(ownReserves + thirdPartyReserves);
    checkOnce(
      12,
      reservesTitle,
      'Cada cofrinho confere com o saldo informado pelo banco.',
      mismatched.length > 0
        ? mismatched
            .map(({ name, bank, app }) => `${name}: ${formatBRL(bank)} no banco, ${formatBRL(app)} aqui.`)
            .join(' ')
        : differs(reported, registered)
          ? `O banco informa ${formatBRL(reported)} e os cofrinhos somam ${formatBRL(registered)}.`
          : null
    );
  }

  return { ok: checks.every((check) => check.status !== 'FAIL'), months, checks };
}
