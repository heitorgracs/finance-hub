import type { B3Position, FinanceState } from '../src/domain/types.ts';
import { round2 } from '../src/domain/calculations.ts';
import { todayIso } from '../src/domain/localDate.ts';
import { fetchPublicJson } from './publicFetch.ts';

export interface Quote {
  price: number;
  /** Trading day of the price, YYYY-MM-DD. */
  date: string;
  /** Daily closes of the last weeks, oldest first. */
  closes?: { date: string; price: number }[];
  companyName?: string;
}

/** Enough to look 30 days back even after some weeks without a sync. */
const CLOSES_KEPT = 60;

/** Past this difference it is more likely a split or a wrong asset than a real move. */
const MAX_CHANGE = 0.4;

export function hasExchangeQuote(p: Pick<B3Position, 'ticker' | 'assetClass'>): boolean {
  return p.assetClass !== 'RENDA_FIXA' && p.assetClass !== 'CRIPTO' && /^[A-Z]{4}\d{1,2}$/i.test(p.ticker.trim());
}

async function fetchYahooQuote(ticker: string): Promise<Quote | null> {
  try {
    const answer = await fetchPublicJson(
      'yahoo',
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(`${ticker}.SA`)}?range=3mo&interval=1d`,
      { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, timeoutMs: 6000 }
    );
    if (!answer) return null;
    const result = (
      answer as {
        chart?: {
          result?: {
            meta?: { currency?: string; longName?: string; regularMarketPrice?: number; regularMarketTime?: number };
            timestamp?: number[];
            indicators?: { quote?: { close?: (number | null)[] }[] };
          }[];
        };
      }
    ).chart?.result?.[0];
    const { currency, longName, regularMarketPrice: price, regularMarketTime: time } = result?.meta ?? {};
    if (currency !== 'BRL' || !Number.isFinite(price) || !Number.isFinite(time) || price! <= 0) return null;
    const prices = result?.indicators?.quote?.[0]?.close ?? [];
    const closes = (result?.timestamp ?? []).flatMap((at, i) => {
      const close = prices[i];
      return typeof close === 'number' && close > 0
        ? [{ date: todayIso(new Date(at * 1000)), price: round2(close) }]
        : [];
    });
    return {
      price: round2(price!),
      date: todayIso(new Date(time! * 1000)),
      ...(typeof longName === 'string' && longName.trim() ? { companyName: longName.trim().slice(0, 120) } : {}),
      ...(closes.length > 0 ? { closes: closes.slice(-CLOSES_KEPT) } : {}),
    };
  } catch {
    return null;
  }
}

export interface OfficialRate {
  date: string;
  /** Reais for one unit. */
  rate: number;
}
/** Closing rates by currency, oldest first. */
export type OfficialRates = ReadonlyMap<string, OfficialRate[]>;

/** PTAX of the Central Bank (closing, sale). Currencies it does not quote, or without an answer, are left out. */
export async function fetchOfficialRates(currencies: Iterable<string>, since: string): Promise<OfficialRates> {
  const day = (iso: string) => `'${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}'`;
  const answers = await Promise.all(
    [...new Set(currencies)].filter((code) => /^[A-Z]{3}$/.test(code)).map(async (code): Promise<[string, OfficialRate[]]> => {
      try {
        const answer = await fetchPublicJson(
          'banco central',
          'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@m,dataInicial=@i,dataFinalCotacao=@f)' +
            `?@m='${code}'&@i=${day(since)}&@f=${day(todayIso())}&$format=json&$filter=${encodeURIComponent("tipoBoletim eq 'Fechamento'")}`,
          { headers: { Accept: 'application/json' }, timeoutMs: 8000 }
        );
        if (!answer) return [code, []];
        const { value } = answer as { value?: { cotacaoVenda?: number; dataHoraCotacao?: string }[] };
        const rates = (Array.isArray(value) ? value : []).flatMap(({ cotacaoVenda: rate, dataHoraCotacao: at }) =>
          typeof rate === 'number' && rate > 0 && at ? [{ date: at.slice(0, 10), rate }] : []
        );
        return [code, rates.sort((a, b) => a.date.localeCompare(b.date))];
      } catch {
        return [code, []];
      }
    })
  );
  return new Map(answers.filter(([, rates]) => rates.length > 0));
}

type QuoteSource = (ticker: string) => Promise<Quote | null>;
let source: QuoteSource = fetchYahooQuote;

/** Tests never reach Yahoo. */
export function setQuoteSourceForTests(fake: QuoteSource | null): void {
  source = fake ?? fetchYahooQuote;
}

/** Latest price of each ticker. The ones without an answer are left out. */
export async function fetchLatestQuotes(tickers: Iterable<string>): Promise<Map<string, Quote>> {
  const unique = [...new Set([...tickers].map((t) => t.trim().toUpperCase()))];
  const answers = await Promise.all(unique.map(async (t) => [t, await source(t)] as const));
  return new Map(answers.flatMap(([t, quote]) => (quote ? [[t, quote] as const] : [])));
}

/**
 * Values each share at the most recent price: the broker's, or Yahoo's when it is not older.
 * `previous` holds the positions before the sync, so that an old broker price does not replace
 * a newer Yahoo one while Yahoo is not answering.
 */
export function applyLatestQuotes(
  state: FinanceState,
  quotes: ReadonlyMap<string, Quote>,
  previous: readonly B3Position[]
): { state: FinanceState; warnings: string[] } {
  const saved = new Map(
    previous
      .filter((p) => p.quoteSource === 'YAHOO')
      .map((p) => [p.ticker.toUpperCase(), { price: p.currentPrice, date: p.valuationDate }])
  );
  const savedCloses = new Map(previous.map((p) => [p.ticker.toUpperCase(), p.closes]));
  const savedNames = new Map(previous.map((p) => [p.ticker.toUpperCase(), p.companyName]));
  const missing = new Set<string>();
  const odd = new Set<string>();

  const b3Positions = state.b3Positions.map((position) => {
    if (!hasExchangeQuote(position) || position.foreign || position.quantity === 0) return position;
    const ticker = position.ticker.trim().toUpperCase();
    const fresh = quotes.get(ticker);
    const closes = fresh?.closes ?? savedCloses.get(ticker) ?? position.closes;
    const companyName = fresh?.companyName ?? savedNames.get(ticker) ?? position.companyName;
    const p = { ...position, ...(closes ? { closes } : {}), ...(companyName ? { companyName } : {}) };
    if (!fresh) missing.add(p.ticker);
    const quote = fresh ?? saved.get(ticker);
    if (!quote || quote.date < p.valuationDate.slice(0, 10)) return p;
    if (p.currentPrice > 0 && Math.abs(quote.price / p.currentPrice - 1) > MAX_CHANGE) {
      odd.add(p.ticker);
      return p;
    }
    const value = round2(p.quantity * quote.price);
    return {
      ...p,
      currentPrice: quote.price,
      grossValue: value,
      netValue: value,
      valuationDate: quote.date,
      quoteSource: 'YAHOO' as const,
    };
  });

  return {
    state: { ...state, b3Positions },
    warnings: [
      ...(missing.size > 0 ? [`O Yahoo não respondeu por ${[...missing].join(', ')}. Ficou o preço mais recente que havia.`] : []),
      ...(odd.size > 0
        ? [`O preço de ${[...odd].join(', ')} no Yahoo está muito diferente do da corretora. Ficou o da corretora.`]
        : []),
    ],
  };
}
