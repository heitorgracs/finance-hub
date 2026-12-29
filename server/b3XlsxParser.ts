import { todayIso } from '../src/domain/localDate.ts';
import * as XLSX from 'xlsx';
import type {
  B3AssetClass,
  B3DividendEvent,
  B3Position,
} from '../src/domain/types.ts';
import { round2 } from '../src/domain/calculations.ts';
import { describeDoubtfulBond, isFromSheet, isSameBroker, isSameGroup, isSameQuantity, isSameTicker, matchBonds } from './holdings.ts';
import { isStockUnit } from './units.ts';

export type B3ReportType = 'POSICAO' | 'MOVIMENTACAO' | 'NEGOCIACAO' | 'MISTO';

export interface B3ImportResult {
  reportType: B3ReportType;
  nextPositions: B3Position[];
  nextDividends: B3DividendEvent[];
  positionsUpdated: number;
  averagePricesUpdated: number;
  dividendsAdded: number;
  /** What the file could not confirm or removed, ready to show to the user. */
  warnings: string[];
}

interface ParsedPositionRow {
  ticker: string;
  name: string;
  assetClass: B3AssetClass;
  brokerName: string;
  quantity: number;
  currentPrice: number;
  grossValue: number;
  netValue: number;
  maturityDate?: string;
  rateLabel?: string;
  isin?: string;
  issuer?: string;
  /** From the list of share loans, which repeats tickers of the other lists. */
  loan?: 'LENT' | 'BORROWED';
}

interface ParsedMovementRow {
  date: string; // YYYY-MM-DD
  direction: 'CREDITO' | 'DEBITO' | 'UNKNOWN';
  movementType: string;
  product: string;
  ticker: string;
  brokerName: string;
  quantity: number;
  unitPrice: number;
  totalValue: number;
}

function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBrNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value === null || value === undefined) return 0;
  const str = String(value).trim();
  if (!str || str === '-' || str === '--' || str.toLowerCase() === 'n/a') return 0;

  // Remove currency symbols, spaces, and percentage signs
  let cleaned = str.replace(/[R$\s%]/g, '');

  // Detect Brazilian format (e.g. 1.234,56) vs US format (1,234.56)
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    cleaned = cleaned.replace(',', '.');
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseExcelDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const str = String(value).trim();
  if (!str || str === '-') return null;

  // DD/MM/YYYY or DD-MM-YYYY
  const brMatch = str.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[/-](\d{2})[/-](\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  return null;
}

export function extractTicker(rawCodeOrProduct: string): string {
  const cleaned = rawCodeOrProduct.trim();
  if (!cleaned) return '';

  // Try matching standard B3 ticker before hyphen or anywhere (e.g. "HGLG11 - CSHG LOGISTICA" or "BBSE3F")
  const firstSegment = cleaned.split(/\s*-\s*/)[0].trim().toUpperCase();
  const tickerMatch = firstSegment.match(/\b([A-Z]{4}\d{1,2})F?\b/);
  if (tickerMatch) {
    return tickerMatch[1];
  }

  const anywhereMatch = cleaned.toUpperCase().match(/\b([A-Z]{4}\d{1,2})F?\b/);
  if (anywhereMatch) {
    return anywhereMatch[1];
  }

  // Fixed income / Tesouro Direto fallback: normalized upper string
  return firstSegment.slice(0, 40);
}

function inferAssetClassFromSheetAndTicker(
  sheetName: string,
  ticker: string,
  productName: string
): B3AssetClass {
  const normSheet = normalizeHeader(sheetName);
  const normProd = normalizeHeader(productName);
  const upperTicker = ticker.toUpperCase();

  if (isStockUnit(upperTicker, productName)) {
    return 'ACAO';
  }

  // The sheet says what it lists; a name is only read when the sheet does not
  if (normSheet.includes('renda fixa') || normSheet.includes('tesouro')) return 'RENDA_FIXA';
  if (normSheet.includes('bdr')) return 'BDR';
  const isEtf = /\b(etf|ishares|bova11|ivvb11)\b/.test(normProd);
  if (normSheet.includes('etf')) return 'ETF';
  if (normSheet.includes('fundo') || normSheet.includes('fii')) return isEtf ? 'ETF' : 'FII';

  const isListed = /^[A-Z]{4}\d{1,2}$/.test(upperTicker);
  if (/\b(tesouro|debentures?)\b/.test(normProd) || (!isListed && /\b(cdb|lci|lca|cri|cra)\b/.test(normProd))) {
    return 'RENDA_FIXA';
  }
  if (/3[2-5]$/.test(ticker)) return 'BDR';
  if (isEtf) return 'ETF';
  if (/\bfii\b|\bfundo de investimento imobiliario\b/.test(normProd)) return 'FII';
  if (normSheet.includes('acao') || normSheet.includes('acoes')) return 'ACAO';

  // Fallback by ticker suffix
  if (ticker.endsWith('11')) {
    return 'FII';
  }
  return 'ACAO';
}

