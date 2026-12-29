import {
  accumulateBenchmarks,
  getCofrinhoIncomeYieldItems,
  getCofrinhoYieldForecast,
  getCofrinhoMovement,
  round2,
  type CashFlowB3Bridge,
  type EnrichedB3Position,
  type InvestmentsAnalytics,
} from '../calculations';
import type { CofrinhoIncomeYieldItem } from '../calculations';
import { getMonthTitle } from '../narrative';
import type { B3DividendEvent, BenchmarkPoint, FinanceState } from '../types';

/**
 * Sentences and series of Investimentos and Rendimentos, built from the totals in calculations.ts.
 * They state facts: no judgement of any asset, no advice. An estimate always says it is one.
 */
export type WealthFigure =
  | 'value'
  | 'difference'
  | 'stocks'
  | 'cofrinhos'
  | 'withdrawn'
  | 'yield'
  | 'dividends'
  | 'expected'
  | 'credits'
  | 'forecast';
export type WealthPart = string | { value: WealthFigure; amount: number };

const DAY = 86_400_000;
/** Quotes older than this say how old they are (a long weekend is normal). */
const FRESH_DAYS = 5;

const sum = (values: number[]) => round2(values.reduce((acc, value) => acc + value, 0));
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;

// ---------------------------------------------------------------------------
// Investimentos
// ---------------------------------------------------------------------------

export function getInvestmentsHeadline(
  a: Pick<InvestmentsAnalytics, 'positions' | 'totalPortfolioValue'> & Partial<Pick<InvestmentsAnalytics, 'totalInvestedCost' | 'totalProfitLoss'>>
): WealthPart[] {
  if (a.positions.length === 0) return ['Nenhum investimento cadastrado.'];
  const share = getOwnShare(a);
  if (share !== null) return [`De cada R$ 100 investidos,\nR$ ${share} vieram de você.`];
  const only = (assetClass: string) => a.positions.every((p) => p.assetClass === assetClass);
  const subject =
    a.positions.length === 1
      ? 'Seu investimento vale\n'
      : only('ACAO')
        ? 'Suas ações valem\n'
        : only('FII')
          ? 'Seus fundos imobiliários valem\n'
          : 'Seus investimentos valem\n';
  return [subject, { value: 'value', amount: a.totalPortfolioValue }, '.'];
}

/** Of each R$ 100, how many were put in by the user. Null unless it grew and every price paid is known. */
export function getOwnShare(
  a: Pick<InvestmentsAnalytics, 'positions'> & Partial<Pick<InvestmentsAnalytics, 'totalInvestedCost' | 'totalProfitLoss'>>
): number | null {
  const { totalInvestedCost: cost = 0, totalProfitLoss: grown = 0 } = a;
  if (cost <= 0 || grown <= 0 || a.positions.some((p) => !p.hasCostBasis)) return null;
  const share = Math.round((cost / (cost + grown)) * 100);
  return share < 100 ? share : null;
}

/** How far the value is from what was paid. */
export function getInvestmentsDifference(
  a: Pick<InvestmentsAnalytics, 'positions' | 'totalProfitLoss'> & Partial<Pick<InvestmentsAnalytics, 'totalInvestedCost' | 'totalPortfolioValue'>>
): WealthPart[] {
  if (a.positions.length === 0) return [];
  const withCost = a.positions.filter((p) => p.hasCostBasis).length;
  if (withCost === 0) return ['Falta o preço de compra.'];
  const start = (text: string) =>
    withCost < a.positions.length ? `Onde há preço de compra, ${text}` : text[0].toUpperCase() + text.slice(1);
  if (a.totalPortfolioValue !== undefined && getOwnShare(a) !== null) {
    return ['Valem ', { value: 'value', amount: a.totalPortfolioValue }, ' hoje, ', { value: 'difference', amount: a.totalProfitLoss }, ' acima do que você pagou.'];
  }
  if (Math.abs(a.totalProfitLoss) < 0.01) return [start('é o mesmo que você pagou.')];
  return [
    start('são '),
    { value: 'difference', amount: Math.abs(a.totalProfitLoss) },
    ` ${a.totalProfitLoss > 0 ? 'acima' : 'abaixo'} do que você pagou.`,
  ];
}

