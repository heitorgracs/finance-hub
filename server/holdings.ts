import type { B3Position } from '../src/domain/types.ts';
import { normText } from '../src/domain/ownTransfers.ts';

/**
 * Tells whether two records are the same holding. The same ticker may be held at two brokers, and
 * the same holding may come from Pluggy and from the B3 spreadsheet with the broker written differently.
 */

/** Brands whose legal names share no word with them. */
const BRANDS: [RegExp, string][] = [
  [/\bclear\b/, 'clear'],
  // The legal name of Rico may also say XP
  [/\brico\b/, 'rico'],
  [/\bxp\b/, 'xp'],
  [/\b(nu|nuinvest|nubank|easynvest)\b/, 'nubank'],
  [/\bbb\b|\bbanco do brasil\b/, 'bb'],
];
const LEGAL_WORDS =
  /\b(s\/?\s?a|ltda|banco|corretora|distribuidora|cctvm|ctvm|dtvm|cv|cambio|titulos|valores|mobiliarios|investimentos?|grupo|brasil|de|do|da|e)\b/g;
/** Says nothing about where the asset is. */
const NO_BROKER = /^(b3|meupluggy|instituicao)?$/;

function getBrokerWords(name: string): string[] {
  const norm = normText(name).replace(/[.]/g, '');
  const brand = BRANDS.find(([pattern]) => pattern.test(norm));
  if (brand) return [brand[1]];
  const words = norm.replace(LEGAL_WORDS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  return NO_BROKER.test(words) ? [] : words.split(' ');
}

/** An unknown name matches any broker: counting twice is worse than keeping one record. */
export function isSameBroker(a: string, b: string): boolean {
  const [short, long] = [getBrokerWords(a), getBrokerWords(b)].sort((x, y) => x.length - y.length);
  return short.every((word) => long.includes(word));
}

export const isSameTicker = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();
export const isSameQuantity = (a: number, b: number) => Math.abs(a - b) <= 1e-6;

/** Imported from the B3 spreadsheet: no connection reports it. */
export const isFromSheet = (p: B3Position) => !p.itemId && !p.pluggyInvestmentId && p.quoteSource !== 'BINANCE';

/** The record that a holding reported by Pluggy for the first time replaces. */
export function findSameHolding(
  positions: readonly B3Position[],
  holding: Pick<B3Position, 'ticker' | 'brokerName' | 'assetClass' | 'quantity' | 'maturityDate'>
): B3Position | undefined {
  const same = positions.filter((p) => isSameTicker(p.ticker, holding.ticker));
  const atBroker = same.filter((p) => isSameBroker(p.brokerName, holding.brokerName));
  // Two CDBs of the same bank share the name, and each has its own amount and maturity
  if (holding.assetClass === 'RENDA_FIXA') {
    return atBroker.find((p) => isFromSheet(p) && (p.maturityDate ?? holding.maturityDate) === holding.maturityDate);
  }
  const connected = atBroker.find((p) => p.pluggyInvestmentId);
  const sheet = atBroker.filter(isFromSheet);
  // Same group under its other name. Two of them, or one already connected, are accounts of their own
  const inGroup = same.filter((p) => isSameGroup(p.brokerName, holding.brokerName) && (isFromSheet(p) || p.pluggyInvestmentId));
  return (
    connected ??
    sheet.find((p) => isSameQuantity(p.quantity, holding.quantity)) ??
    sheet[0] ??
    (inGroup.length === 1 && isFromSheet(inGroup[0]) ? inGroup[0] : undefined) ??
    // Same shares under a name that was not recognised
    same.find((p) => isFromSheet(p) && isSameQuantity(p.quantity, holding.quantity))
  );
}

/** Same financial group, whose names banks and the B3 use one for the other. */
const XP_GROUP = new Set(['rico', 'xp', 'clear']);
const isXpGroup = (name: string) => XP_GROUP.has(getBrokerWords(name)[0]);
export const isSameGroup = (a: string, b: string) => isXpGroup(a) && isXpGroup(b);

export type Bond = Pick<
  B3Position,
  'ticker' | 'name' | 'brokerName' | 'maturityDate' | 'grossValue' | 'netValue' | 'valuationDate' | 'isin' | 'issuer'
>;

const isSamePlace = (a: Bond, b: Bond) => isSameBroker(a.brokerName, b.brokerName) || isSameGroup(a.brokerName, b.brokerName);
const hasOtherIssuer = (a: Bond, b: Bond) => Boolean(a.issuer && b.issuer) && !isSameBroker(a.issuer!, b.issuer!);
const isSameMaturity = (a: Bond, b: Bond) => Boolean(a.maturityDate) && a.maturityDate === b.maturityDate;
const lacksMaturity = (a: Bond, b: Bond) => !a.maturityDate || !b.maturityDate;

function isSameCode(sheet: Bond, connected: Bond): boolean {
  if (sheet.isin && sheet.isin === connected.isin) return true;
  const code = sheet.ticker.toUpperCase();
  if (/^(?=.*\d)[A-Z0-9]{8,}$/.test(code)) {
    if (`${connected.ticker} ${connected.name}`.toUpperCase().split(/[^A-Z0-9]+/).includes(code)) return true;
  }
  return code === connected.ticker.toUpperCase() && (isSameMaturity(sheet, connected) || lacksMaturity(sheet, connected));
}

/** How far apart two values are: one source may be before taxes, or some weeks older. */
function getValueGap(a: Bond[], b: Bond[]): { gap: number; allowed: number } {
  const sums = (list: Bond[]) => [list.reduce((s, x) => s + x.grossValue, 0), list.reduce((s, x) => s + x.netValue, 0)];
  const gaps = sums(a).flatMap((x) => sums(b).map((y) => Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y), 0.01)));
  const days = Math.abs(Date.parse(a[0].valuationDate) - Date.parse(b[0].valuationDate)) / 86_400_000 || 0;
  return { gap: Math.min(...gaps), allowed: 0.02 + (days / 30) * 0.015 };
}
const isNear = (a: Bond[], b: Bond[]) => {
  const { gap, allowed } = getValueGap(a, b);
  return gap <= allowed;
};

