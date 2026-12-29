import type { BenchmarkPoint, FinanceState } from '../src/domain/types.ts';
import { accumulateBenchmarks, getMonthShortLabel, round2, shiftMonth } from '../src/domain/calculations.ts';
import { getBusinessDays, todayIso } from '../src/domain/localDate.ts';
import { fetchPublicJson } from './publicFetch.ts';

interface BcbSgsRow {
  data: string; // DD/MM/YYYY
  valor: string; // e.g. "0.95"
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
}

export interface SyncBenchmarksResult {
  benchmarks: BenchmarkPoint[];
  source: 'BCB_SGS';
  /** What could not be updated, ready to show to the user. */
  warnings: string[];
}

/**
 * Fetches monthly close prices (YYYY-MM -> close) for a Yahoo Finance symbol
 * (e.g. `^BVSP`, `ITUB4.SA`). Returns an empty map gracefully when offline.
 */
async function fetchYahooMonthlyCloses(symbol: string): Promise<Map<string, number>> {
  const closesByMonth = new Map<string, number>();
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?range=2y&interval=1mo`;
    const data = (await fetchPublicJson('yahoo', url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      timeoutMs: 6000,
    })) as YahooChartResponse | null;
    if (!data) return closesByMonth;
    const result = data.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    const closes = result?.indicators?.quote?.[0]?.close ?? [];
    for (let i = 0; i < timestamps.length; i += 1) {
      const ts = timestamps[i];
      const close = closes[i];
      if (typeof ts !== 'number' || typeof close !== 'number' || !Number.isFinite(close) || close <= 0) {
        continue;
      }
      const d = new Date(ts * 1000);
      const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      // Keep the latest close for each month (e.g. current month live bar overrides 1st-of-month bar)
      closesByMonth.set(month, close);
    }
  } catch {
    // Graceful offline fallback
  }
  return closesByMonth;
}

function formatBcbDate(date: Date): string {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const y = date.getUTCFullYear();
  return `${d}/${m}/${y}`;
}

/** Official monthly CDI (SGS 4391), oldest first. Throws when the Central Bank does not answer. */
async function fetchCdiSeries(today: Date): Promise<Array<{ month: string; cdi: number }>> {
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 15, 1));
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.4391/dados?formato=json&dataInicial=${formatBcbDate(start)}&dataFinal=${formatBcbDate(today)}`;

  // No answer is the same as an empty one: reported below
  const rows = await fetchPublicJson('banco central', url, { headers: { Accept: 'application/json' }, timeoutMs: 8000 });

  const series = (Array.isArray(rows) ? (rows as BcbSgsRow[]) : [])
    .flatMap((row) => {
      const match = String(row.data ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const cdi = Number.parseFloat(String(row.valor ?? '').replace(',', '.'));
      return match && Number.isFinite(cdi) ? [{ month: `${match[3]}-${match[2]}`, cdi: round2(cdi) }] : [];
    })
    .slice(-12);
  if (series.length < 3) {
    throw Object.assign(
      new Error('O Banco Central não respondeu. As taxas que você já tinha foram mantidas.'),
      { statusCode: 502 }
    );
  }
  return series;
}

/** Returns saved before had zeros, or one repeated rate, where there were no quotes. */
function getKnownReturns(
  benchmarks: BenchmarkPoint[],
  key: 'portfolioMonthly' | 'ibovMonthly'
): Map<string, number> {
  const known = benchmarks.flatMap((b) => (b[key] === null ? [] : [[b.month, b[key]] as const]));
  return new Set(known.map(([, rate]) => rate)).size > 1 ? new Map(known) : new Map();
}

/**
 * Builds the last 12 months of official CDI beside the monthly returns of Ibovespa and of the
 * current portfolio. A month without quotes keeps the return already known, or stays null:
 * nothing is estimated.
 */
export async function syncOfficialBenchmarks(state: FinanceState): Promise<SyncBenchmarksResult> {
  const cdiSeries = await fetchCdiSeries(new Date());
  // The Central Bank publishes the last day of a month on the next business day
  const today = todayIso();
  const lastClosed = shiftMonth(today, getBusinessDays(today.slice(0, 7))[0] < today ? -1 : -2);

  // One line per share, even when it is held at two brokers
  const quantities = new Map<string, number>();
  for (const p of state.b3Positions) {
    const ticker = p.ticker.trim().toUpperCase();
    if (p.assetClass === 'RENDA_FIXA' || p.assetClass === 'CRIPTO' || p.foreign || p.quantity <= 0) continue;
    if (/^[A-Z0-9]{4,6}$/.test(ticker)) quantities.set(ticker, (quantities.get(ticker) ?? 0) + p.quantity);
  }
  const equityPositions = [...quantities].map(([ticker, quantity]) => ({ ticker, quantity }));
  const [ibovCloses, ...tickerCloseMaps] = await Promise.all([
    fetchYahooMonthlyCloses('^BVSP'),
    ...equityPositions.map((p) => fetchYahooMonthlyCloses(`${p.ticker}.SA`)),
  ]);

  const getIbovReturn = (month: string): number | null => {
    const current = ibovCloses.get(month);
    const previous = ibovCloses.get(shiftMonth(month, -1));
    return current && previous ? round2((current / previous - 1) * 100) : null;
  };

  /** Return of today's shares in that month, weighted by value. */
  const getPortfolioReturn = (month: string): number | null => {
    let previousTotal = 0;
    let currentTotal = 0;
    equityPositions.forEach((pos, i) => {
      const current = tickerCloseMaps[i].get(month);
      const previous = tickerCloseMaps[i].get(shiftMonth(month, -1));
      if (!current || !previous) return;
      previousTotal += pos.quantity * previous;
      currentTotal += pos.quantity * current;
    });
    return previousTotal > 0 ? round2((currentTotal / previousTotal - 1) * 100) : null;
  };

  const knownPortfolio = getKnownReturns(state.benchmarks, 'portfolioMonthly');
  const knownIbov = getKnownReturns(state.benchmarks, 'ibovMonthly');
  const benchmarks = accumulateBenchmarks(
    cdiSeries.map(({ month, cdi }) => ({
      month,
      label: getMonthShortLabel(month),
      cdiMonthly: cdi,
      isComplete: month <= lastClosed,
      portfolioMonthly: getPortfolioReturn(month) ?? knownPortfolio.get(month) ?? null,
      ibovMonthly: getIbovReturn(month) ?? knownIbov.get(month) ?? null,
    }))
  );

  const missing = [
    ...(ibovCloses.size === 0 ? ['Ibovespa'] : []),
    ...equityPositions.filter((_, i) => tickerCloseMaps[i].size === 0).map((p) => p.ticker),
  ];
  return {
    benchmarks,
    source: 'BCB_SGS',
    warnings: missing.length > 0 ? [`Sem cotações passadas de ${missing.join(', ')}.`] : [],
  };
}