function getColumnValue(row: Record<string, unknown>, candidates: string[]): unknown {
  for (const [key, val] of Object.entries(row)) {
    const normKey = normalizeHeader(key);
    for (const candidate of candidates) {
      if (normKey === candidate || normKey.includes(candidate)) {
        return val;
      }
    }
  }
  return undefined;
}

/** Fixed income has a market value and the one of its curve, and the first may come empty. */
function getAmount(row: Record<string, unknown>, candidates: string[], updated: 'valor atualizado' | 'preco atualizado'): number {
  const amount = parseBrNumber(getColumnValue(row, candidates));
  if (amount !== 0) return amount;
  const filled = Object.entries(row).find(([key, value]) => normalizeHeader(key).includes(updated) && parseBrNumber(value) !== 0);
  return filled ? parseBrNumber(filled[1]) : 0;
}

function isMovementSheet(headers: string[]): boolean {
  const joined = headers.join('|');
  const hasMovement =
    joined.includes('movimentacao') ||
    joined.includes('tipo de movimentacao') ||
    joined.includes('entrada/saida');
  const hasProduct = joined.includes('produto') || joined.includes('codigo de negociacao');
  const hasDate = joined.includes('data');
  return hasMovement && hasProduct && hasDate;
}

function isNegociacaoSheet(headers: string[]): boolean {
  const joined = headers.join('|');
  const hasDate = joined.includes('data do negocio') || joined.includes('data');
  const hasBuySell = joined.includes('tipo de movimentacao') || joined.includes('compra/venda');
  const hasCode = joined.includes('codigo de negociacao') || joined.includes('codigo');
  return hasDate && hasBuySell && hasCode && !joined.includes('preco de fechamento');
}

function isPositionSheet(headers: string[]): boolean {
  const joined = headers.join('|');
  const hasProduct =
    joined.includes('produto') ||
    joined.includes('codigo de negociacao') ||
    joined.includes('codigo');
  const hasQtyOrValue =
    joined.includes('quantidade') ||
    joined.includes('valor atualizado') ||
    joined.includes('valor aplicado') ||
    joined.includes('preco de fechamento');
  return hasProduct && hasQtyOrValue;
}

function parseMovementRows(rows: Record<string, unknown>[]): ParsedMovementRow[] {
  const parsed: ParsedMovementRow[] = [];

  for (const row of rows) {
    const dateVal = getColumnValue(row, ['data do negocio', 'data']);
    const date = parseExcelDate(dateVal);
    if (!date) continue;

    const rawProduct = String(
      getColumnValue(row, ['produto', 'codigo de negociacao', 'codigo', 'ativo']) ?? ''
    ).trim();
    if (!rawProduct) continue;

    const rawMovement = String(
      getColumnValue(row, ['movimentacao', 'tipo de movimentacao', 'compra/venda', 'operacao']) ?? ''
    ).trim();
    if (!rawMovement) continue;

    const rawDir = normalizeHeader(
      String(getColumnValue(row, ['entrada/saida', 'direcao']) ?? '')
    );
    let direction: ParsedMovementRow['direction'] = 'UNKNOWN';
    if (rawDir.includes('credito') || rawDir.includes('entrada') || rawDir === 'c') {
      direction = 'CREDITO';
    } else if (rawDir.includes('debito') || rawDir.includes('saida') || rawDir === 'd') {
      direction = 'DEBITO';
    }

    const brokerName =
      String(getColumnValue(row, ['instituicao', 'corretora']) ?? 'B3').trim() || 'B3';
    const quantity = Math.abs(parseBrNumber(getColumnValue(row, ['quantidade', 'qtd'])));
    const unitPrice = Math.abs(
      parseBrNumber(getColumnValue(row, ['preco unitario', 'preco']))
    );
    const totalValue = Math.abs(
      parseBrNumber(getColumnValue(row, ['valor da operacao', 'valor liquido', 'valor']))
    );

    const ticker = extractTicker(rawProduct);
    if (!ticker) continue;

    parsed.push({
      date,
      direction,
      movementType: rawMovement,
      product: rawProduct,
      ticker,
      brokerName,
      quantity,
      unitPrice,
      totalValue: totalValue > 0 ? totalValue : round2(quantity * unitPrice),
    });
  }

  return parsed;
}