/**
 * Bonds of the spreadsheet that a connection reports too. The spreadsheet has the code and Pluggy
 * often only the name, so without a code it takes the same place, maturity and about the same value.
 * `doubtful` looks alike and does not match: both count, and the user is told.
 */
export function matchBonds<S extends Bond, C extends Bond>(sheet: readonly S[], connected: readonly C[]) {
  const matched = new Set<S>();
  const used = new Set<C>();
  for (const s of sheet) {
    const same = connected.filter((c) => isSameCode(s, c) && !hasOtherIssuer(s, c) && isSamePlace(s, c));
    if (same.length > 0) matched.add(s);
    for (const c of same) used.add(c);
  }

  // One to one, the closest values first
  const options = sheet.flatMap((s) =>
    connected.flatMap((c) => {
      if (matched.has(s) || used.has(c) || !isSameMaturity(s, c) || hasOtherIssuer(s, c)) return [];
      const { gap, allowed } = getValueGap([s], [c]);
      const isHere = isSamePlace(s, c);
      const isSameIssuer = Boolean(s.issuer && c.issuer);
      return gap <= (isHere ? allowed : isSameIssuer ? 0.005 : -1) ? [{ s, c, gap, isHere }] : [];
    })
  );
  options.sort((a, b) => Number(b.isHere) - Number(a.isHere) || a.gap - b.gap);
  for (const { s, c } of options) {
    if (matched.has(s) || used.has(c)) continue;
    matched.add(s);
    used.add(c);
  }

  // One side may split what the other shows as one line
  for (const s of sheet) {
    if (matched.has(s)) continue;
    const parts = connected.filter((c) => !used.has(c) && isSameMaturity(s, c) && isSamePlace(s, c) && !hasOtherIssuer(s, c));
    const lines = sheet.filter((x) => !matched.has(x) && isSameMaturity(s, x) && isSamePlace(s, x) && !hasOtherIssuer(s, x));
    if (parts.length === 0) continue;
    const same = isNear([s], parts) ? [s] : isNear(lines, parts) ? lines : [];
    for (const x of same) matched.add(x);
    if (same.length > 0) for (const c of parts) used.add(c);
  }

  const looksLike = (s: S, c: C) =>
    !used.has(c) && isSamePlace(s, c) && !hasOtherIssuer(s, c) && (isSameMaturity(s, c) || (lacksMaturity(s, c) && isNear([s], [c])));
  return {
    matched,
    doubtful: sheet.flatMap((s) => {
      const like = matched.has(s) ? [] : connected.filter((c) => looksLike(s, c));
      return like.length > 0 ? [{ bond: s, like }] : [];
    }),
  };
}

export const describeDoubtfulBond = (sheet: Bond, connected: Bond) =>
  `${sheet.ticker} (planilha da B3) e ${connected.name} (${connected.brokerName}) parecem o mesmo título, mas o valor ou o vencimento não bate. Os dois foram somados.`;