/** What was put in and taken out in the month. */
export function getMovementSentence(
  bridge: Pick<CashFlowB3Bridge, 'month' | 'aportesBolsa' | 'aportesCofrinhos' | 'resgates'>,
  currentYear: string
): WealthPart[] {
  const start = `Em ${getMonthTitle(bridge.month, currentYear)} você `;
  const put: WealthPart[] = [];
  if (bridge.aportesBolsa > 0) put.push({ value: 'stocks', amount: bridge.aportesBolsa }, ' na bolsa');
  if (bridge.aportesCofrinhos > 0) {
    if (put.length > 0) put.push(' e ');
    put.push({ value: 'cofrinhos', amount: bridge.aportesCofrinhos }, ' nos cofrinhos da meta de investimento');
  }
  const taken: WealthPart[] = bridge.resgates > 0 ? [{ value: 'withdrawn', amount: bridge.resgates }] : [];
  if (put.length === 0 && taken.length === 0) return [`${start}não colocou nem retirou dinheiro.`];
  if (put.length === 0) return [`${start}retirou `, ...taken, '.'];
  if (taken.length === 0) return [`${start}colocou `, ...put, ' e não retirou nada.'];
  return [`${start}colocou `, ...put, ', e retirou ', ...taken, '.'];
}

/** The importers repeat one price when the other is unknown, so equal prices may mean a missing one. */
function mayLackPrice(p: EnrichedB3Position): boolean {
  return p.assetClass !== 'RENDA_FIXA' && p.assetClass !== 'CRIPTO' && p.hasCostBasis && p.averagePrice === p.currentPrice;
}

/** How old the quotes are and which prices are missing, as short sentences. */
export function getQuoteNotes(
  positions: EnrichedB3Position[],
  today: string,
  formatDate: (iso: string) => string
): string[] {
  if (positions.length === 0) return [];
  const notes: string[] = [];
  const quoted = positions.filter((p) => p.currentPrice > 0 && p.valuationDate);
  const dates = quoted.map((p) => p.valuationDate.slice(0, 10)).sort();
  if (dates.length > 0) {
    const oldest = dates[0];
    const newest = dates[dates.length - 1];
    const age = Math.round((Date.parse(today) - Date.parse(oldest)) / DAY);
    const old = age > FRESH_DAYS;
    notes.push(
      oldest === newest
        ? `Cotações de ${formatDate(oldest)}${old ? `, há ${age} dias` : ''}.`
        : `Cotações entre ${formatDate(oldest)} e ${formatDate(newest)}${old ? `, a mais antiga há ${age} dias` : ''}.`
    );
  }
  const tickers = (match: (p: EnrichedB3Position) => boolean) => positions.filter(match).map((p) => p.ticker);
  const noQuote = tickers((p) => !(p.currentPrice > 0 && p.valuationDate));
  const noCost = tickers((p) => !p.hasCostBasis);
  const equal = tickers(mayLackPrice);
  if (noQuote.length > 0) notes.push(`Sem cotação: ${list(noQuote)}.`);
  if (noCost.length > 0) notes.push(`Sem preço de compra: ${list(noCost)}.`);
  if (equal.length > 0) {
    notes.push(`Em ${list(equal)}, o preço pago e a cotação são iguais: um dos dois pode estar faltando.`);
  }
  return notes;
}

export interface DividendMonth {
  month: string;
  dividendo: number;
  jcp: number;
  rendimentoFii: number;
  /** Already paid. */
  received: number;
  /** Announced for the month and not paid yet. */
  expected: number;
}

/** The 12 months of dividends, with what is only announced set apart from what arrived. */
export function getDividendMonths(
  a: Pick<InvestmentsAnalytics, 'dividendsMonthlySeries' | 'dividendsReceived'>
): DividendMonth[] {
  return a.dividendsMonthlySeries.map(({ month, dividendo, jcp, rendimentoFii, total }) => {
    const received = sum(
      a.dividendsReceived.filter((ev) => ev.paymentDate.startsWith(month)).map((ev) => ev.netAmount)
    );
    return { month, dividendo, jcp, rendimentoFii, received, expected: round2(total - received) };
  });
}

/** Dividends received from each asset in the given months. */
export function getDividendsByTicker(events: B3DividendEvent[], months: string[]): Map<string, number> {
  const known = new Set(months);
  const totals = new Map<string, number>();
  for (const ev of events) {
    if (!known.has(ev.paymentDate.slice(0, 7))) continue;
    totals.set(ev.ticker, round2((totals.get(ev.ticker) ?? 0) + ev.netAmount));
  }
  return totals;
}