function parsePositionRows(
  sheetName: string,
  rows: Record<string, unknown>[]
): ParsedPositionRow[] {
  const parsed: ParsedPositionRow[] = [];
  const isLoanSheet = /emprestimo|aluguel/.test(normalizeHeader(sheetName));

  for (const row of rows) {
    const rawCode = String(
      getColumnValue(row, ['codigo de negociacao', 'codigo', 'ticker']) ?? ''
    ).trim();
    const rawProduct = String(
      getColumnValue(row, ['produto', 'ativo', 'titulo', 'descricao']) ?? rawCode
    ).trim();

    if (!rawCode && !rawProduct) continue;

    const ticker = extractTicker(rawCode || rawProduct);
    if (!ticker) continue;

    const signedQuantity = parseBrNumber(getColumnValue(row, ['quantidade', 'qtd', 'quantidade disponivel']));
    const quantity = Math.abs(signedQuantity);
    const closingPrice = Math.abs(
      getAmount(row, ['preco de fechamento', 'preco unitario', 'preco', 'cotacao'], 'preco atualizado')
    );
    const signedValue = getAmount(row, ['valor atualizado', 'valor liquido', 'valor bruto', 'valor'], 'valor atualizado');
    const rawUpdatedValue = Math.abs(signedValue);
    const rawGrossValue = Math.abs(getAmount(row, ['valor bruto', 'valor atualizado'], 'valor atualizado'));

    const side = normalizeHeader(String(getColumnValue(row, ['natureza', 'posicao']) ?? ''));
    // A sold position is something owed: it takes from the portfolio
    const sign = signedQuantity < 0 || signedValue < 0 || /vendid|lancador/.test(side) ? -1 : 1;
    const loan = isLoanSheet ? (side.includes('tomador') ? 'BORROWED' : 'LENT') : undefined;

    const assetClass = inferAssetClassFromSheetAndTicker(sheetName, ticker, rawProduct);

    const effectiveQty = quantity > 0 ? quantity : assetClass === 'RENDA_FIXA' ? 1 : 0;
    if (effectiveQty <= 0 && rawUpdatedValue <= 0) continue;

    const netValue =
      rawUpdatedValue > 0
        ? round2(rawUpdatedValue)
        : round2(effectiveQty * closingPrice);
    const grossValue = rawGrossValue > 0 ? round2(rawGrossValue) : netValue;
    const currentPrice =
      closingPrice > 0
        ? round2(closingPrice)
        : effectiveQty > 0
          ? round2(netValue / effectiveQty)
          : 0;

    const brokerName =
      String(getColumnValue(row, ['instituicao', 'corretora']) ?? 'B3').trim() || 'B3';
    // In a loan these two are about the contract, not about the share
    const maturityDate =
      (!loan && parseExcelDate(getColumnValue(row, ['vencimento', 'data de vencimento']))) || undefined;
    const rateRaw = String(
      getColumnValue(row, ['indexador', 'taxa', 'remuneracao']) ?? ''
    ).trim();

    const isBond = assetClass === 'RENDA_FIXA';
    const isin = isBond ? String(getColumnValue(row, ['isin']) ?? '').toUpperCase().match(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/)?.[0] : undefined;
    const issuer = isBond ? String(getColumnValue(row, ['emissor']) ?? '').trim() : '';

    // Extract clean name (after hyphen if present)
    const nameParts = rawProduct.split(/\s*-\s*/);
    const cleanName =
      nameParts.length > 1 ? nameParts.slice(1).join(' - ').trim() : rawProduct;

    parsed.push({
      ticker,
      name: cleanName || ticker,
      assetClass,
      brokerName,
      quantity: sign * effectiveQty,
      currentPrice,
      grossValue: sign * grossValue,
      netValue: sign * netValue,
      maturityDate,
      rateLabel: loan ? undefined : rateRaw || undefined,
      ...(isin ? { isin } : {}),
      ...(issuer ? { issuer } : {}),
      loan,
    });
  }

  return parsed;
}

