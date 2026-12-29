import { createHmac } from 'node:crypto';
import type { B3Position, FinanceState, Transaction } from '../src/domain/types.ts';
import { round2 } from '../src/domain/calculations.ts';
import { todayIso } from '../src/domain/localDate.ts';
import { getSecret } from './db.ts';
import { daysBetween } from '../src/domain/reconciliation.ts';

/**
 * Read-only link with Binance: what is held there, what it is worth in reais, what was paid and
 * which Pix went there. A key that can trade or withdraw is refused.
 */

const API = 'https://api.binance.com';
const DAY = 86_400_000;
/** How far back purchases and Pix are looked for. */
const HISTORY_DAYS = 360;
const CLOSES_KEPT = 60;
/** Leftover cents of a coin are not worth a line in the portfolio. */
const MIN_VALUE = 5;
/** Both halves of "sync all" use one reading, which also respects Binance's limits. */
const REUSE_MS = 60_000;

const ID_PREFIX = 'pos-binance-';
const NAMES: Record<string, string> = {
  USDC: 'Dólar digital',
  USDT: 'Dólar digital',
  BRL: 'Reais na Binance',
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
};

export interface BinanceTransfer {
  kind: 'DEPOSIT' | 'WITHDRAWAL';
  /** The bank may show the amount with or without the fee. */
  amounts: number[];
  date: string;
}

export interface BinanceSnapshot {
  positions: B3Position[];
  transfers: BinanceTransfer[];
  warnings: string[];
}

interface Close {
  date: string;
  price: number;
}