/** The user's own reference line (Décio Bazin): 6% of the cost per year, in dividends. */
export const REFERENCE_YEARLY_RATE = 0.06;

export interface YieldOnCostPoint {
  month: string;
  received: number;
  receivedSoFar: number;
  /** All in % of what was paid. */
  dividends: number;
  reference: number;
  cdi: number;
}

/** Dividends accumulated over the cost, beside the reference line and the CDI of the same months. */
export function getYieldOnCostSeries(
  benchmarks: BenchmarkPoint[],
  dividends: DividendMonth[],
  cost: number,
  cdiTaxRate: number
): YieldOnCostPoint[] {
  const byMonth = new Map(dividends.map((d) => [d.month, d.received]));
  let receivedSoFar = 0;
  return benchmarks.map((point, i) => {
    const received = byMonth.get(point.month) ?? 0;
    receivedSoFar += received;
    return {
      month: point.month,
      received,
      receivedSoFar: round2(receivedSoFar),
      dividends: cost > 0 ? (receivedSoFar / cost) * 100 : 0,
      reference: ((1 + REFERENCE_YEARLY_RATE) ** ((i + 1) / 12) - 1) * 100,
      cdi: point.cdiAccumulated * (1 - cdiTaxRate),
    };
  });
}

/**
 * First month with a sign of the current portfolio: a dividend of something still held, or money
 * going to the market. Older purchases may exist, so the screen says "first record".
 */
export function getFirstRecordMonth(
  state: Pick<FinanceState, 'b3Positions' | 'b3Dividends' | 'transactions'>
): string | null {
  const held = new Set(state.b3Positions.map((p) => p.ticker));
  if (held.size === 0) return null;
  const hasTreasury = state.b3Positions.some((p) => p.assetClass === 'RENDA_FIXA');
  const dates = [
    ...state.b3Dividends.filter((d) => held.has(d.ticker)).map((d) => d.paymentDate),
    ...state.transactions
      .filter(
        (tx) =>
          tx.cashFlowCategory === 'APORTE' &&
          !tx.isInternalTransfer &&
          !getCofrinhoMovement(tx) &&
          (hasTreasury || !/tesouro/i.test(tx.description))
      )
      .map((tx) => tx.date),
  ].sort();
  return dates[0]?.slice(0, 7) ?? null;
}

/** The part of the history since that month, or null when it is the whole of it or none. */
export function getHistorySince(benchmarks: BenchmarkPoint[], first: string | null): BenchmarkPoint[] | null {
  const kept = first === null ? [] : benchmarks.filter((b) => b.month >= first);
  return kept.length > 0 && kept.length < benchmarks.length ? accumulateBenchmarks(kept) : null;
}

/** Income tax on fixed income (Lei 11.033/2004), by how many months the money stayed. */
export function getFixedIncomeTaxRate(months: number): number {
  if (months < 6) return 0.225;
  if (months < 12) return 0.2;
  // 24 months are more than 720 days
  return months < 24 ? 0.175 : 0.15;
}

/** Which lines can be drawn. Older versions saved zeros, or one repeated rate, where there were no quotes. */
export function getHistoryQuality(benchmarks: BenchmarkPoint[]) {
  const isReal = (rates: Array<number | null>) =>
    !rates.includes(null) && rates.some((r) => r !== 0) && (rates.length < 3 || new Set(rates).size > 1);
  return {
    portfolio: isReal(benchmarks.map((b) => b.portfolioMonthly)),
    ibov: isReal(benchmarks.map((b) => b.ibovMonthly)),
  };
}

// ---------------------------------------------------------------------------
// Rendimentos
// ---------------------------------------------------------------------------

export interface CofrinhoMonthYield {
  byId: ReadonlyMap<string, number>;
  total: number;
  /** What is still to come in the month: the rest of the current one, or all of a future one. */
  forecast: { byId: ReadonlyMap<string, number>; total: number };
}

/**
 * Estimated net yield of the month for every cofrinho of the user, day by day up to today.
 * Same estimate Home uses for those that count as income.
 */
export function getCofrinhoMonthYield(state: FinanceState, month: string, today: string): CofrinhoMonthYield {
  const cofrinhos = (state.cofrinhos ?? []).map((c) => ({ ...c, countYieldAsIncome: !c.excludeFromTotals }));
  const all = { ...state, cofrinhos };
  const gather = (items: CofrinhoIncomeYieldItem[]) => ({
    byId: new Map(items.map((item) => [item.cofrinhoId, item.amount])),
    total: sum(items.map((item) => item.amount)),
  });
  return {
    ...gather(getCofrinhoIncomeYieldItems(all, month, today)),
    forecast: gather(getCofrinhoYieldForecast(all, month, today)),
  };
}