/** Lines of the same asset at the same institution are parts of one holding. */
function joinRows(rows: ParsedPositionRow[]): ParsedPositionRow[] {
  const joined = new Map<string, ParsedPositionRow>();
  for (const row of rows) {
    const key = [row.ticker, row.brokerName, row.assetClass === 'RENDA_FIXA' ? row.maturityDate : ''].join('|').toUpperCase();
    const known = joined.get(key);
    joined.set(
      key,
      known
        ? {
            ...known,
            quantity: known.quantity + row.quantity,
            grossValue: round2(known.grossValue + row.grossValue),
            netValue: round2(known.netValue + row.netValue),
          }
        : row
    );
  }
  return [...joined.values()];
}

/**
 * Which known position each line of the report updates, for one ticker. The report lists every
 * institution, so a position whose broker has another name in it takes the line that is left.
 */
function pairRows(rows: ParsedPositionRow[], known: B3Position[]): Map<ParsedPositionRow, B3Position | null> {
  const pairs = new Map<ParsedPositionRow, B3Position | null>();
  // What is connected comes first: it stays even without a line, and would be counted twice
  let free = [...known].sort((a, b) => Number(isFromSheet(a)) - Number(isFromSheet(b)));

  // Parts that a connection reports one by one already are the whole line
  for (const row of rows) {
    const here = (name: string) => isSameBroker(name, row.brokerName);
    const parts = known.filter((p) => !isFromSheet(p) && here(p.brokerName));
    if (parts.length > rows.filter((r) => here(r.brokerName)).length) {
      pairs.set(row, null);
      free = free.filter((p) => !parts.includes(p));
    }
  }

  type Match = (row: ParsedPositionRow, p: B3Position) => boolean;
  const atBroker: Match = (row, p) => isSameBroker(row.brokerName, p.brokerName);
  const equal: Match = (row, p) => isSameQuantity(row.quantity, p.quantity);
  const inGroup: Match = (row, p) => isSameGroup(row.brokerName, p.brokerName);
  const both = (a: Match, b: Match): Match => (row, p) => a(row, p) && b(row, p);
  for (const match of [both(atBroker, equal), both(inGroup, equal), atBroker, inGroup, equal, () => true] as Match[]) {
    for (const row of rows) {
      if (pairs.has(row)) continue;
      const at = free.findIndex((p) => match(row, p));
      if (at >= 0) pairs.set(row, free.splice(at, 1)[0]);
    }
  }
  return pairs;
}

function classifyDividendEvent(
  movementType: string
): B3DividendEvent['eventType'] | null {
  const norm = normalizeHeader(movementType);
  if (
    norm.includes('juros sobre capital') ||
    norm.includes('juros s/ capital') ||
    norm.includes('jcp') ||
    norm.includes('jscp')
  ) {
    return 'JCP';
  }
  if (norm.includes('dividendo') || /\bdiv\.?\b/.test(norm)) {
    return 'DIVIDENDO';
  }
  if (norm.includes('rendimento') || norm.includes('rend. fii') || norm.includes('provento')) {
    return 'RENDIMENTO_FII';
  }
  return null;
}