class BinanceError extends Error {
  code: number | undefined;
  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

function getCredentials(): { key: string; secret: string } | null {
  if (process.env.FINANCE_HUB_DEMO === '1') return null;
  const key = getSecret('BINANCE_API_KEY');
  const secret = getSecret('BINANCE_API_SECRET');
  return key && secret ? { key, secret } : null;
}

export function isBinanceConfigured(): boolean {
  return getCredentials() !== null;
}

/** Binance refuses a request whose time is off, so its own clock is used, not this computer's. */
let clockOffset = 0;

async function readClock(): Promise<void> {
  const start = Date.now();
  const { serverTime } = await request<{ serverTime: number }>('/api/v3/time');
  if (Number.isFinite(serverTime)) clockOffset = Math.round(serverTime - (start + Date.now()) / 2);
}

type Params = Record<string, string | number>;

async function request<T>(path: string, params: Params = {}, options: { signed?: boolean; method?: string } = {}) {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.signed) {
    const credentials = getCredentials();
    if (!credentials) throw new BinanceError('Binance não configurada.');
    query.set('recvWindow', '10000');
    query.set('timestamp', String(Date.now() + clockOffset));
    query.set('signature', createHmac('sha256', credentials.secret).update(query.toString()).digest('hex'));
    headers['X-MBX-APIKEY'] = credentials.key;
  }
  // The address carries the signature, so it never goes into an error or a log
  const res = await fetch(`${API}${path}?${query}`, {
    method: options.method ?? 'GET',
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as (T & { code?: unknown }) | null;
  if (!res.ok || body === null) {
    const code = typeof body?.code === 'number' ? body.code : undefined;
    throw new BinanceError(`Binance ${path}: HTTP ${res.status}${code === undefined ? '' : `, código ${code}`}`, code);
  }
  return body as T;
}

const signed = <T>(path: string, params?: Params, method?: string) => request<T>(path, params, { signed: true, method });

/** What to tell the user, in words that say what to do. */
function describeFailure(err: unknown): string {
  const code = err instanceof BinanceError ? err.code : undefined;
  if (code === -2014 || code === -2015 || code === -1022) {
    return 'Binance: a chave não foi aceita. Confira a chave no arquivo .env. Os dados anteriores foram mantidos.';
  }
  if (code === -1021) {
    return 'Binance: o pedido chegou fora do prazo. Sincronize de novo. Os dados anteriores foram mantidos.';
  }
  return 'Binance: sem resposta. Os dados anteriores foram mantidos.';
}

async function assertReadOnly(): Promise<void> {
  const can = await signed<Record<string, unknown>>('/sapi/v1/account/apiRestrictions');
  const allowed = Object.entries(can).some(
    ([name, on]) => on === true && /withdraw|transfer|trad|margin|futures|options/i.test(name) && name !== 'enableFixReadOnly'
  );
  if (allowed) throw new KeyTooPowerful();
}

class KeyTooPowerful extends Error {}

type EarnRow = { asset: string; totalAmount?: string; amount?: string; cumulativeTotalRewards?: string };
const EARN_PAGE = 100;

/** Every page of a Simple Earn list. */
async function readEarn(kind: 'flexible' | 'locked'): Promise<EarnRow[]> {
  const all: EarnRow[] = [];
  for (let current = 1; ; current += 1) {
    const { rows = [], total } = await signed<{ rows?: EarnRow[]; total?: number | string }>(
      `/sapi/v1/simple-earn/${kind}/position`,
      { size: EARN_PAGE, current }
    );
    all.push(...rows);
    if (rows.length < EARN_PAGE || all.length >= Number(total ?? Infinity)) return all;
  }
}

/** Everything held: spot, funding wallet and Simple Earn. One failure stops it, since a partial sum would be wrong. */
async function readHoldings(): Promise<{ held: Map<string, number>; earned: Map<string, number> }> {
  type Balance = { asset: string; free?: string; locked?: string; freeze?: string; withdrawing?: string };
  const [account, funding, flexible, locked] = await Promise.all([
    signed<{ balances?: Balance[] }>('/api/v3/account', { omitZeroBalances: 'true' }),
    signed<Balance[]>('/sapi/v1/asset/get-funding-asset', {}, 'POST'),
    readEarn('flexible'),
    readEarn('locked'),
  ]);
  const earn = [...flexible, ...locked];
  const inEarn = new Set(earn.map((row) => row.asset));

  const held = new Map<string, number>();
  const add = (asset: string, ...parts: (string | undefined)[]) => {
    const amount = parts.reduce((sum, part) => sum + (Number(part) || 0), 0);
    // 15 digits keep any quantity whole and drop what adding decimals leaves behind
    if (amount > 0) held.set(asset, Number(((held.get(asset) ?? 0) + amount).toPrecision(15)));
  };
  for (const b of account.balances ?? []) {
    // "LDUSDC" is the receipt of the USDC already counted in Simple Earn
    if (b.asset.startsWith('LD') && inEarn.has(b.asset.slice(2))) continue;
    add(b.asset, b.free, b.locked);
  }
  for (const b of funding) add(b.asset, b.free, b.locked, b.freeze, b.withdrawing);
  const earned = new Map<string, number>();
  for (const row of earn) {
    add(row.asset, row.totalAmount ?? row.amount);
    earned.set(row.asset, (earned.get(row.asset) ?? 0) + (Number(row.cumulativeTotalRewards) || 0));
  }
  return { held, earned };
}

/** Enough digits for any coin, without the noise of a multiplication. */
const tidy = (price: number) => Number(price.toPrecision(8));

/** Daily closes; the last one is the price now. Null when the pair does not exist. */
async function fetchCloses(symbol: string): Promise<Close[] | null> {
  try {
    const rows = await request<unknown[][]>('/api/v3/klines', { symbol, interval: '1d', limit: CLOSES_KEPT });
    const closes = rows.flatMap((row) => {
      const price = Number(row[4]);
      return price > 0 ? [{ date: new Date(Number(row[0])).toISOString().slice(0, 10), price: tidy(price) }] : [];
    });
    return closes.length > 0 ? closes : null;
  } catch (err) {
    if (err instanceof BinanceError && err.code === -1121) return null;
    throw err;
  }
}

/** Price in reais, straight or through the digital dollar. */
async function fetchClosesInReais(asset: string): Promise<Close[] | null> {
  if (asset === 'BRL') {
    return Array.from({ length: CLOSES_KEPT }, (_, i) => ({
      date: new Date(Date.now() - (CLOSES_KEPT - 1 - i) * DAY).toISOString().slice(0, 10),
      price: 1,
    }));
  }
  const direct = await fetchCloses(`${asset}BRL`);
  if (direct) return direct;
  const [inDollars, dollar] = await Promise.all([fetchCloses(`${asset}USDT`), fetchCloses('USDTBRL')]);
  if (!inDollars || !dollar) return null;
  const rate = new Map(dollar.map((c) => [c.date, c.price]));
  const closes = inDollars.flatMap((c) =>
    rate.has(c.date) ? [{ date: c.date, price: tidy(c.price * rate.get(c.date)!) }] : []
  );
  return closes.length > 0 ? closes : null;
}

export interface Exchange {
  at: number;
  /** Positive when the coin came in. */
  quantity: number;
  /** Reais paid. Null when it was not paid in reais. */
  reais: number | null;
}

/**
 * Average paid for what is held. Null unless the known purchases, with what they earned in
 * Simple Earn, add up to it: a price made from part of the history would be a guess.
 */
export function getAverageCost(exchanges: Exchange[], held: number, earned = 0): number | null {
  let quantity = 0;
  let cost = 0;
  for (const e of [...exchanges].sort((a, b) => a.at - b.at)) {
    if (e.quantity > 0) {
      if (e.reais === null) return null;
      quantity += e.quantity;
      cost += e.reais;
    } else if (quantity > 0) {
      const kept = Math.max(0, quantity + e.quantity) / quantity;
      quantity *= kept;
      cost *= kept;
    }
  }
  const explains = (total: number) => Math.abs(total / held - 1) <= 0.005;
  return quantity > 0 && held > 0 && (explains(quantity) || explains(quantity + earned)) ? cost / held : null;
}

/** Purchases and sales of one asset: on the market, by Convert and paid directly in reais. */
async function readExchanges(assets: string[]): Promise<Map<string, Exchange[]>> {
  const now = Date.now();
  const out = new Map<string, Exchange[]>(assets.map((a) => [a, []]));

  type Trade = { price: string; qty: string; quoteQty: string; commission: string; commissionAsset: string; time: number; isBuyer: boolean };
  const markets = assets.map(async (asset) => {
    try {
      const trades = await signed<Trade[]>('/api/v3/myTrades', { symbol: `${asset}BRL`, limit: 1000 });
      for (const t of trades) {
        const fee = (name: string) => (t.commissionAsset === name ? Number(t.commission) || 0 : 0);
        out.get(asset)!.push({
          at: t.time,
          quantity: (t.isBuyer ? 1 : -1) * Number(t.qty) - fee(asset),
          reais: Number(t.quoteQty) + fee('BRL'),
        });
      }
    } catch (err) {
      if (!(err instanceof BinanceError && err.code === -1121)) throw err;
    }
  });

  type Conversion = { orderStatus: string; fromAsset: string; fromAmount: string; toAsset: string; toAmount: string; createTime: number };
  const conversions = Array.from({ length: HISTORY_DAYS / 30 }, async (_, i) => {
    const endTime = now - i * 30 * DAY;
    const { list = [] } = await signed<{ list?: Conversion[] }>('/sapi/v1/convert/tradeFlow', {
      startTime: endTime - 30 * DAY + 1,
      endTime,
      limit: 1000,
    });
    for (const c of list) {
      if (c.orderStatus !== 'SUCCESS') continue;
      const reais = c.fromAsset === 'BRL' ? Number(c.fromAmount) : null;
      out.get(c.toAsset)?.push({ at: c.createTime, quantity: Number(c.toAmount), reais });
      out.get(c.fromAsset)?.push({ at: c.createTime, quantity: -Number(c.fromAmount), reais: null });
    }
  });

  type Payment = { status: string; fiatCurrency: string; sourceAmount: string; cryptoCurrency: string; obtainAmount: string; createTime: number };
  const purchases = signed<{ data?: Payment[] }>('/sapi/v1/fiat/payments', {
    transactionType: 0,
    beginTime: now - HISTORY_DAYS * DAY,
    endTime: now,
    rows: 500,
  }).then(({ data = [] }) => {
    for (const p of data) {
      if (p.status !== 'Completed') continue;
      const reais = p.fiatCurrency === 'BRL' ? Number(p.sourceAmount) : null;
      out.get(p.cryptoCurrency)?.push({ at: p.createTime, quantity: Number(p.obtainAmount), reais });
    }
  });

  await Promise.all([...markets, ...conversions, purchases]);
  return out;
}

/** Deposits and withdrawals in reais, in the days of the transfers that wait for an explanation. */
async function readTransfers(waiting: Transaction[]): Promise<BinanceTransfer[]> {
  if (waiting.length === 0) return [];
  const days = waiting.map((tx) => Date.parse(tx.date.slice(0, 10))).sort((a, b) => a - b);
  const range = { beginTime: days[0] - 2 * DAY, endTime: Math.min(Date.now(), days[days.length - 1] + 3 * DAY), rows: 500 };
  type Order = { status: string; fiatCurrency: string; indicatedAmount?: string; amount?: string; totalFee?: string; createTime: number };
  const read = async (transactionType: 0 | 1): Promise<BinanceTransfer[]> => {
    const { data = [] } = await signed<{ data?: Order[] }>('/sapi/v1/fiat/orders', { transactionType, ...range });
    return data
      .filter((o) => o.fiatCurrency === 'BRL' && /^(successful|finished)$/i.test(o.status))
      .map((o) => {
        const fee = Number(o.totalFee) || 0;
        const amounts = [Number(o.indicatedAmount), Number(o.amount), Number(o.amount) - fee, Number(o.amount) + fee];
        return {
          kind: transactionType === 0 ? 'DEPOSIT' : 'WITHDRAWAL',
          amounts: [...new Set(amounts.filter((n) => n > 0).map(round2))],
          date: todayIso(new Date(o.createTime)),
        };
      });
  };
  return [...(await read(0)), ...(await read(1))];
}

/** Transfers with the user's own name whose other side is in no connected account. */
function getWaiting(state: FinanceState, today: string): Transaction[] {
  const banks = new Set(state.accounts.filter((a) => a.type !== 'CREDIT_CARD').map((a) => a.id));
  return state.transactions.filter(
    (tx) =>
      !tx.exchange &&
      !tx.transferPairId &&
      !tx.isHiddenFromReports &&
      tx.type !== 'TRANSFER' &&
      banks.has(tx.accountId) &&
      (tx.isInternalTransfer || tx.review === 'OWNER_TRANSFER_UNPAIRED') &&
      /\bpix\b|\bted\b|transfer[eê]ncia/i.test(tx.pluggyOriginal?.description ?? tx.description) &&
      daysBetween(tx.date, today) <= HISTORY_DAYS
  );
}

async function read(state: FinanceState): Promise<BinanceSnapshot> {
  await readClock();
  await assertReadOnly();
  const warnings: string[] = [];
  const { held, earned } = await readHoldings();
  const previous = new Map(state.b3Positions.filter((p) => p.id.startsWith(ID_PREFIX)).map((p) => [p.ticker, p]));

  const priced = await Promise.all(
    [...held].map(async ([asset, quantity]) => ({ asset, quantity, closes: await fetchClosesInReais(asset) }))
  );
  const unpriced = priced.filter((p) => !p.closes).map((p) => p.asset);
  if (unpriced.length > 0) warnings.push(`Binance: sem cotação em reais de ${unpriced.join(', ')}, que ficou fora do patrimônio.`);
  const kept = priced.flatMap((p) => {
    const price = p.closes?.at(-1)?.price ?? 0;
    return p.closes && p.quantity * price >= MIN_VALUE ? [{ ...p, closes: p.closes, price }] : [];
  });

  /** What was paid only changes with the quantity. */
  const knownCost = (asset: string, quantity: number) => {
    if (asset === 'BRL') return 1;
    const before = previous.get(asset);
    return before && before.averagePrice > 0 && Math.abs(before.quantity / quantity - 1) < 1e-9 ? before.averagePrice : 0;
  };
  const unknown = kept.filter((p) => !knownCost(p.asset, p.quantity)).map((p) => p.asset);
  let exchanges: Map<string, Exchange[]> | null = new Map();
  if (unknown.length > 0) {
    try {
      exchanges = await readExchanges(unknown);
    } catch (err) {
      exchanges = null;
      console.error('[binance] compras:', err instanceof Error ? err.message : err);
      if (unknown.some((asset) => !previous.get(asset)?.averagePrice)) {
        warnings.push('Binance: o histórico de compras não respondeu, então falta o preço pago.');
      }
    }
  }

  let transfers: BinanceTransfer[] = [];
  try {
    transfers = await readTransfers(getWaiting(state, todayIso()));
  } catch (err) {
    console.error('[binance] depósitos:', err instanceof Error ? err.message : err);
    warnings.push('Binance: o histórico de Pix não respondeu.');
  }

  return {
    warnings,
    transfers,
    positions: kept.map(({ asset, quantity, closes, price }) => {
      const value = round2(quantity * price);
      return {
        id: `${ID_PREFIX}${asset.toLowerCase()}`,
        ticker: asset,
        name: NAMES[asset] ?? asset,
        assetClass: 'CRIPTO',
        brokerName: 'Binance',
        quantity,
        averagePrice:
          knownCost(asset, quantity) ||
          (exchanges
            ? getAverageCost(exchanges.get(asset) ?? [], quantity, earned.get(asset))
            : previous.get(asset)?.averagePrice) ||
          0,
        currentPrice: price,
        grossValue: value,
        netValue: value,
        valuationDate: todayIso(),
        quoteSource: 'BINANCE',
        closes,
      };
    }),
  };
}

let last: { at: number; answer: Promise<BinanceSnapshot> } | null = null;

export function forgetBinanceReading(): void {
  last = null;
}

/** Null when there is no key. A failure comes as a warning and changes nothing. */
export async function readBinance(state: FinanceState): Promise<BinanceSnapshot | { warnings: string[] } | null> {
  if (!isBinanceConfigured()) return null;
  if (!last || Date.now() - last.at > REUSE_MS) last = { at: Date.now(), answer: read(state) };
  try {
    return await last.answer;
  } catch (err) {
    // Fixing the key and trying again must not meet the old answer
    last = null;
    if (err instanceof KeyTooPowerful) {
      return { warnings: ['Binance: esta chave permite mais do que ler. Crie outra só com leitura e troque no arquivo .env.'] };
    }
    console.error('[binance]', err instanceof Error ? err.message : err);
    return { warnings: [describeFailure(err)] };
  }
}

/** Pure half: puts what was read into the state as it is right now. */
export function applyBinance(state: FinanceState, snapshot: BinanceSnapshot): FinanceState {
  const waiting = getWaiting(state, todayIso());
  const found = new Map<string, BinanceTransfer['kind']>();
  for (const transfer of snapshot.transfers) {
    const [match] = waiting
      .filter(
        (tx) =>
          !found.has(tx.id) &&
          tx.type === (transfer.kind === 'DEPOSIT' ? 'EXPENSE' : 'INCOME') &&
          transfer.amounts.some((amount) => Math.abs(amount - tx.amount) < 0.01) &&
          daysBetween(tx.date, transfer.date) <= 1
      )
      .sort((a, b) => daysBetween(a.date, transfer.date) - daysBetween(b.date, transfer.date));
    if (match) found.set(match.id, transfer.kind);
  }
  return {
    ...state,
    b3Positions: [...state.b3Positions.filter((p) => !p.id.startsWith(ID_PREFIX)), ...snapshot.positions],
    transactions: state.transactions.map((tx) => {
      const kind = found.get(tx.id);
      if (!kind) return tx;
      const { review: _answered, ...rest } = tx;
      return {
        ...rest,
        exchange: 'BINANCE' as const,
        isInternalTransfer: false,
        cashFlowCategory: kind === 'DEPOSIT' ? ('APORTE' as const) : ('RESGATE' as const),
        notes: kind === 'DEPOSIT' ? 'Enviado para a Binance' : 'Retirado da Binance',
      };
    }),
  };
}
