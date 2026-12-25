import { todayIso } from '../src/domain/localDate.ts';
import * as XLSX from 'xlsx';
import type {
  B3AssetClass,
  B3DividendEvent,
  B3Position,
} from '../src/domain/types.ts';
import { round2 } from '../src/domain/calculations.ts';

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

const B3_STOCK_UNITS = new Set([
  'TAEE11',
  'SAPR11',
  'KLBN11',
  'SANB11',
  'BPAC11',
  'ENGI11',
  'ALUP11',
  'IGTI11',
  'TRPL11',
  'CPLE11',
  'RNEW11',
  'SULA11',
]);

function inferAssetClassFromSheetAndTicker(
  sheetName: string,
  ticker: string,
  productName: string
): B3AssetClass {
  const normSheet = normalizeHeader(sheetName);
  const normProd = normalizeHeader(productName);
  const upperTicker = ticker.toUpperCase();

  if (B3_STOCK_UNITS.has(upperTicker)) {
    return 'ACAO';
  }

  if (
    normSheet.includes('renda fixa') ||
    normSheet.includes('tesouro') ||
    normProd.includes('tesouro') ||
    normProd.includes('cdb') ||
    normProd.includes('lci') ||
    normProd.includes('lca') ||
    normProd.includes('cri') ||
    normProd.includes('cra') ||
    normProd.includes('debenture')
  ) {
    return 'RENDA_FIXA';
  }
  if (normSheet.includes('bdr') || /\d{2}$/.test(ticker) && (ticker.endsWith('34') || ticker.endsWith('35') || ticker.endsWith('32') || ticker.endsWith('33'))) {
    return 'BDR';
  }
  if (normSheet.includes('etf') || normProd.includes('etf') || normProd.includes('ishares') || normProd.includes('bova11') || normProd.includes('ivvb11')) {
    return 'ETF';
  }
  if (
    normSheet.includes('fundo') ||
    normSheet.includes('fii') ||
    normProd.includes('fii') ||
    normProd.includes('fundo de investimento imobiliario')
  ) {
    return 'FII';
  }
  if (normSheet.includes('acao') || normSheet.includes('acoes')) {
    return 'ACAO';
  }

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

    const quantity = Math.abs(
      parseBrNumber(getColumnValue(row, ['quantidade', 'qtd', 'quantidade disponivel']))
    );
    const closingPrice = Math.abs(
      parseBrNumber(getColumnValue(row, ['preco de fechamento', 'preco unitario', 'preco', 'cotacao']))
    );
    const rawUpdatedValue = Math.abs(
      parseBrNumber(getColumnValue(row, ['valor atualizado', 'valor liquido', 'valor bruto', 'valor']))
    );
    const rawGrossValue = Math.abs(
      parseBrNumber(getColumnValue(row, ['valor bruto', 'valor atualizado']))
    );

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
    const maturityDate =
      parseExcelDate(getColumnValue(row, ['vencimento', 'data de vencimento'])) ?? undefined;
    const rateRaw = String(
      getColumnValue(row, ['indexador', 'taxa', 'remuneracao']) ?? ''
    ).trim();

    // Extract clean name (after hyphen if present)
    const nameParts = rawProduct.split(/\s*-\s*/);
    const cleanName =
      nameParts.length > 1 ? nameParts.slice(1).join(' - ').trim() : rawProduct;

    parsed.push({
      ticker,
      name: cleanName || ticker,
      assetClass,
      brokerName,
      quantity: effectiveQty,
      currentPrice,
      grossValue,
      netValue,
      maturityDate,
      rateLabel: rateRaw || undefined,
    });
  }

  return parsed;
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

  // Merge positions by normalized ticker
  const positionMap = new Map<string, B3Position>();
  for (const pos of existingPositions) {
    positionMap.set(pos.ticker.toUpperCase(), { ...pos });
  }

  let positionsUpdated = 0;
  const warnings: string[] = [];

  // A position report lists everything held in each class it has. A class that is not in
  // the file says nothing, and positions from Pluggy follow their own sync.
  const reportedTickers = new Set(parsedPositions.map((row) => row.ticker.toUpperCase()));
  const reportedClasses = new Set(
    parsedPositions.flatMap((row) => [
      row.assetClass,
      positionMap.get(row.ticker.toUpperCase())?.assetClass ?? row.assetClass,
    ])
  );
  const sold = existingPositions.filter(
    (pos) =>
      !pos.itemId &&
      !pos.pluggyInvestmentId &&
      reportedClasses.has(pos.assetClass) &&
      !reportedTickers.has(pos.ticker.toUpperCase())
  );
  for (const pos of sold) positionMap.delete(pos.ticker.toUpperCase());
  if (sold.length > 0) {
    warnings.push(
      `${sold.map((p) => p.ticker).join(', ')}: fora do relatório de posição, então ${sold.length === 1 ? 'saiu' : 'saíram'} da carteira.`
    );
  }

  for (const row of parsedPositions) {
    const key = row.ticker.toUpperCase();
    const existing = positionMap.get(key);
    if (existing) {
      positionMap.set(key, {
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
        valuationDate: today,
      });
    } else {
      positionMap.set(key, {
        id: `pos-b3-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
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
        valuationDate: today,
      });
    }
    positionsUpdated += 1;
  }

  // Compute weighted average prices from movements/negociacao
  const avgPrices = computeWeightedAveragePrices(parsedMovements);
  let averagePricesUpdated = 0;
  const partial: string[] = [];
  const knowsHoldings =
    sawPosition || existingPositions.some((p) => p.itemId || p.pluggyInvestmentId);

  for (const [ticker, data] of avgPrices.entries()) {
    const key = ticker.toUpperCase();
    const existing = positionMap.get(key);
    if (existing) {
      // Purchases before the period of the file are missing: its average is of another lot
      if (Math.abs(data.quantity - existing.quantity) > 1e-6) {
        partial.push(existing.ticker);
        continue;
      }
      if (existing.averagePrice !== data.averagePrice) {
        positionMap.set(key, {
          ...existing,
          averagePrice: data.averagePrice,
        });
      }
      averagePricesUpdated += 1;
    } else if (data.quantity > 0 && !knowsHoldings) {
      const assetClass = inferAssetClassFromSheetAndTicker('', ticker, data.product);
      const val = round2(data.quantity * data.averagePrice);
      positionMap.set(key, {
        id: `pos-b3-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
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
  const existingDivKeys = new Set<string>(
    existingDividends.map(
      (d) =>
        `${d.ticker.toUpperCase()}|${d.paymentDate}|${d.eventType}|${round2(d.netAmount).toFixed(2)}`
    )
  );

  const nextDividends: B3DividendEvent[] = [...existingDividends];
  let dividendsAdded = 0;

  for (const row of parsedMovements) {
    const eventType = classifyDividendEvent(row.movementType);
    if (!eventType) continue;

    const netAmount = round2(row.totalValue);
    if (netAmount <= 0) continue;

    const dedupKey = `${row.ticker.toUpperCase()}|${row.date}|${eventType}|${netAmount.toFixed(2)}`;
    if (existingDivKeys.has(dedupKey)) continue;

    const isProvisioned =
      row.date > today ||
      normalizeHeader(row.movementType).includes('provisionad') ||
      normalizeHeader(row.movementType).includes('a receber');

    existingDivKeys.add(dedupKey);
    dividendsAdded += 1;
    nextDividends.push({
      id: `div-b3-${Date.now()}-${dividendsAdded}`,
      ticker: row.ticker.toUpperCase(),
      eventType,
      paymentDate: row.date,
      netAmount,
      reinvested: false,
      status: isProvisioned ? 'PROVISIONED' : 'PAID',
    });
  }

  nextDividends.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  return {
    reportType,
    nextPositions: Array.from(positionMap.values()),
    nextDividends,
    positionsUpdated,
    averagePricesUpdated,
    dividendsAdded,
    warnings,
  };
}