function computeWeightedAveragePrices(
  movements: ParsedMovementRow[]
): Map<string, { averagePrice: number; quantity: number; brokerName: string; product: string }> {
  // Sort chronologically
  const sorted = [...movements].sort((a, b) => a.date.localeCompare(b.date));
  const stateByTicker = new Map<
    string,
    { qty: number; totalCost: number; avgPrice: number; brokerName: string; product: string }
  >();

  for (const row of sorted) {
    const normMov = normalizeHeader(row.movementType);

    // Skip dividend/provento rows for average price
    if (classifyDividendEvent(row.movementType)) continue;

    const isBuy =
      normMov.includes('compra') ||
      normMov.includes('subscricao') ||
      normMov.includes('bonificacao') ||
      (normMov.includes('transferencia - liquidacao') && row.direction === 'CREDITO');

    const isSell =
      normMov.includes('venda') ||
      (normMov.includes('transferencia - liquidacao') && row.direction === 'DEBITO');

    const isSplit = normMov.includes('desdobramento') || normMov.includes('grupamento');

    if (!isBuy && !isSell && !isSplit) continue;
    if (row.quantity <= 0) continue;

    const current = stateByTicker.get(row.ticker) ?? {
      qty: 0,
      totalCost: 0,
      avgPrice: 0,
      brokerName: row.brokerName,
      product: row.product,
    };

    if (isBuy) {
      const opCost =
        row.totalValue > 0 ? row.totalValue : row.quantity * row.unitPrice;
      const nextQty = current.qty + row.quantity;
      const nextCost = current.totalCost + opCost;
      current.qty = nextQty;
      current.totalCost = nextCost;
      current.avgPrice = nextQty > 0 ? round2(nextCost / nextQty) : 0;
      current.brokerName = row.brokerName || current.brokerName;
      current.product = row.product || current.product;
    } else if (isSell) {
      const nextQty = Math.max(0, current.qty - row.quantity);
      current.qty = nextQty;
      current.totalCost = nextQty > 0 ? nextQty * current.avgPrice : 0;
    } else if (isSplit) {
      const nextQty =
        row.direction === 'DEBITO'
          ? Math.max(0, current.qty - row.quantity)
          : current.qty + row.quantity;
      current.qty = nextQty;
      current.avgPrice = nextQty > 0 ? round2(current.totalCost / nextQty) : current.avgPrice;
    }

    stateByTicker.set(row.ticker, current);
  }

  const result = new Map<
    string,
    { averagePrice: number; quantity: number; brokerName: string; product: string }
  >();
  for (const [ticker, acc] of stateByTicker.entries()) {
    if (acc.avgPrice > 0) {
      result.set(ticker, {
        averagePrice: round2(acc.avgPrice),
        quantity: acc.qty,
        brokerName: acc.brokerName,
        product: acc.product,
      });
    }
  }
  return result;
}