export interface YieldsStory {
  month: string;
  today: string;
  /** Cofrinhos of the user, not of other people. */
  ownCofrinhos: number;
  hasCdi?: boolean;
  yield: number;
  /** Not happened yet: never added to `yield`. */
  forecast: number;
  dividends: number;
  expected: number;
  /** Yield the bank credited directly in an account. */
  credits: number;
  /** Fixed bills that all of this pays, the smallest first. */
  billsPaid?: number;
}

export function getYieldsHeadline(s: YieldsStory): WealthPart[] {
  const title = getMonthTitle(s.month, s.today.slice(0, 4));
  if (s.month > s.today.slice(0, 7)) {
    if (s.forecast < 0.01) return [`${title[0].toUpperCase()}${title.slice(1)} ainda não chegou.`];
    return [
      s.ownCofrinhos === 1 ? 'Seu cofrinho deve render\n' : 'Seus cofrinhos devem render\n',
      { value: 'forecast', amount: s.forecast },
      '.',
    ];
  }
  const when = `em ${title}.`;
  if (s.billsPaid) return [`O que rende já paga\n${s.billsPaid === 1 ? '1 conta fixa' : `${s.billsPaid} contas fixas`}.`];
  if (s.yield >= 0.01) {
    return [
      s.ownCofrinhos === 1 ? 'Seu cofrinho rendeu\ncerca de ' : 'Seus cofrinhos renderam\ncerca de ',
      { value: 'yield', amount: s.yield },
      '.',
    ];
  }
  if (s.dividends >= 0.01) return ['Chegaram ', { value: 'dividends', amount: s.dividends }, `\nem dividendos ${when}`];
  if (s.credits >= 0.01) return ['Sua conta rendeu ', { value: 'credits', amount: s.credits }, `\n${when}`];
  return [`Nenhum rendimento registrado\n${when}`];
}

export function getYieldsDetail(s: YieldsStory): WealthPart[] {
  const title = getMonthTitle(s.month, s.today.slice(0, 4));
  const parts: WealthPart[] = [];
  const add = (...more: WealthPart[]) => {
    if (parts.length > 0) more[0] = ` ${more[0] as string}`;
    parts.push(...more);
  };
  const future = s.month > s.today.slice(0, 7);
  const hasYield = s.yield >= 0.01;
  if (!future && s.billsPaid) {
    if (hasYield) add('Os cofrinhos renderam cerca de ', { value: 'yield', amount: s.yield }, '.');
    else if (s.dividends >= 0.01) add('Em dividendos, chegaram ', { value: 'dividends', amount: s.dividends }, '.');
    else add('Na conta, caíram ', { value: 'credits', amount: s.credits }, ' de rendimento.');
  }
  if (!future && hasYield) add(`Estimado pelo CDI de ${title}${s.month === s.today.slice(0, 7) ? ' até hoje' : ''}, já sem o imposto.`);
  if (future && s.forecast >= 0.01) add(`Previsto para ${title} com o saldo de hoje e o último CDI, já sem o imposto.`);
  if (!future && s.forecast >= 0.01) {
    add('Até o fim do mês, devem render mais ', { value: 'forecast', amount: s.forecast }, '.');
  }
  if (!future && !hasYield && s.ownCofrinhos > 0) {
    add(`O rendimento dos cofrinhos não foi estimado: falta ${s.hasCdi ? 'informar a taxa' : 'a taxa ou o CDI'}.`);
  }
  if (hasYield) {
    if (s.dividends >= 0.01) add('Em dividendos, chegaram ', { value: 'dividends', amount: s.dividends }, '.');
    else add('Nenhum dividendo chegou.');
  }
  if (s.expected >= 0.01) {
    add(!future && (hasYield || s.dividends >= 0.01) ? 'Mais ' : 'Em dividendos, ', { value: 'expected', amount: s.expected }, ' estão previstos para o mês.');
  }
  if (s.credits >= 0.01 && (hasYield || s.dividends >= 0.01)) {
    add('Na conta, caíram ', { value: 'credits', amount: s.credits }, ' de rendimento.');
  }
  return parts;
}