export function parseB3XlsxBuffer(
  buffer: Buffer,
  existingPositions: B3Position[],
  existingDividends: B3DividendEvent[]
): B3ImportResult {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const today = todayIso();

  const parsedPositions: ParsedPositionRow[] = [];
  const parsedMovements: ParsedMovementRow[] = [];
  let sawPosition = false;
  let sawMovement = false;
  let sawNegociacao = false;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: true,
    });
    if (rows.length === 0) continue;

    const headers = Object.keys(rows[0]).map(normalizeHeader);

    if (isMovementSheet(headers)) {
      sawMovement = true;
      parsedMovements.push(...parseMovementRows(rows));
    } else if (isNegociacaoSheet(headers)) {
      sawNegociacao = true;
      parsedMovements.push(...parseMovementRows(rows));
    } else if (isPositionSheet(headers)) {
      sawPosition = true;
      parsedPositions.push(...parsePositionRows(sheetName, rows));
    }
  }

  let reportType: B3ReportType = 'POSICAO';
  if (sawPosition && (sawMovement || sawNegociacao)) {
    reportType = 'MISTO';
  } else if (sawMovement) {
    reportType = 'MOVIMENTACAO';
  } else if (sawNegociacao) {
    reportType = 'NEGOCIACAO';
  }

  let positions = [...existingPositions];
  let positionsUpdated = 0;
  const warnings: string[] = [];
  const knownOf = (ticker: string) => positions.filter((p) => isSameTicker(p.ticker, ticker));
  const newId = (ticker: string, brokerName: string) => {
    const slug = (text: string) => normalizeHeader(text).replace(/[^a-z0-9]+/g, '-');
    const taken = new Set(positions.map((p) => p.id));
    const base = `pos-b3-${slug(ticker)}`;
    let id = taken.has(base) ? `${base}-${slug(brokerName)}` : base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}-${slug(brokerName)}-${n}`;
    return id;
  };

  // Loaned shares leave custody, but the report may show them in both lists: they only count
  // when nothing else says how many there are
  const listed = parsedPositions.filter((row) => !row.loan);
  const lent = parsedPositions.filter((row) => row.loan === 'LENT');
  const isWhole = (row: ParsedPositionRow) => {
    const known = knownOf(row.ticker);
    return (
      !listed.some((r) => isSameTicker(r.ticker, row.ticker)) &&
      known.every((p) => isFromSheet(p) && listed.some((r) => r.assetClass === p.assetClass))
    );
  };
  const rows = joinRows([...listed, ...lent.filter(isWhole)]);
  const tickersOf = (list: { ticker: string }[]) => [...new Set(list.map((r) => r.ticker))].join(', ');
  const repeated = lent.filter((row) => !isWhole(row));
  if (repeated.length > 0) {
    warnings.push(`${tickersOf(repeated)}: a parte alugada não foi somada, para não contar duas vezes.`);
  }
  const borrowed = parsedPositions.filter((row) => row.loan === 'BORROWED');
  if (borrowed.length > 0) {
    warnings.push(`${tickersOf(borrowed)}: o que você tomou em aluguel não é seu e ficou fora da carteira.`);
  }

  // A position report lists everything held in each class it has. A class that is not in
  // the file says nothing, and positions from Pluggy follow their own sync.
  const reportedTickers = new Set(rows.map((row) => row.ticker.toUpperCase()));
  const reportedClasses = new Set(listed.flatMap((row) => [row.assetClass, ...knownOf(row.ticker).map((p) => p.assetClass)]));
  const onLoan = new Set(repeated.map((row) => row.ticker.toUpperCase()));

  const updates = new Map<ParsedPositionRow, B3Position | null>();
  // A bond that a connection reports follows its own sync
  const isBond = (p: { assetClass: B3AssetClass }) => p.assetClass === 'RENDA_FIXA';
  const isConnectedBond = (p: B3Position) => isBond(p) && !isFromSheet(p);
  const bonds = matchBonds(
    rows.filter(isBond).map((row) => ({ ...row, valuationDate: today, row })),
    positions.filter(isConnectedBond)
  );
  for (const { row } of bonds.matched) updates.set(row, null);
  for (const { bond, like } of bonds.doubtful) warnings.push(describeDoubtfulBond(bond, like[0]));

  for (const ticker of reportedTickers) {
    const pairs = pairRows(
      rows.filter((row) => isSameTicker(row.ticker, ticker) && !updates.has(row)),
      knownOf(ticker).filter((p) => !isConnectedBond(p))
    );
    for (const [row, position] of pairs) updates.set(row, position);
  }
  const updated = new Set(updates.values());
  const sold = positions.filter((pos) => {
    if (!isFromSheet(pos) || updated.has(pos)) return false;
    const ticker = pos.ticker.toUpperCase();
    return reportedTickers.has(ticker) || (reportedClasses.has(pos.assetClass) && !onLoan.has(ticker));
  });
  positions = positions.filter((pos) => !sold.includes(pos));
  if (sold.length > 0) {
    const names = sold.map((p) => (reportedTickers.has(p.ticker.toUpperCase()) ? `${p.ticker} (${p.brokerName})` : p.ticker));
    warnings.push(
      `${names.join(', ')}: fora do relatório de posição, então ${sold.length === 1 ? 'saiu' : 'saíram'} da carteira.`
    );
  }

  for (const row of rows) {
    const existing = updates.get(row);
    positionsUpdated += 1;
    if (existing === null) continue;
    if (existing) {
      positions[positions.indexOf(existing)] = {
        ...existing,
        name: row.name || existing.name,
        assetClass: row.assetClass || existing.assetClass,
        brokerName: row.brokerName || existing.brokerName,
        quantity: row.quantity,
        currentPrice: row.currentPrice,
        quoteSource: undefined,
        grossValue: row.grossValue,
        netValue: row.netValue,
        maturityDate: row.maturityDate ?? existing.maturityDate,
        rateLabel: row.rateLabel ?? existing.rateLabel,
        ...(row.isin ? { isin: row.isin } : {}),
        ...(row.issuer ? { issuer: row.issuer } : {}),
        valuationDate: today,
      };
    } else {
      positions.push({
        id: newId(row.ticker, row.brokerName),
        ticker: row.ticker,
        name: row.name,
        assetClass: row.assetClass,
        brokerName: row.brokerName,
        quantity: row.quantity,
        averagePrice: 0, // the report does not say what was paid
        currentPrice: row.currentPrice,
        grossValue: row.grossValue,
        netValue: row.netValue,
        maturityDate: row.maturityDate,
        rateLabel: row.rateLabel,
        ...(row.isin ? { isin: row.isin } : {}),
        ...(row.issuer ? { issuer: row.issuer } : {}),
        valuationDate: today,
      });
    }
  }

  // Compute weighted average prices from movements/negociacao
  const avgPrices = computeWeightedAveragePrices(parsedMovements);
  let averagePricesUpdated = 0;
  const partial: string[] = [];
  const knowsHoldings =
    sawPosition || existingPositions.some((p) => p.itemId || p.pluggyInvestmentId);

  for (const [ticker, data] of avgPrices.entries()) {
    const known = knownOf(ticker);
    if (known.length > 0) {
      // Purchases before the period of the file are missing: its average is of another lot
      const held = known.reduce((sum, p) => sum + p.quantity, 0);
      if (!isSameQuantity(data.quantity, held)) {
        partial.push(known[0].ticker);
        continue;
      }
      positions = positions.map((p) => (known.includes(p) ? { ...p, averagePrice: data.averagePrice } : p));
      averagePricesUpdated += 1;
    } else if (data.quantity > 0 && !knowsHoldings) {
      const assetClass = inferAssetClassFromSheetAndTicker('', ticker, data.product);
      const val = round2(data.quantity * data.averagePrice);
      positions.push({
        id: newId(ticker, data.brokerName),
        ticker,
        name: data.product,
        assetClass,
        brokerName: data.brokerName,
        quantity: data.quantity,
        averagePrice: data.averagePrice,
        currentPrice: data.averagePrice,
        grossValue: val,
        netValue: val,
        valuationDate: today,
      });
      averagePricesUpdated += 1;
      positionsUpdated += 1;
    }
  }

  if (partial.length > 0) {
    warnings.push(
      `${partial.join(', ')}: o extrato não tem todas as compras, então o preço médio anterior foi mantido.`
    );
  }

  // Extract & deduplicate dividend events
  const getDividendKey = (d: Pick<B3DividendEvent, 'ticker' | 'paymentDate' | 'eventType' | 'netAmount'>) =>
    `${d.ticker.toUpperCase()}|${d.paymentDate}|${d.eventType}|${round2(d.netAmount).toFixed(2)}`;
  const nextDividends: B3DividendEvent[] = [...existingDividends];
  const known = new Map<string, number[]>();
  nextDividends.forEach((d, i) => known.set(getDividendKey(d), [...(known.get(getDividendKey(d)) ?? []), i]));
  let dividendsAdded = 0;

  for (const row of parsedMovements) {
    const eventType = classifyDividendEvent(row.movementType);
    if (!eventType) continue;

    const netAmount = round2(row.totalValue);
    if (netAmount <= 0) continue;

    const { brokerName } = row;
    const key = getDividendKey({ ticker: row.ticker, paymentDate: row.date, eventType, netAmount });
    const equal = known.get(key) ?? [];
    if (equal.some((i) => nextDividends[i].brokerName === brokerName)) continue;
    // One kept without its broker may be this very payment, and becomes it
    const unnamed = equal.find((i) => !nextDividends[i].brokerName);
    if (unnamed !== undefined) {
      nextDividends[unnamed] = { ...nextDividends[unnamed], brokerName };
      continue;
    }

    const isProvisioned =
      row.date > today ||
      normalizeHeader(row.movementType).includes('provisionad') ||
      normalizeHeader(row.movementType).includes('a receber');

    known.set(key, [...equal, nextDividends.length]);
    dividendsAdded += 1;
    nextDividends.push({
      id: `div-b3-${Date.now()}-${dividendsAdded}`,
      ticker: row.ticker.toUpperCase(),
      eventType,
      paymentDate: row.date,
      netAmount,
      brokerName,
      reinvested: false,
      status: isProvisioned ? 'PROVISIONED' : 'PAID',
    });
  }

  nextDividends.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  return {
    reportType,
    nextPositions: positions,
    nextDividends,
    positionsUpdated,
    averagePricesUpdated,
    dividendsAdded,
    warnings,
  };
}
