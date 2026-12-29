import { PluggyClient } from 'pluggy-sdk';
import type {
  Account as PluggyAccount,
  CreditCardBills,
  Investment as PluggyInvestment,
  Item as PluggyItem,
  Loan as PluggyLoan,
  Transaction as PluggyTransaction,
} from 'pluggy-sdk';
import type {
  AccountReserve,
  B3AssetClass,
  B3DividendEvent,
  B3Position,
  BankCardBill,
  BudgetBucket,
  ClassificationRule,
  DebtContract,
  FinancialAccount,
  FinanceState,
  ForeignValue,
  PluggyItemConnection,
  Tag,
  Transaction,
} from '../src/domain/types.ts';
import { applyRulesToTransactions } from '../src/domain/rulesEngine.ts';
import { findMatchingMerchantMemory, hasNoPayee } from '../src/domain/merchantNormalizer.ts';
import { getInvoiceMonthForDate, isReportableTransaction, round2 } from '../src/domain/calculations.ts';
import { todayIso } from '../src/domain/localDate.ts';
import { getSecret } from './db.ts';
import { recomputeReserves, syncCofrinhos, UNNAMED_RESERVE } from './cofrinhos.ts';
import {
  CANCELLATION_RE,
  CARD_BILL_RE,
  COFRINHO_RE,
  FGTS_RE,
  SALARY_RE,
  SWEEP_RE,
  dateDiffDays,
  findPossibleThirteenths,
  isOwnBankAccount,
  isUserSet,
  isUserSpending,
  bankText,
  findOrphanTransferHalves,
  linkPairs,
  matchCardBills,
  normText,
  pairOwnTransfers,
  releaseBrokenPairs,
} from '../src/domain/ownTransfers.ts';
import { extractTicker } from './b3XlsxParser.ts';
import {
  describeDoubtfulBond,
  findSameHolding,
  isFromSheet,
  isSameBroker,
  isSameGroup,
  isSameQuantity,
  isSameTicker,
  matchBonds,
} from './holdings.ts';
import { fetchOfficialRates, type OfficialRate, type OfficialRates } from './quotesService.ts';
import { isStockUnit } from './units.ts';

const FALLBACK_INSTITUTION = 'Instituição';

/** Names that say nothing about which institution it is. */
function isPlaceholderInstitution(name?: string | null): boolean {
  const norm = normText(name ?? '');
  return (
    norm === '' ||
    norm === 'meupluggy' ||
    norm === 'instituicao' ||
    /^(conta|cartao|poupanca|corrente|checking|savings)(\s+(conta|corrente|poupanca|digital|pagamento|de|credito|investimento|integrada|account))*$/.test(
      norm
    )
  );
}

export function resolveCleanInstitutionName(rawInstitution?: string | null, rawAccountName?: string | null): string {
  const acc = String(rawAccountName ?? '')
    .replace(/\s*\(conta\s+pr[eé]-paga\)\s*/i, '')
    .trim();
  const inst = String(rawInstitution ?? '').trim();
  const combined = normText(`${acc} ${inst}`);

  if (combined.includes('mercado pago') || combined.includes('mercadopago')) {
    return 'Mercado Pago';
  }
  // Its legal name also says XP
  if (/\bclear\b/.test(combined)) {
    return 'Clear';
  }
  if (/\brico\b/.test(combined)) {
    return 'Rico';
  }
  if (/\bxp\b/.test(combined)) {
    return 'XP';
  }
  if (/\bcaixa\b/.test(combined)) {
    return 'Caixa';
  }
  if (!isPlaceholderInstitution(inst)) return inst;
  if (!isPlaceholderInstitution(acc)) return acc;
  return inst || FALLBACK_INSTITUTION;
}

/** Brokers of the XP group write the same statement. */
const isXpStatement = (institutionName?: string) => ['Rico', 'XP', 'Clear'].includes(institutionName ?? '');

/** A connection is named after its accounts; an account with a generic name follows its siblings. */
function cleanInstitutionNames(
  accounts: FinancialAccount[],
  connections: PluggyItemConnection[]
): { accounts: FinancialAccount[]; connections: PluggyItemConnection[] } {
  const cleaned = accounts.map((acc) => ({
    ...acc,
    institutionName: resolveCleanInstitutionName(acc.institutionName, acc.name),
    name: resolveCleanAccountName(acc.name, acc.type === 'CREDIT_CARD'),
  }));
  const known = (itemId: string) => [
    ...new Set(
      cleaned
        .filter((a) => a.itemId === itemId && !isPlaceholderInstitution(a.institutionName))
        .map((a) => a.institutionName)
    ),
  ];

  return {
    accounts: cleaned.map((acc) => {
      if (!isPlaceholderInstitution(acc.institutionName)) return acc;
      const siblings = known(acc.itemId);
      return siblings.length === 1 ? { ...acc, institutionName: siblings[0] } : acc;
    }),
    connections: connections.map((conn) => {
      const names = known(conn.id);
      const institutionName =
        ['Mercado Pago', 'Rico', 'XP'].find((n) => names.includes(n)) ??
        names[0] ??
        resolveCleanInstitutionName(conn.institutionName);
      const category =
        institutionName === 'Rico' || institutionName === 'XP'
          ? names.length > 0
            ? ('BROKERAGE' as const)
            : conn.category
          : institutionName === 'Caixa'
            ? ('BANK' as const)
            : conn.category;
      return { ...conn, institutionName, category };
    }),
  };
}

export function resolveCleanAccountName(rawName?: string | null, isCard?: boolean): string {
  const cleaned = String(rawName ?? '')
    .replace(/\s*\(conta\s+pr[eé]-paga\)\s*/i, '')
    .trim();
  const lower = cleaned.toLowerCase();
  if (lower === 'xp' || lower.startsWith('xp ')) {
    return 'XP';
  }
  if (lower.includes('mercado pago')) {
    return isCard ? 'Cartão Mercado Pago' : 'Mercado Pago';
  }
  if (/^caixa(\s+economica(\s+federal)?)?$/.test(normText(cleaned))) {
    return isCard ? 'Cartão Caixa' : 'Caixa';
  }
  return cleaned || (isCard ? 'Cartão de Crédito' : 'Conta');
}

export interface PluggyStatus {
  pluggyConfigured: boolean;
  sandbox: boolean;
}

export interface MappedItemBundle {
  connection: PluggyItemConnection;
  accounts: FinancialAccount[];
  transactions: Transaction[];
  investments: B3Position[];
  /** The list has everything the institution holds, so what is missing was sold. */
  investmentsComplete?: boolean;
  /** Reported and left out: sold, or without a rate to turn it into reais. */
  leftOutInvestmentIds?: ReadonlySet<string>;
  /** Positions of the spreadsheet that this connection reports too. */
  repeatedPositionIds?: ReadonlySet<string>;
  debts: DebtContract[];
  detectedDividends: B3DividendEvent[];
  syncedAt: string;
  /** UTC day of each transaction by Pluggy id, to recognise dates stored by older versions. */
  utcDays?: Map<string, string>;
}

export interface MergeItemResult {
  nextState: FinanceState;
  addedTransactions: Transaction[];
  classifiedCount: number;
  updatedPositionsCount: number;
  dividendsAdded: number;
  syncedAt: string;
  warnings: string[];
}

const BROKERAGE_NAME_PATTERNS = [
  'rico',
  'xp',
  'btg',
  'clear',
  'nuinvest',
  'easynvest',
  'genial',
  'agora',
  'toro',
  'orama',
  'avenue',
  'nomad',
  'modal',
  'corretora',
  'b3',
];

let cachedClient: PluggyClient | null = null;
let cachedCredKey = '';

export function getPluggyStatus(): PluggyStatus {
  const clientId = getSecret('PLUGGY_CLIENT_ID');
  const clientSecret = getSecret('PLUGGY_CLIENT_SECRET');
  const sandbox = String(process.env.PLUGGY_SANDBOX ?? 'false').toLowerCase() === 'true';
  return {
    pluggyConfigured: Boolean(clientId && clientSecret),
    sandbox,
  };
}

let testClient: PluggyClient | null = null;

/** Test seam: lets the suites simulate Pluggy failures without network or credentials. */
export function setPluggyClientForTests(client: unknown): void {
  testClient = client as PluggyClient | null;
}

function getPluggyClient(): PluggyClient {
  if (testClient) return testClient;
  const clientId = getSecret('PLUGGY_CLIENT_ID');
  const clientSecret = getSecret('PLUGGY_CLIENT_SECRET');

  if (!clientId || !clientSecret) {
    const err = new Error(
      'Credenciais da Pluggy não configuradas. Preencha PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no arquivo .env.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const key = `${clientId}:${clientSecret}`;
  if (!cachedClient || cachedCredKey !== key) {
    cachedClient = new PluggyClient({ clientId, clientSecret });
    cachedCredKey = key;
  }
  return cachedClient;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toIsoDate(value: Date | string | null | undefined): string {
  if (!value) return todayIso();
  const str = value instanceof Date ? '' : String(value);
  // Without a time zone there is only a calendar day
  if (/^\d{4}-\d{2}-\d{2}(T[\d:.]*)?$/.test(str)) return str.slice(0, 10);
  const parsed = value instanceof Date ? value : new Date(str);
  if (Number.isNaN(parsed.getTime())) return todayIso();
  // Exact midnight UTC is how a day without a time travels as a timestamp
  return parsed.getTime() % 86_400_000 === 0 ? parsed.toISOString().slice(0, 10) : todayIso(parsed);
}

/** The UTC day, which is what versions before Fase 1 stored. */
function toUtcDay(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString().slice(0, 10);
}

function normalizeColor(hex?: string | null): string {
  if (!hex) return '#3B82F6';
  const trimmed = hex.trim();
  if (!trimmed) return '#3B82F6';
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

function maskAccountNumber(num?: string | null): string {
  if (!num) return '•••• 0000';
  const digits = num.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `•••• ${digits.slice(-4)}`;
  }
  return `•••• ${num.slice(-4)}`;
}

function inferConnectionCategory(item: PluggyItem): PluggyItemConnection['category'] {
  const connectorType = String(item.connector?.type ?? '').toUpperCase();
  const nameLower = String(item.connector?.name ?? '').toLowerCase();

  if (connectorType === 'INVESTMENT') return 'BROKERAGE';
  if (BROKERAGE_NAME_PATTERNS.some((p) => nameLower.includes(p))) {
    return 'BROKERAGE';
  }
  return 'BANK';
}

/** "MeuPluggy": it reads the banks by itself every 24 hours and refuses update requests. */
const MEU_PLUGGY_CONNECTOR_ID = 200;

export function mapPluggyItemToConnection(
  item: PluggyItem,
  syncedAt = new Date().toISOString()
): PluggyItemConnection {
  let status: PluggyItemConnection['status'] = 'UPDATED';
  if (item.status === 'UPDATING' || item.status === 'MERGING') {
    status = 'UPDATING';
  } else if (
    item.status === 'LOGIN_ERROR' ||
    item.status === 'WAITING_USER_INPUT' ||
    item.status === 'WAITING_USER_ACTION' ||
    item.status === 'OUTDATED'
  ) {
    status = 'LOGIN_ERROR';
  }

  return {
    id: item.id,
    connectorId: item.connector?.id ?? 0,
    institutionName: item.connector?.name ?? 'Instituição',
    category: inferConnectionCategory(item),
    status,
    lastSyncedAt: item.lastUpdatedAt
      ? new Date(item.lastUpdatedAt).toISOString()
      : syncedAt,
    nextSyncAt: item.nextAutoSyncAt ? new Date(item.nextAutoSyncAt).toISOString() : undefined,
    brandColor: normalizeColor(item.connector?.primaryColor),
  };
}

function mapCardNetwork(brand?: string | null): FinancialAccount['network'] {
  const upper = String(brand ?? '').toUpperCase();
  if (upper.includes('VISA')) return 'VISA';
  if (upper.includes('MASTER')) return 'MASTERCARD';
  if (upper.includes('ELO')) return 'ELO';
  return undefined;
}

/** Reais for one unit of a currency. Null when there is no official rate. */
type RateOf = (currency?: string | null) => OfficialRate | null;
const isReais = (currency?: string | null) => !currency || currency === 'BRL';
const REAIS: OfficialRate = { date: '', rate: 1 };
const onlyReais: RateOf = (currency) => (isReais(currency) ? REAIS : null);

function describeForeign(amount: number, currency: string | null | undefined, rate: OfficialRate | null): { foreign?: ForeignValue } {
  return isReais(currency) || !rate
    ? {}
    : { foreign: { currencyCode: currency!, amount, rate: rate.rate, rateDate: rate.date } };
}

/** Reserves one by one, or undefined when the institution does not name any of them. */
function mapReserves(acc: PluggyAccount, rateOf: RateOf): AccountReserve[] | undefined {
  const reported = acc.bankData?.reservedBalances ?? [];
  if (!reported.some((rb) => rb.name?.trim())) return undefined;
  const byId = new Map<string, AccountReserve>();
  for (const rb of reported) {
    const name = rb.name?.trim() || UNNAMED_RESERVE;
    const id = rb.identification || name;
    const amount = sumReserve(rb.availableAmounts, acc, rateOf);
    byId.set(id, { id, name, amount: round2((byId.get(id)?.amount ?? 0) + amount) });
  }
  return [...byId.values()];
}

function sumReserve(
  amounts: { amount: number; currencyCode?: string }[] | null | undefined,
  acc: PluggyAccount,
  rateOf: RateOf
): number {
  return (amounts ?? []).reduce(
    (sum, amt) => sum + (amt.amount ?? 0) * (rateOf(amt.currencyCode ?? acc.currencyCode)?.rate ?? 0),
    0
  );
}

/** Without a rate for its currency the balance is zero: it is not worth the same number in reais. */
export function mapPluggyAccount(
  acc: PluggyAccount,
  item: PluggyItem,
  syncedAt: string,
  existing?: FinancialAccount,
  rateOf: RateOf = onlyReais
): FinancialAccount {
  const isCard = acc.type === 'CREDIT' || acc.subtype === 'CREDIT_CARD';
  const type: FinancialAccount['type'] = isCard
    ? 'CREDIT_CARD'
    : acc.subtype === 'SAVINGS_ACCOUNT'
      ? 'SAVINGS'
      : 'CHECKING';

  const rate = rateOf(acc.currencyCode);
  const reserves = mapReserves(acc, rateOf);
  const reservesBalance = sumReserve(
    (acc.bankData?.reservedBalances ?? []).flatMap((rb) => rb.availableAmounts ?? []),
    acc,
    rateOf
  );
  const creditLimit = acc.creditData?.creditLimit;
  const reservesCount = acc.bankData?.reservedBalances?.length ?? 0;

  const closeDate = acc.creditData?.balanceCloseDate
    ? new Date(acc.creditData.balanceCloseDate)
    : null;
  const dueDate = acc.creditData?.balanceDueDate
    ? new Date(acc.creditData.balanceDueDate)
    : null;

  const rawName = acc.marketingName || acc.name || existing?.name || 'Conta';
  const institutionName = resolveCleanInstitutionName(
    item.connector?.name ?? existing?.institutionName,
    rawName
  );
  const displayName = resolveCleanAccountName(rawName, isCard);
  const ownerName = acc.owner?.trim() || existing?.ownerName;
  // Days the user typed in. The bank's due day already comes moved to a business day.
  const keepsDays = existing?.cardDaysSource === 'USER';

  return {
    id: existing?.id ?? `acc-plg-${acc.id}`,
    itemId: item.id,
    pluggyAccountId: acc.id,
    institutionName,
    name: displayName,
    type,
    maskedNumber: maskAccountNumber(acc.number),
    availableBalance: isCard ? 0 : round2((acc.balance ?? 0) * (rate?.rate ?? 0)),
    reservesBalance: round2(reservesBalance),
    reservesCount,
    ...(reserves ? { reserves } : {}),
    ...(ownerName ? { ownerName } : {}),
    creditLimit: isCard
      ? (rate && typeof creditLimit === 'number' ? creditLimit * rate.rate : existing?.creditLimit)
      : undefined,
    closingDay: isCard
      ? (!keepsDays && closeDate && !Number.isNaN(closeDate.getTime())
          ? closeDate.getUTCDate()
          : existing?.closingDay)
      : undefined,
    dueDay: isCard
      ? (!keepsDays && dueDate && !Number.isNaN(dueDate.getTime())
          ? dueDate.getUTCDate()
          : existing?.dueDay)
      : undefined,
    ...(isCard && keepsDays ? { cardDaysSource: 'USER' as const } : {}),
    ...(isCard && existing?.bankBills ? { bankBills: existing.bankBills } : {}),
    network: isCard
      ? mapCardNetwork(acc.creditData?.brand) ?? existing?.network
      : undefined,
    accentColor: normalizeColor(item.connector?.primaryColor),
    lastSyncedAt: syncedAt,
    ...describeForeign(acc.balance ?? 0, acc.currencyCode, rate),
  };
}

function resolveInvoiceMonth(
  tx: PluggyTransaction,
  account: FinancialAccount
): string | undefined {
  if (account.type !== 'CREDIT_CARD') return undefined;

  const forecast = tx.creditCardMetadata?.billForecastDate;
  if (forecast && /^\d{4}-\d{2}/.test(forecast)) {
    return forecast.slice(0, 7);
  }
  const postDate = tx.creditCardMetadata?.billPostDate;
  if (postDate && /^\d{4}-\d{2}/.test(postDate)) {
    return postDate.slice(0, 7);
  }

  return getInvoiceMonthForDate(toIsoDate(tx.date), account);
}

type BankFields = NonNullable<Transaction['pluggyOriginal']>;

/** Updates a known transaction with what the bank says now, keeping everything the user set. */
function refreshTransaction(
  current: Transaction,
  incoming: Transaction,
  utcDay: string | undefined
): Transaction {
  // Without a record of the previous answer, a difference may be a manual edit: keep it.
  const baseline = current.pluggyOriginal ?? incoming;
  const next: Transaction = { ...current };
  const isUntouched = (field: keyof BankFields) => current[field] === baseline[field];

  if (isUntouched('description')) next.description = incoming.description;
  if (isUntouched('amount')) next.amount = incoming.amount;
  if (isUntouched('type')) next.type = incoming.type;

  // Older versions stored the UTC day. The same instant read in local time is not a new date.
  const previousDay = current.pluggyOriginal?.date ?? current.date;
  const isSameInstant = previousDay === utcDay;
  if (!isSameInstant && isUntouched('date')) next.date = incoming.date;
  next.pluggyOriginal = {
    ...incoming.pluggyOriginal!,
    ...(isSameInstant ? { date: previousDay } : {}),
  };

  // Before `pluggyOriginal` existed nobody could edit the bill month, so it is the app's own.
  const isBillUntouched = current.pluggyOriginal ? isUntouched('invoiceMonth') : true;
  // A date changed by hand, or another account, no longer follows the original bill.
  const isDateUntouched = isSameInstant ? current.date === previousDay : isUntouched('date');
  if (
    incoming.invoiceMonth &&
    isBillUntouched &&
    isDateUntouched &&
    current.accountId === incoming.accountId
  ) {
    next.invoiceMonth = incoming.invoiceMonth;
  }
  if (incoming.foreign) next.foreign = incoming.foreign;
  else delete next.foreign;
  if (incoming.installment) next.installment = incoming.installment;
  if (incoming.bankCategory) next.bankCategory = incoming.bankCategory;
  if (incoming.bankPayee) next.bankPayee = incoming.bankPayee;
  return next.type === current.type ? next : withCoherentType(next);
}

/** After a type change: INCOME has no bucket, and the cash-flow category follows the type. */
export function withCoherentType<T extends Transaction>(tx: T): T {
  if (tx.isInternalTransfer) return { ...tx, bucketId: null, cashFlowCategory: 'INTERNAL' };
  return {
    ...tx,
    bucketId: tx.type === 'EXPENSE' ? tx.bucketId : null,
    cashFlowCategory: tx.type === 'EXPENSE' ? 'CONSUMPTION' : undefined,
  };
}

const rawAmountOf = (tx: PluggyTransaction) => tx.amountInAccountCurrency ?? tx.amount;

/** `amount` is in the currency of the transaction, which may not be the one of the account. */
const rawCurrencyOf = (tx: PluggyTransaction, accountCurrency?: string) =>
  (tx.amountInAccountCurrency ?? null) === null ? (tx.currencyCode ?? accountCurrency) : accountCurrency;

/** `rate` is the official one of its day, for an amount that is not in reais. */
export function mapPluggyTransaction(
  tx: PluggyTransaction,
  account: FinancialAccount,
  rate?: { currencyCode: string } & OfficialRate
): Transaction {
  const date = toIsoDate(tx.date);
  const rawAmount = rawAmountOf(tx);
  const amount = round2(Math.abs(rawAmount) * (rate?.rate ?? 1));

  // Pluggy uses DEBIT for money out / card charges and CREDIT for money in / refunds
  let type: Transaction['type'] = tx.type === 'CREDIT' ? 'INCOME' : 'EXPENSE';
  if (!tx.type) {
    type = rawAmount < 0 ? 'EXPENSE' : 'INCOME';
  }

  const description = (tx.description || tx.descriptionRaw || 'Transação').trim();

  const meta = tx.creditCardMetadata;
  const installment =
    meta?.installmentNumber && meta?.totalInstallments && meta.totalInstallments > 1
      ? {
          current: meta.installmentNumber,
          total: meta.totalInstallments,
          groupId: meta.billId || `inst-${account.id}-${description.slice(0, 20)}`,
        }
      : undefined;

  const invoiceMonth = resolveInvoiceMonth(tx, account);
  const payee = type === 'EXPENSE' && hasNoPayee(description) ? tx.paymentData?.receiver?.name?.trim() : undefined;

  return {
    id: `tx-plg-${tx.id}`,
    pluggyTransactionId: tx.id,
    accountId: account.id,
    description,
    amount,
    type,
    date,
    invoiceMonth,
    bucketId: null,
    tagIds: [],
    installment,
    ...(tx.categoryId ? { bankCategory: tx.categoryId } : {}),
    ...(payee ? { bankPayee: payee } : {}),
    isInternalTransfer: false,
    isHiddenFromReports: false,
    cashFlowCategory: type === 'EXPENSE' ? 'CONSUMPTION' : undefined,
    pluggyOriginal: { description, amount, type, date, invoiceMonth },
    ...describeForeign(Math.abs(rawAmount), rate?.currencyCode, rate ?? null),
  };
}

function mapInvestmentAssetClass(inv: PluggyInvestment, ticker: string): B3AssetClass {
  const type = String(inv.type ?? '').toUpperCase();
  const subtype = String(inv.subtype ?? '').toUpperCase();
  const nameUpper = String(inv.name ?? '').toUpperCase();
  const tickerUpper = ticker.toUpperCase();

  if (isStockUnit(ticker, nameUpper)) {
    return 'ACAO';
  }
  // What the institution says comes first; the name only fills what it does not say
  if (subtype === 'REAL_ESTATE_FUND') return 'FII';
  if (type === 'ETF' || subtype === 'ETF' || subtype === 'ETF_FUND') return 'ETF';
  if (subtype === 'BDR') return 'BDR';
  if (
    type === 'FIXED_INCOME' ||
    [
      'TREASURY',
      'LCI',
      'LCA',
      'CDB',
      'CRI',
      'CRA',
      'CORPORATE_DEBT',
      'LC',
      'DEBENTURES',
      'FIXED_INCOME_FUND',
    ].includes(subtype)
  ) {
    return 'RENDA_FIXA';
  }
  if (/\bFIIS?\b/.test(nameUpper)) return 'FII';
  if (/\bETFS?\b/.test(nameUpper)) return 'ETF';
  if (type === 'EQUITY' || subtype === 'STOCK') return ticker.endsWith('11') ? 'FII' : 'ACAO';

  return 'RENDA_FIXA';
}

function buildRateLabel(inv: PluggyInvestment): string | undefined {
  const parts: string[] = [];
  if (inv.rateType && inv.rate !== null && inv.rate !== undefined) {
    if (inv.rateType.toUpperCase() === 'CDI') {
      parts.push(`${inv.rate}% CDI`);
    } else if (inv.fixedAnnualRate !== null && inv.fixedAnnualRate !== undefined) {
      parts.push(`${inv.rateType} + ${inv.fixedAnnualRate}% a.a.`);
    } else {
      parts.push(`${inv.rateType} ${inv.rate}%`);
    }
  } else if (inv.fixedAnnualRate !== null && inv.fixedAnnualRate !== undefined) {
    parts.push(`${inv.fixedAnnualRate}% a.a.`);
  }
  if (inv.taxExempt) {
    parts.push('Isento IR');
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function mapPluggyInvestment(
  inv: PluggyInvestment,
  brokerName: string,
  existingPositions: B3Position[],
  rateOf: RateOf = onlyReais
): B3Position | null {
  const balance = inv.balance ?? 0;
  if (inv.status === 'TOTAL_WITHDRAWAL' ? balance <= 0 : inv.quantity === 0 && balance === 0) {
    return null;
  }
  const rate = rateOf(inv.currencyCode);
  if (!rate) return null;
  const isForeign = !isReais(inv.currencyCode);
  const inReais = (value: number) => round2(value * rate.rate);

  const rawCode = inv.code || inv.name || inv.id;
  const ticker = extractTicker(rawCode) || rawCode.slice(0, 40);
  const assetClass = mapInvestmentAssetClass(inv, ticker);

  const institution =
    [inv.institution?.name, brokerName].find((name) => !isPlaceholderInstitution(name)) ?? brokerName;
  // A sold position is something owed: it takes from the portfolio
  const sign = (inv.quantity ?? 0) < 0 || (inv.balance ?? inv.amount ?? 0) < 0 ? -1 : 1;
  const reported = Math.abs(inv.quantity ?? 0);
  const maturityDate = inv.dueDate ? toIsoDate(inv.dueDate) : undefined;
  const existing =
    existingPositions.find((p) => p.pluggyInvestmentId === inv.id) ??
    findSameHolding(existingPositions, { ticker, assetClass, brokerName: institution, quantity: sign * reported, maturityDate });

  const units = reported > 0 ? reported : assetClass === 'RENDA_FIXA' ? 1 : Math.abs(existing?.quantity ?? 1);
  const quantity = sign * units;

  const netValue = sign * Math.abs(inReais(inv.balance ?? inv.amount ?? 0));
  const grossValue = sign * Math.abs(inReais(inv.amount ?? inv.balance ?? 0));
  const currentPrice =
    inv.value !== null && inv.value !== undefined && inv.value !== 0
      ? Math.abs(inReais(inv.value))
      : units > 0
        ? round2(Math.abs(netValue) / units)
        : 0;

  // Preserve existing averagePrice (e.g. from B3 XLSX or manual edit) when already set
  let averagePrice = !isForeign || existing?.foreign ? (existing?.averagePrice ?? 0) : 0;
  // Unknown stays zero: a quote is not what was paid, nor is today's rate the one of the purchase
  if (averagePrice <= 0 && !isForeign && inv.amountOriginal && units > 0) {
    averagePrice = round2(Math.abs(inv.amountOriginal) / units);
  }

  const accumulatedFixedYield =
    assetClass === 'RENDA_FIXA'
      ? round2(
          inv.amountProfit !== null && inv.amountProfit !== undefined
            ? inv.amountProfit * rate.rate
            : inv.amountOriginal !== null && inv.amountOriginal !== undefined
              ? netValue - inv.amountOriginal * rate.rate
              : (existing?.accumulatedFixedYield ?? 0)
        )
      : undefined;

  return {
    id: existing?.id ?? `pos-plg-${inv.id}`,
    pluggyInvestmentId: inv.id,
    ticker,
    name: inv.name || existing?.name || ticker,
    assetClass,
    brokerName: resolveCleanInstitutionName(
      [inv.institution?.name, brokerName, existing?.brokerName].find(
        (name) => !isPlaceholderInstitution(name)
      ) ?? brokerName
    ),
    quantity,
    averagePrice,
    currentPrice,
    grossValue,
    netValue,
    accumulatedFixedYield,
    maturityDate: maturityDate ?? existing?.maturityDate,
    rateLabel: buildRateLabel(inv) ?? existing?.rateLabel,
    ...(assetClass === 'RENDA_FIXA' && inv.isin ? { isin: inv.isin } : {}),
    ...(assetClass === 'RENDA_FIXA' && inv.issuer ? { issuer: inv.issuer } : {}),
    valuationDate: toIsoDate(inv.date),
    ...describeForeign(inv.balance ?? inv.amount ?? 0, inv.currencyCode, rate),
  };
}

export function mapPluggyLoan(
  loan: PluggyLoan,
  institutionName: string,
  existing?: DebtContract
): DebtContract {
  const originalAmount = round2(loan.contractAmount ?? existing?.originalAmount ?? 0);
  const remainingBalance = round2(
    loan.payments?.contractOutstandingBalance ?? existing?.remainingBalance ?? originalAmount
  );
  const totalInstallments =
    loan.installments?.totalNumberOfInstallments ?? existing?.totalInstallments ?? 12;
  const paidInstallments =
    loan.installments?.paidInstallments ?? existing?.paidInstallments ?? 0;
  const remainingInstallments = Math.max(1, totalInstallments - paidInstallments);
  const monthlyInstallment =
    existing?.monthlyInstallment ??
    round2(remainingBalance > 0 ? remainingBalance / remainingInstallments : 0);

  let interestRateMonthly = existing?.interestRateMonthly ?? 0;
  const firstRate = loan.interestRates?.[0];
  if (firstRate?.preFixedRate) {
    const ratePct = firstRate.preFixedRate * 100;
    interestRateMonthly =
      firstRate.taxPeriodicity === 'YEARLY'
        ? round2((Math.pow(1 + firstRate.preFixedRate, 1 / 12) - 1) * 100)
        : round2(ratePct);
  } else if (loan.CET) {
    interestRateMonthly = round2((Math.pow(1 + loan.CET, 1 / 12) - 1) * 100);
  }

  let category: DebtContract['category'] = 'OTHER';
  const kindUpper = String(loan.kind ?? '').toUpperCase();
  const prodUpper = String(loan.productName ?? '').toUpperCase();
  if (prodUpper.includes('IMOB') || prodUpper.includes('HABITAC')) {
    category = 'REAL_ESTATE';
  } else if (prodUpper.includes('CONSIG')) {
    category = 'CONSIGNED';
  } else if (kindUpper === 'FINANCING') {
    category = 'FINANCING';
  } else if (kindUpper === 'LOAN') {
    category = 'PERSONAL_LOAN';
  }

  return {
    id: existing?.id ?? `debt-plg-${loan.id}`,
    pluggyLoanId: loan.id,
    institutionName: institutionName || existing?.institutionName || 'Instituição',
    name: loan.productName || existing?.name || 'Contrato de Crédito',
    category,
    originalAmount,
    remainingBalance,
    monthlyInstallment,
    interestRateMonthly,
    totalInstallments,
    paidInstallments,
    startDate: toIsoDate(loan.contractDate),
    nextDueDate: toIsoDate(loan.dueDate || loan.firstInstallmentDueDate),
    status: remainingBalance <= 0 ? 'PAID_OFF' : 'ACTIVE',
    notes: existing?.notes,
  };
}

export function detectDividendsFromTransactions(
  transactions: Transaction[],
  existingDividends: B3DividendEvent[]
): B3DividendEvent[] {
  const existingKeys = new Set(
    existingDividends.map(
      (d) =>
        `${d.ticker.toUpperCase()}|${d.paymentDate}|${d.eventType}|${round2(d.netAmount).toFixed(2)}`
    )
  );

  const existingIds = new Set(existingDividends.map((d) => d.id));
  const detected: B3DividendEvent[] = [];

  for (const tx of transactions) {
    if (tx.type !== 'INCOME' || tx.amount <= 0) continue;

    const norm = tx.description
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    let eventType: B3DividendEvent['eventType'] | null = null;
    if (
      norm.includes('jcp') ||
      norm.includes('jscp') ||
      norm.includes('juros sobre capital') ||
      norm.includes('juros s/ capital')
    ) {
      eventType = 'JCP';
    } else if (norm.includes('dividendo') || /\bdiv\.?\b/.test(norm)) {
      eventType = 'DIVIDENDO';
    } else if (
      norm.includes('rendimento') ||
      norm.includes('rend. fii') ||
      norm.includes('provento')
    ) {
      eventType = 'RENDIMENTO_FII';
    }

    if (!eventType) continue;

    const tickerMatch = tx.description.toUpperCase().match(/\b([A-Z]{4}\d{1,2})\b/);
    if (!tickerMatch) continue;
    const ticker = tickerMatch[1];

    const amount = round2(tx.amount);
    const dedupKey = `${ticker}|${tx.date}|${eventType}|${amount.toFixed(2)}`;
    const id = `div-plg-${tx.pluggyTransactionId ?? tx.id}`;
    if (existingKeys.has(dedupKey) || existingIds.has(id)) continue;

    existingKeys.add(dedupKey);
    detected.push({
      id,
      ticker,
      eventType,
      paymentDate: tx.date,
      netAmount: amount,
      reinvested: false,
      status: tx.date > todayIso() ? 'PROVISIONED' : 'PAID',
    });
  }

  return detected;
}

/**
 * XP answers for Rico too, so one portfolio may be connected under both names. Only the very same
 * list says so: one asset in common may be at two brokers. Returns the broker name by item.
 */
function findTwinConnections(positions: B3Position[], bundle: MappedItemBundle): Map<string, string> {
  const twins = new Map<string, string>();
  const items = new Set(positions.flatMap((p) => (p.itemId && p.itemId !== bundle.connection.id ? [p.itemId] : [])));
  for (const itemId of items) {
    const left = positions.filter((p) => p.itemId === itemId);
    const name = left[0].brokerName;
    const isTwin =
      left.length === bundle.investments.length &&
      bundle.investments.every((inv) => {
        const at = left.findIndex(
          (p) =>
            isSameTicker(p.ticker, inv.ticker) &&
            isSameQuantity(p.quantity, inv.quantity) &&
            p.maturityDate === inv.maturityDate &&
            isSameGroup(p.brokerName, inv.brokerName) &&
            !isSameBroker(p.brokerName, inv.brokerName)
        );
        return at >= 0 && left.splice(at, 1).length > 0;
      });
    if (isTwin) twins.set(itemId, name);
  }
  return twins;
}

export function mergeMappedItemIntoState(
  currentState: FinanceState,
  bundle: MappedItemBundle
): MergeItemResult {
  // 1. Upsert connection
  const otherConnections = currentState.connections.filter(
    (c) => c.id !== bundle.connection.id
  );
  const nextConnections = [...otherConnections, bundle.connection];

  // 2. Upsert accounts for this item
  const incomingAccountIds = new Set(bundle.accounts.map((a) => a.id));
  const preservedAccounts = currentState.accounts.filter(
    (a) => a.itemId !== bundle.connection.id && !incomingAccountIds.has(a.id)
  );
  const nextAccounts = [...preservedAccounts, ...bundle.accounts];

  // 3. Deduplicate transactions by pluggyTransactionId
  const existingPluggyTxIds = new Set(
    currentState.transactions
      .map((t) => t.pluggyTransactionId)
      .filter((id): id is string => Boolean(id))
  );
  const incomingById = new Map(
    bundle.transactions.flatMap((t) => (t.pluggyTransactionId ? [[t.pluggyTransactionId, t]] : []))
  );
  // Split parts keep the amounts the user chose.
  const knownTransactions = currentState.transactions.map((tx) => {
    const incoming = tx.splitParentId ? undefined : incomingById.get(tx.pluggyTransactionId ?? '');
    return incoming
      ? refreshTransaction(tx, incoming, bundle.utcDays?.get(tx.pluggyTransactionId ?? ''))
      : tx;
  });

  const deletedByUser = new Set(currentState.deletedPluggyTransactionIds);
  let newTxs = bundle.transactions.filter(
    (t) =>
      !t.pluggyTransactionId ||
      !(existingPluggyTxIds.has(t.pluggyTransactionId) || deletedByUser.has(t.pluggyTransactionId))
  );

  let classifiedCount = 0;
  if (currentState.preferences.autoClassifyOnSync && newTxs.length > 0) {
    const evaluated = applyRulesAutomatically(newTxs, currentState.rules, currentState.buckets);
    newTxs = evaluated.transactions;
    classifiedCount = evaluated.updatedCount;
  }

  const nextTransactions = [...newTxs, ...knownTransactions].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
  );

  // 4. Upsert investments (preserving existing averagePrice already handled in mapPluggyInvestment)
  // The institution sent its whole list: what it no longer holds was sold or redeemed.
  const cameFromItem = bundle.investmentsComplete
    ? getItemOwnership(currentState, bundle.connection.id)
    : () => false;
  const stillHeld = new Set(bundle.investments.map((inv) => inv.pluggyInvestmentId));
  const replaced = new Set(bundle.investments.map((inv) => inv.id));
  const twins = findTwinConnections(currentState.b3Positions, bundle);
  const nextPositions = [
    ...currentState.b3Positions.filter((pos) => {
      if (replaced.has(pos.id) || bundle.repeatedPositionIds?.has(pos.id)) return false;
      if (isFromSheet(pos) || !pos.pluggyInvestmentId) return true;
      if (stillHeld.has(pos.pluggyInvestmentId) || bundle.leftOutInvestmentIds?.has(pos.pluggyInvestmentId)) return false;
      if (cameFromItem(pos, pos.pluggyInvestmentId, pos.brokerName)) return false;
      if (pos.itemId && twins.has(pos.itemId)) return false;
      // The same broker through another connection
      return !bundle.investments.some(
        (inv) => isSameTicker(inv.ticker, pos.ticker) && isSameBroker(inv.brokerName, pos.brokerName)
      );
    }),
    ...bundle.investments,
  ];

  // 5. Upsert loans / debts
  const debtByKey = new Map<string, DebtContract>();
  for (const debt of currentState.debts) {
    debtByKey.set(debt.pluggyLoanId || debt.id, debt);
  }
  for (const debt of bundle.debts) {
    debtByKey.set(debt.pluggyLoanId || debt.id, debt);
  }
  const nextDebts = Array.from(debtByKey.values());

  // 6. Merge detected dividend events
  const existingDivKeys = new Set(
    currentState.b3Dividends.map(
      (d) =>
        `${d.ticker.toUpperCase()}|${d.paymentDate}|${d.eventType}|${round2(d.netAmount).toFixed(2)}`
    )
  );
  const addedDividends = bundle.detectedDividends.filter((d) => {
    const k = `${d.ticker.toUpperCase()}|${d.paymentDate}|${d.eventType}|${round2(d.netAmount).toFixed(2)}`;
    if (existingDivKeys.has(k)) return false;
    existingDivKeys.add(k);
    return true;
  });

  const nextDividends = [...addedDividends, ...currentState.b3Dividends].sort((a, b) =>
    b.paymentDate.localeCompare(a.paymentDate)
  );

  const intermediateState: FinanceState = {
    ...currentState,
    connections: nextConnections,
    accounts: nextAccounts,
    transactions: nextTransactions,
    b3Positions: nextPositions,
    b3Dividends: nextDividends,
    debts: nextDebts,
  };

  const reclassified = reclassifyNoiseAndMemory(intermediateState);

  // Only accounts read in this sync carry current reserves.
  const freshAccounts = reclassified.nextState.accounts.filter(
    (a) => incomingAccountIds.has(a.id) && a.lastSyncedAt === bundle.syncedAt
  );
  const { cofrinhos, warnings } = syncCofrinhos(
    reclassified.nextState,
    currentState.accounts,
    freshAccounts,
    // The balance is from the bank's last update, which can be older than this sync
    todayIso(new Date(bundle.connection.lastSyncedAt))
  );
  const nextState: FinanceState = {
    ...reclassified.nextState,
    accounts: recomputeReserves(reclassified.nextState.accounts, cofrinhos),
    ...(cofrinhos ? { cofrinhos } : {}),
  };
  const addedIds = new Set(newTxs.map((t) => t.id));

  return {
    nextState,
    addedTransactions: nextState.transactions.filter((t) => addedIds.has(t.id)),
    classifiedCount: classifiedCount + reclassified.memoryClassifiedCount,
    updatedPositionsCount: bundle.investments.length,
    dividendsAdded: addedDividends.length,
    syncedAt: bundle.syncedAt,
    warnings: [
      ...warnings,
      ...[...twins.values()].map((name) => `${name} e ${bundle.connection.institutionName} mostram exatamente os mesmos investimentos. Eles foram contados uma vez.`),
    ],
  };
}

export interface ReclassifyNoiseResult {
  nextState: FinanceState;
  noiseFlaggedCount: number;
  memoryClassifiedCount: number;
  rulesClassifiedCount: number;
  /** Transfers between own accounts recognised on both sides. */
  ownTransferPairs: Array<{ outId: string; inId: string }>;
}

const TAG_FGTS: Tag = { id: 'tag-fgts', name: 'FGTS', color: '#E5BE5E', scope: 'INCOME' };
const TAG_THIRTEENTH: Tag = {
  id: 'tag-decimo-terceiro',
  name: '13º Salário',
  color: '#E5BE5E',
  scope: 'INCOME',
};

function findTag(tags: Tag[], id: string, ...names: string[]): Tag | undefined {
  return tags.find((t) => t.id === id) ?? tags.find((t) => names.includes(normText(t.name)));
}
const findFgtsTag = (tags: Tag[]) => findTag(tags, TAG_FGTS.id, 'fgts');
const findThirteenthTag = (tags: Tag[]) =>
  findTag(tags, TAG_THIRTEENTH.id, normText(TAG_THIRTEENTH.name), 'decimo terceiro');

/** Adds the FGTS and 13th salary tags when missing; an equivalent user tag is reused. */
export function ensureIncomeTags(tags: Tag[]): { tags: Tag[]; fgtsId: string; thirteenthId: string } {
  const fgts = findFgtsTag(tags);
  const thirteenth = findThirteenthTag(tags);
  return {
    tags: [...tags, ...(fgts ? [] : [TAG_FGTS]), ...(thirteenth ? [] : [TAG_THIRTEENTH])],
    fgtsId: (fgts ?? TAG_FGTS).id,
    thirteenthId: (thirteenth ?? TAG_THIRTEENTH).id,
  };
}

/** Puts back whatever the user set by hand after an automatic change. */
function keepUserFields(original: Transaction, next: Transaction): Transaction {
  const fields = original.userSetFields ?? [];
  if (fields.length === 0 || next === original) return next;
  const out: Transaction = { ...next };
  if (fields.includes('bucketId')) out.bucketId = original.bucketId;
  if (fields.includes('tagIds')) out.tagIds = original.tagIds;
  if (fields.includes('isInternalTransfer')) out.isInternalTransfer = original.isInternalTransfer;
  if (fields.includes('isHiddenFromReports')) out.isHiddenFromReports = original.isHiddenFromReports;
  // cashFlowCategory follows those choices, so it cannot contradict them.
  if (fields.some((f) => f !== 'tagIds')) out.cashFlowCategory = original.cashFlowCategory;
  if (out.isInternalTransfer) {
    out.cashFlowCategory = 'INTERNAL';
  } else if (out.cashFlowCategory === 'INTERNAL') {
    out.cashFlowCategory = out.type === 'EXPENSE' ? 'CONSUMPTION' : undefined;
  }
  return out;
}

/** Automatic path of the user's rules: only fills what is still uncategorised. */
function applyRulesAutomatically(
  transactions: Transaction[],
  rules: ClassificationRule[],
  buckets: BudgetBucket[]
): { transactions: Transaction[]; updatedCount: number } {
  let updatedCount = 0;
  const evaluated = applyRulesToTransactions(transactions, rules, buckets).transactions;
  const next = transactions.map((tx, i) => {
    const ruled = evaluated[i];
    if (ruled === tx || !isReportableTransaction(tx) || tx.review === 'POSSIBLE_13TH') return tx;
    const isUncategorised = tx.type === 'EXPENSE' ? !tx.bucketId : tx.tagIds.length === 0;
    const filled = keepUserFields(tx, {
      ...tx,
      bucketId: tx.type === 'EXPENSE' ? (tx.bucketId ?? ruled.bucketId) : null,
      tagIds: tx.tagIds.length > 0 ? tx.tagIds : ruled.tagIds,
      ...(isUncategorised
        ? {
            isInternalTransfer: ruled.isInternalTransfer,
            isHiddenFromReports: ruled.isHiddenFromReports,
            cashFlowCategory: ruled.isInternalTransfer ? 'INTERNAL' : ruled.cashFlowCategory,
          }
        : {}),
    });
    const changed =
      filled.bucketId !== tx.bucketId ||
      filled.tagIds !== tx.tagIds ||
      filled.isInternalTransfer !== tx.isInternalTransfer ||
      filled.isHiddenFromReports !== tx.isHiddenFromReports ||
      filled.cashFlowCategory !== tx.cashFlowCategory;
    if (!changed) return tx;
    updatedCount += 1;
    return filled;
  });
  return { transactions: next, updatedCount };
}

const BOND_RE = /\b(cdb|rdb|lci|lca|lcd|renda fixa|debentures?|tesouro direto)\b/;
const BOND_MOVE_RE = /\b(aplicacao|investimento|compra|resgate|vencimento|liquidacao)\b/;
const BOND_CATEGORY = '0302';

/**
 * Money put in, or back from, a CDB or another bond, at any bank. It has a term and rules to
 * leave, so it is an investment, unlike a cofrinho. The yield alone is not a movement of it.
 */
function isBondMove(tx: Transaction, normDesc: string): boolean {
  if (/\b(rendimentos?|juros|cupom)\b/.test(normDesc)) return false;
  return Boolean(tx.bankCategory?.startsWith(BOND_CATEGORY)) || (BOND_RE.test(normDesc) && BOND_MOVE_RE.test(normDesc));
}

/** Fixed rules for one transaction. Returns null when none applies. */
function applyFixedRule(
  tx: Transaction,
  acc: FinancialAccount | undefined,
  investTagId: string | null
): Transaction | null {
  const normDesc = normText(tx.description);
  const isRico = isXpStatement(acc?.institutionName);
  const isCard = acc?.type === 'CREDIT_CARD';
  const internal: Transaction = { ...tx, isInternalTransfer: true, cashFlowCategory: 'INTERNAL' };

  // A. Cofrinhos (Dinheiro reservado / Dinheiro retirado) -> INTERNAL
  if (COFRINHO_RE.test(normDesc)) return internal;

  // B. Daily MP Rendimentos -> hidden from cash-flow reports, kept for YieldsPage
  if (tx.type === 'INCOME' && /^rendimentos$/.test(normDesc)) {
    return {
      ...tx,
      isHiddenFromReports: true,
      isInternalTransfer: false,
      cashFlowCategory: 'DIVIDEND_REINVEST',
    };
  }

  // C. Card bill payment, named as such on either side
  if (isCard && tx.type === 'INCOME' && /pagamento\s+recebido/.test(normDesc)) return internal;
  if (!isCard && tx.type === 'EXPENSE' && CARD_BILL_RE.test(normDesc)) return internal;

  // D. Transfers the bank itself calls internal, including the savings sweep
  if (
    /transferencia\s+(enviada\s+para\s+a\s+conta\s+investimento|recebida\s+da\s+conta\s+digital|entre\s+contas\s+proprias)/.test(
      normDesc
    )
  ) {
    return internal;
  }
  if (!isCard && SWEEP_RE.test(normDesc)) return { ...internal, bucketId: null };

  const isBond = !isCard && isBondMove(tx, normDesc);
  if (!isRico && !isBond) return null;

  // F. Taxes on a redemption: IRRF and IOF
  if (isRico ? /^(irrf|iof)\s*\|/.test(normDesc) : tx.type === 'EXPENSE' && /\b(irrf|iof|ir|imposto)\b/.test(normDesc)) {
    return { ...tx, isHiddenFromReports: true, cashFlowCategory: 'RESGATE' };
  }

  // G. Redemptions / H. brokerage operations and bonds
  const isRedemption = isRico && /^resgate\s*\|/.test(normDesc);
  if (isBond || isRedemption || /operacoes\s+em\s+bolsa|compra\s+tesouro\s+direto/.test(normDesc)) {
    return {
      ...tx,
      isInternalTransfer: false,
      cashFlowCategory: !isRedemption && tx.type === 'EXPENSE' ? 'APORTE' : 'RESGATE',
      bucketId: tx.bucketId ?? 'freedom',
      tagIds:
        investTagId && !tx.tagIds.includes(investTagId) ? [...tx.tagIds, investTagId] : tx.tagIds,
    };
  }

  // I. JCP / dividend credits in checking account (avoid double counting as salary income)
  if (
    tx.type === 'INCOME' &&
    /juros\s+s\/\s*capital|juros\s+sobre\s+capital|dividendo|rendimento/.test(normDesc)
  ) {
    return { ...tx, isHiddenFromReports: true, cashFlowCategory: 'DIVIDEND_REINVEST' };
  }
  return null;
}

/**
 * 1-to-1 cancellation / reversal pairs in the same account, so neither side inflates
 * Receitas nor Despesas ("Pix recebido X" + "Cancelamento de Pix recebido X").
 */
function findCancellationPairs(transactions: Transaction[]): Set<string> {
  const STOP_TOKENS = new Set([
    'cancelamento',
    'cancelado',
    'cancelada',
    'estorno',
    'estornado',
    'estornada',
    'reembolso',
    'devolucao',
    'devolvido',
    'pix',
    'recebido',
    'enviado',
    'pagamento',
    'com',
    'codigo',
    'transferencia',
    'para',
    'ltda',
    'eireli',
  ]);
  const extractTokens = (raw: string) =>
    new Set(
      normText(raw)
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((part) => part.length >= 3 && !STOP_TOKENS.has(part))
    );

  // A fixed order keeps the result independent from how the list happens to be sorted.
  const eligible = transactions
    .filter((tx) => isReportableTransaction(tx) && !isUserSet(tx, 'isHiddenFromReports'))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const paired = new Set<string>();

  for (const cancelTx of eligible) {
    if (paired.has(cancelTx.id) || !CANCELLATION_RE.test(normText(cancelTx.description))) continue;
    const cancelTokens = extractTokens(cancelTx.description);
    let best: Transaction | null = null;
    let bestScore = -Infinity;

    for (const peer of eligible) {
      if (peer === cancelTx || paired.has(peer.id)) continue;
      if (peer.accountId !== cancelTx.accountId || peer.type === cancelTx.type) continue;
      if (Math.abs(peer.amount - cancelTx.amount) > 0.05) continue;
      const dayDiff = dateDiffDays(peer.date, cancelTx.date);
      if (dayDiff > 7) continue;

      const peerTokens = extractTokens(peer.description);
      const shared = [...cancelTokens].filter((tok) => peerTokens.has(tok)).length;
      if (cancelTokens.size > 0 && peerTokens.size > 0 && shared === 0) continue;
      if (shared === 0 && dayDiff > 2) continue;

      const score = shared * 10 - dayDiff;
      if (score > bestScore) {
        bestScore = score;
        best = peer;
      }
    }
    if (best) paired.add(cancelTx.id).add(best.id);
  }
  return paired;
}

function withReview(tx: Transaction, review: Transaction['review']): Transaction {
  if (tx.review === review) return tx;
  const { review: _previous, ...rest } = tx;
  return review ? { ...rest, review } : rest;
}

/**
 * Reclassifies known cash-flow distortions (cofrinhos, daily yields, double-sided card
 * payments, transfers between own accounts, brokerage trades/redemptions), names
 * institutions, and applies rules + merchantMemory. Fields in `userSetFields` never change,
 * and running it twice gives the same result.
 */
export function reclassifyNoiseAndMemory(
  state: FinanceState
): ReclassifyNoiseResult {
  const { accounts: nextAccounts, connections: nextConnections } = cleanInstitutionNames(
    state.accounts,
    state.connections
  );
  const accountById = new Map(nextAccounts.map((a) => [a.id, a]));

  // Fix B3 stock units (TAEE11 -> ACAO) & brokerName
  const nextPositions = state.b3Positions.map((pos) => {
    const connection = nextConnections.find((c) => c.id === pos.itemId);
    return {
      ...pos,
      assetClass: isStockUnit(pos.ticker, pos.name) ? ('ACAO' as const) : pos.assetClass,
      brokerName: isPlaceholderInstitution(pos.brokerName)
        ? (connection?.institutionName ?? resolveCleanInstitutionName(pos.brokerName))
        : resolveCleanInstitutionName(pos.brokerName),
    };
  });

  let nextTags = state.tags;
  const salaryTagId = findTag(nextTags, 'tag-salario', 'salario')?.id ?? null;
  const investTagId =
    (nextTags.find((t) => normText(t.name) === 'investimentos') ??
      nextTags.find((t) => normText(t.name) === 'aporte b3'))?.id ?? null;

  // Halves whose partner is gone or changed start over
  let work = releaseBrokenPairs({ ...state, accounts: nextAccounts });
  const original = new Map(work.map((tx) => [tx.id, tx]));
  /** Already explained by a fixed rule: merchant memory must not touch these. */
  const settled = new Set<string>(work.filter((tx) => tx.exchange).map((tx) => tx.id));
  const update = (ids: ReadonlySet<string>, change: (tx: Transaction) => Transaction) => {
    if (ids.size === 0) return;
    work = work.map((tx) => (ids.has(tx.id) ? keepUserFields(original.get(tx.id)!, change(tx)) : tx));
    for (const id of ids) settled.add(id);
  };

  // 1. Fixed rules
  work = work.map((tx) => {
    if (tx.exchange) return tx;
    const next = applyFixedRule(tx, accountById.get(tx.accountId), investTagId);
    if (!next) return tx;
    settled.add(tx.id);
    return keepUserFields(tx, next);
  });

  // 2. Cancellations
  update(findCancellationPairs(work), (tx) => ({
    ...tx,
    isHiddenFromReports: true,
    isInternalTransfer: false,
    bucketId: null,
    notes: tx.notes || 'Cancelamento/estorno pareado automaticamente',
  }));

  // 3. Card bills: the payment that says so takes its card credit first
  const bills = matchCardBills(work, accountById);
  const usedInBills = new Set(bills.named.flatMap((p) => [p.out.id, p.in.id]));

  // 4. Transfers between own accounts
  const { pairs, read } = pairOwnTransfers(
    work.filter((tx) => !usedInBills.has(tx.id) && !tx.exchange),
    accountById,
    { accounts: nextAccounts, preferences: state.preferences }
  );
  const pairedIds = new Set(pairs.flatMap((p) => [p.out.id, p.in.id]));

  // 5. Remaining card credits, only against payments that name nobody
  const unnamedBills = bills.unnamed(pairedIds);
  update(new Set(unnamedBills.map((p) => p.out.id)), (tx) => ({
    ...tx,
    isInternalTransfer: true,
    cashFlowCategory: 'INTERNAL',
  }));

  // 6. The salary's origin: once it is connected, own transfers are not salary
  const salaryAccounts = new Set(
    work
      .filter((tx) => tx.type === 'INCOME' && SALARY_RE.test(bankText(tx)))
      .map((tx) => tx.accountId)
      .filter((id) => isOwnBankAccount(accountById.get(id)))
  );
  const salaryArrivesElsewhere = (tx: Transaction) =>
    [...salaryAccounts].some((id) => id !== tx.accountId);
  // Older versions added the salary tag to every own-name inflow; it was never a user choice.
  const dropInheritedSalaryTag = (tx: Transaction): string[] =>
    tx.type === 'INCOME' &&
    tx.tagIds.length === 1 &&
    tx.tagIds[0] === salaryTagId &&
    read(bankText(tx)).kind === 'OWNER' &&
    salaryArrivesElsewhere(tx)
      ? []
      : tx.tagIds;

  update(pairedIds, (tx) =>
    withReview(
      {
        ...tx,
        isInternalTransfer: true,
        cashFlowCategory: 'INTERNAL',
        bucketId: null,
        tagIds: dropInheritedSalaryTag(tx),
      },
      tx.review === 'OWNER_TRANSFER_UNPAIRED' ? undefined : tx.review
    )
  );

  work = linkPairs(work, pairs);

  // 7. Own-name transfers whose other half is missing: best guess + ask the user
  const unpaired = new Set(
    work
      .filter(
        (tx) =>
          tx.type !== 'TRANSFER' &&
          !settled.has(tx.id) &&
          !tx.isHiddenFromReports &&
          !isUserSet(tx, 'isInternalTransfer') &&
          !isUserSpending(tx) &&
          isOwnBankAccount(accountById.get(tx.accountId)) &&
          /\b(pix|ted)\b|transferencia/.test(bankText(tx)) &&
          !CANCELLATION_RE.test(bankText(tx)) &&
          !SALARY_RE.test(bankText(tx)) &&
          read(bankText(tx)).kind === 'OWNER'
      )
      .map((tx) => tx.id)
  );
  work = work.map((tx) => {
    if (!unpaired.has(tx.id)) return tx;
    const institution = accountById.get(tx.accountId)?.institutionName;
    let next = withReview(tx, 'OWNER_TRANSFER_UNPAIRED');
    if (tx.type === 'EXPENSE' || isXpStatement(institution)) {
      settled.add(tx.id);
      next = {
        ...next,
        isInternalTransfer: true,
        cashFlowCategory: 'INTERNAL',
        ...(tx.type === 'EXPENSE'
          ? {
              bucketId: null,
              notes: tx.notes || 'Transferência entre contas próprias (mesma titularidade)',
            }
          : {}),
      };
    } else if (institution === 'Mercado Pago') {
      settled.add(tx.id);
      const kept = dropInheritedSalaryTag(tx);
      next = {
        ...next,
        isInternalTransfer: false,
        cashFlowCategory: undefined,
        tagIds:
          kept.length === 0 && salaryTagId && !salaryArrivesElsewhere(tx) ? [salaryTagId] : kept,
      };
    }
    return keepUserFields(original.get(tx.id)!, next);
  });

  // 8. Real income where it really arrives: salary, FGTS and a possible 13th
  const thirteenths = findPossibleThirteenths(
    work,
    accountById,
    findThirteenthTag(nextTags)?.id ?? null
  );
  const fgts = new Set(
    work
      .filter(
        (tx) =>
          tx.type === 'INCOME' &&
          isReportableTransaction(tx) &&
          tx.tagIds.length === 0 &&
          !isUserSet(tx, 'tagIds') &&
          isOwnBankAccount(accountById.get(tx.accountId)) &&
          FGTS_RE.test(bankText(tx))
      )
      .map((tx) => tx.id)
  );
  if (thirteenths.size > 0 && !findThirteenthTag(nextTags)) nextTags = [...nextTags, TAG_THIRTEENTH];
  if (fgts.size > 0 && !findFgtsTag(nextTags)) nextTags = [...nextTags, TAG_FGTS];
  const fgtsTagId = findFgtsTag(nextTags)?.id;

  work = work.map((tx) => {
    if (thirteenths.has(tx.id)) {
      settled.add(tx.id);
      return withReview(tx, 'POSSIBLE_13TH');
    }
    const next = tx.review === 'POSSIBLE_13TH' ? withReview(tx, undefined) : tx;
    if (fgts.has(tx.id)) return { ...next, tagIds: [fgtsTagId!] };
    const isUntaggedSalary =
      tx.type === 'INCOME' &&
      salaryTagId !== null &&
      isReportableTransaction(tx) &&
      tx.tagIds.length === 0 &&
      !isUserSet(tx, 'tagIds') &&
      isOwnBankAccount(accountById.get(tx.accountId)) &&
      SALARY_RE.test(bankText(tx));
    return isUntaggedSalary ? { ...next, tagIds: [salaryTagId] } : next;
  });

  // 9. Internal for no known reason: ask instead of hiding it from the totals
  const orphans = new Set(
    findOrphanTransferHalves({ ...state, accounts: nextAccounts, transactions: work }).map((t) => t.id)
  );
  work = work.map((tx) => (orphans.has(tx.id) ? withReview(tx, 'OWNER_TRANSFER_UNPAIRED') : tx));

  const noiseFlaggedCount = work.filter((tx) => {
    const before = original.get(tx.id)!;
    return (
      tx.isInternalTransfer !== before.isInternalTransfer ||
      tx.isHiddenFromReports !== before.isHiddenFromReports ||
      tx.cashFlowCategory !== before.cashFlowCategory
    );
  }).length;

  // J. merchantMemory on uncategorized reportable transactions (strictly scoped by tx.type)
  let memoryClassifiedCount = 0;
  work = work.map((tx) => {
    if (settled.has(tx.id) || !isReportableTransaction(tx)) return tx;
    if (tx.bucketId && tx.tagIds.length > 0) return tx;
    const mem = findMatchingMerchantMemory(tx.description, state.merchantMemory, tx.type);
    if (!mem) return tx;
    const validTags = mem.tagIds.filter((id) => nextTags.some((t) => t.id === id));
    const next = keepUserFields(tx, {
      ...tx,
      bucketId: tx.type === 'EXPENSE' ? tx.bucketId || mem.bucketId : tx.bucketId,
      tagIds: tx.tagIds.length === 0 && validTags.length > 0 ? validTags : tx.tagIds,
    });
    if (next.bucketId === tx.bucketId && next.tagIds === tx.tagIds) return tx;
    memoryClassifiedCount += 1;
    return next;
  });

  // Apply enabled classification rules on remaining uncategorized transactions
  let rulesClassifiedCount = 0;
  if (state.preferences.autoClassifyOnSync && state.rules.length > 0) {
    const evaluated = applyRulesAutomatically(work, state.rules, state.buckets);
    work = evaluated.transactions;
    rulesClassifiedCount = evaluated.updatedCount;
  }

  // Also detect any missed dividends (e.g. XP JCP)
  const detectedDividends = detectDividendsFromTransactions(work, state.b3Dividends);
  const nextDividends =
    detectedDividends.length > 0
      ? [...detectedDividends, ...state.b3Dividends].sort((a, b) =>
          b.paymentDate.localeCompare(a.paymentDate)
        )
      : state.b3Dividends;

  return {
    nextState: {
      ...state,
      connections: nextConnections,
      accounts: nextAccounts,
      transactions: work,
      tags: nextTags,
      b3Positions: nextPositions,
      b3Dividends: nextDividends,
    },
    noiseFlaggedCount,
    memoryClassifiedCount,
    rulesClassifiedCount,
    ownTransferPairs: pairs.map((p) => ({ outId: p.out.id, inId: p.in.id })),
  };
}

export async function createConnectToken(
  itemId?: string
): Promise<{ accessToken: string }> {
  const client = getPluggyClient();
  const res = itemId
    ? await client.createConnectToken(itemId)
    : await client.createConnectToken();
  return { accessToken: res.accessToken };
}

export async function triggerAndWaitItemSync(
  itemId: string,
  options?: {
    triggerUpdate?: boolean;
    maxWaitMs?: number;
    pollIntervalMs?: number;
    onUpdateRefused?: () => void;
  }
): Promise<PluggyItem> {
  const client = getPluggyClient();
  const triggerUpdate = options?.triggerUpdate ?? true;
  const maxWaitMs = options?.maxWaitMs ?? 45_000;
  const pollIntervalMs = options?.pollIntervalMs ?? 2_000;

  let item = await client.fetchItem(itemId);
  if (triggerUpdate && item.connector?.id !== MEU_PLUGGY_CONNECTOR_ID) {
    try {
      item = await client.updateItem(itemId);
    } catch (err) {
      // What Pluggy already has is still good to read
      console.error(`[pluggy] atualizar ${itemId}:`, err instanceof Error ? err.message : err);
      options?.onUpdateRefused?.();
    }
  }

  const deadline = Date.now() + maxWaitMs;
  while (
    (item.status === 'UPDATING' || item.status === 'MERGING') &&
    Date.now() < deadline
  ) {
    await sleep(pollIntervalMs);
    item = await client.fetchItem(itemId);
  }

  return item;
}

/** A test database may have the same connection as the main one: disconnecting there must not end it for both. */
let keepsRemoteItems = false;
export const keepRemoteItems = (keep: boolean): void => {
  keepsRemoteItems = keep;
};

export async function deleteRemotePluggyItem(itemId: string): Promise<void> {
  if (keepsRemoteItems) return;
  if (!testClient && !getPluggyStatus().pluggyConfigured) return;
  try {
    const client = getPluggyClient();
    await client.deleteItem(itemId);
  } catch {
    // Best-effort remote deletion; still clean up local state
  }
}

/** Everything Pluggy returned for one item. `null` means that request failed. */
export interface PluggyItemSnapshot {
  itemId: string;
  item: PluggyItem;
  syncedAt: string;
  accounts: PluggyAccount[] | null;
  investments: PluggyInvestment[] | null;
  loans: PluggyLoan[] | null;
  transactionsByAccount: Map<string, PluggyTransaction[]>;
  /** Cards only, and only when the bank reports closed bills. */
  billsByAccount: Map<string, CreditCardBills[]>;
  /** Official rates of the currencies in this answer that are not reais. */
  rates?: OfficialRates;
  warnings: string[];
}

/** Every page: a position missing from the answer is taken as sold. */
async function fetchAllInvestments(client: PluggyClient, itemId: string) {
  const results: PluggyInvestment[] = [];
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page += 1) {
    const answer = await client.fetchInvestments(itemId, undefined, { page, pageSize: 500 });
    results.push(...(answer.results ?? []));
    totalPages = answer.totalPages;
  }
  return { results };
}

const DAY = 86_400_000;
/** Enough for the longest stretch of holidays without a rate. */
const RATE_MARGIN_DAYS = 10;

/** Official rates for whatever the answer has in another currency, back to its oldest transaction. */
async function fetchRatesFor(snapshot: PluggyItemSnapshot): Promise<OfficialRates> {
  const foreignTxs = (snapshot.accounts ?? [])
    .flatMap((acc) => (snapshot.transactionsByAccount.get(acc.id) ?? []).map((tx) => ({ tx, currency: rawCurrencyOf(tx, acc.currencyCode) })))
    .filter(({ currency }) => !isReais(currency));
  const currencies = [
    ...(snapshot.accounts ?? []).flatMap((acc) => [
      acc.currencyCode,
      ...(acc.bankData?.reservedBalances ?? []).flatMap((rb) => (rb.availableAmounts ?? []).map((amt) => amt.currencyCode)),
    ]),
    ...(snapshot.investments ?? []).map((inv) => inv.currencyCode),
    ...foreignTxs.map(({ currency }) => currency),
  ].filter((currency): currency is NonNullable<typeof currency> => !isReais(currency));
  if (currencies.length === 0) return new Map();
  const oldest = foreignTxs.reduce((day, { tx }) => (toIsoDate(tx.date) < day ? toIsoDate(tx.date) : day), todayIso());
  return fetchOfficialRates(currencies, new Date(Date.parse(oldest) - RATE_MARGIN_DAYS * DAY).toISOString().slice(0, 10));
}

/** The latest rate received or, without one, the last that the state was valued with. */
function getLatestRate(state: FinanceState, rates: OfficialRates | undefined, currency: string): OfficialRate | null {
  const received = rates?.get(currency)?.at(-1);
  if (received) return received;
  return [...state.accounts, ...state.b3Positions].reduce<OfficialRate | null>(
    (last, { foreign }) =>
      foreign?.currencyCode === currency && (!last || foreign.rateDate > last.date)
        ? { date: foreign.rateDate, rate: foreign.rate }
        : last,
    null
  );
}

/**
 * Network half of a sync. It never reads or writes app state, so it can take as long
 * as it needs without holding a stale copy of the user's data.
 */
export async function fetchItemSnapshot(
  itemId: string,
  options?: { triggerUpdate?: boolean; investmentsOnly?: boolean; fromDays?: number; name?: string }
): Promise<PluggyItemSnapshot> {
  const client = getPluggyClient();
  const syncedAt = new Date().toISOString();
  let updateRefused = false;
  const item = await triggerAndWaitItemSync(itemId, {
    triggerUpdate: options?.triggerUpdate ?? false,
    onUpdateRefused: () => {
      updateRefused = true;
    },
  });
  const name = options?.name ?? item.connector?.name ?? 'Instituição';
  const warnings: string[] = [];
  if (mapPluggyItemToConnection(item).status === 'LOGIN_ERROR') {
    warnings.push(`${name}: a Pluggy não consegue entrar no banco. É preciso reconectar.`);
  } else if (updateRefused) {
    warnings.push(`${name}: a Pluggy recusou o pedido de dados novos. Ficaram os últimos que ela tinha.`);
  }

  const attempt = async <T>(label: string, run: () => Promise<{ results?: T[] }>) => {
    try {
      return (await run()).results ?? [];
    } catch (err) {
      console.error(`[pluggy] ${label} (${itemId}):`, err instanceof Error ? err.message : err);
      warnings.push(`${name}: não foi possível buscar ${label}.`);
      return null;
    }
  };

  const snapshot: PluggyItemSnapshot = {
    itemId,
    item,
    syncedAt,
    accounts: null,
    investments: null,
    loans: null,
    transactionsByAccount: new Map(),
    billsByAccount: new Map(),
    warnings,
  };

  if (options?.investmentsOnly) {
    snapshot.investments = await attempt('os investimentos', () => fetchAllInvestments(client, itemId));
    snapshot.rates = await fetchRatesFor(snapshot);
    return snapshot;
  }

  [snapshot.accounts, snapshot.investments, snapshot.loans] = await Promise.all([
    attempt('as contas', () => client.fetchAccounts(itemId)),
    attempt('os investimentos', () => fetchAllInvestments(client, itemId)),
    attempt('os empréstimos', () => client.fetchLoans(itemId)),
  ]);

  const fromDate = new Date(Date.now() - (options?.fromDays ?? 180) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  await Promise.all(
    (snapshot.accounts ?? []).map(async (acc) => {
      const txs = await attempt<PluggyTransaction>(`os lançamentos de ${acc.name}`, async () => {
        try {
          return { results: await client.fetchAllTransactions(acc.id, { dateFrom: fromDate }) };
        } catch {
          return client.fetchTransactions(acc.id, { from: fromDate, pageSize: 500 });
        }
      });
      if (txs) snapshot.transactionsByAccount.set(acc.id, txs);
      if (acc.type !== 'CREDIT') return;
      try {
        snapshot.billsByAccount.set(acc.id, (await client.fetchCreditCardBills(acc.id)).results ?? []);
      } catch (err) {
        // Not every bank reports them, and the card's own days still tell the dates.
        console.error(`[pluggy] faturas (${itemId}):`, err instanceof Error ? err.message : err);
      }
    })
  );
  snapshot.rates = await fetchRatesFor(snapshot);

  return snapshot;
}

/** Bills already closed by the bank, by the month they are due. */
function mapBankBills(bills: CreditCardBills[]): BankCardBill[] {
  return bills.flatMap((bill) => {
    const dueDate = bill.dueDate ? toUtcDay(bill.dueDate) : undefined;
    if (!dueDate || !Number.isFinite(bill.totalAmount) || !isReais(bill.totalAmountCurrencyCode)) return [];
    const closingDate = bill.billClosingDate ? toUtcDay(bill.billClosingDate) : undefined;
    return [
      { month: dueDate.slice(0, 7), dueDate, ...(closingDate ? { closingDate } : {}), totalAmount: round2(bill.totalAmount) },
    ];
  });
}

/** Pure half of a sync: applies a snapshot to the state as it is right now. */
export function applyItemSnapshot(
  currentState: FinanceState,
  snapshot: PluggyItemSnapshot
): MergeItemResult {
  const { itemId, item, syncedAt } = snapshot;
  const connection = mapPluggyItemToConnection(item, syncedAt);
  const previousAccounts = currentState.accounts.filter((a) => a.itemId === itemId);

  // Older versions named XP as Rico, and it may be Rico answering as XP. The name the user knows
  // stays, unless another connection has it.
  const isNamedRico = (c: { institutionName: string }) => c.institutionName === 'Rico';
  const keepsRico =
    (previousAccounts.some(isNamedRico) || currentState.connections.some((c) => c.id === itemId && isNamedRico(c))) &&
    !currentState.connections.some((c) => c.id !== itemId && isNamedRico(c));
  const keepName = (name: string) => (keepsRico && resolveCleanInstitutionName(name) === 'XP' ? 'Rico' : name);

  // A failed request, or an empty answer for an item that had accounts, is not proof that
  // the accounts are gone: keep what we have, with its original sync date.
  const received = snapshot.accounts ?? [];
  const keepPrevious = received.length === 0 && previousAccounts.length > 0;
  if (keepPrevious) {
    const previous = currentState.connections.find((c) => c.id === itemId);
    if (previous) connection.lastSyncedAt = previous.lastSyncedAt;
    if (snapshot.accounts) {
      snapshot.warnings.push(
        `${connection.institutionName}: nenhuma conta foi devolvida. Os saldos anteriores foram mantidos.`
      );
    }
  }

  const known = new Map<string, OfficialRate | null>();
  const rateOf: RateOf = (currency) => {
    if (isReais(currency)) return REAIS;
    if (!known.has(currency!)) known.set(currency!, getLatestRate(currentState, snapshot.rates, currency!));
    return known.get(currency!)!;
  };

  const receivedAccounts = received.map((acc) =>
        mapPluggyAccount(
          acc,
          item,
          syncedAt,
          currentState.accounts.find(
            (a) => a.pluggyAccountId === acc.id || a.id === `acc-plg-${acc.id}`
          ),
          rateOf
        )
      )
    .map((acc) => ({ ...acc, institutionName: keepName(acc.institutionName), name: keepsRico && acc.name === 'XP' ? 'Rico' : acc.name }));
  for (const account of receivedAccounts) {
    const bills = mapBankBills(snapshot.billsByAccount.get(account.pluggyAccountId ?? '') ?? []);
    if (bills.length === 0) continue;
    const known = (account.bankBills ?? []).filter((old) => !bills.some((b) => b.month === old.month));
    account.bankBills = [...known, ...bills].sort((a, b) => a.month.localeCompare(b.month));
  }
  const receivedIds = new Set(receivedAccounts.map((a) => a.id));
  const missing = previousAccounts.filter((a) => !receivedIds.has(a.id));
  if (!keepPrevious && missing.length > 0) {
    snapshot.warnings.push(
      `${missing.map((a) => a.name).join(', ')}: conta não devolvida nesta sincronização. O saldo anterior foi mantido.`
    );
  }
  const accounts = [...receivedAccounts, ...missing];

  // The connector may be an aggregator ("MeuPluggy"): the accounts know the real name.
  const named = cleanInstitutionNames(accounts, [connection]).connections[0];
  connection.institutionName =
    accounts.length > 0
      ? named.institutionName
      : (currentState.connections.find((c) => c.id === itemId)?.institutionName ??
        named.institutionName);
  connection.category = named.category;
  connection.institutionName = keepName(connection.institutionName);

  const currencyByAccount = new Map(received.map((acc) => [acc.id, acc.currencyCode]));
  const transactions = accounts.flatMap((acc) => {
    const reported = snapshot.transactionsByAccount.get(acc.pluggyAccountId ?? '') ?? [];
    const accountCurrency = currencyByAccount.get(acc.pluggyAccountId ?? '');
    const mapped = reported.flatMap((tx) => {
      const currencyCode = rawCurrencyOf(tx, accountCurrency);
      if (!currencyCode || isReais(currencyCode)) return [mapPluggyTransaction(tx, acc)];
      const day = toIsoDate(tx.date);
      const rate = snapshot.rates?.get(currencyCode)?.filter((r) => r.date <= day).at(-1);
      return rate ? [mapPluggyTransaction(tx, acc, { currencyCode, ...rate })] : [];
    });
    const left = reported.length - mapped.length;
    if (left > 0) {
      snapshot.warnings.push(
        `${acc.name}: ${left === 1 ? '1 lançamento em outra moeda não foi atualizado' : `${left} lançamentos em outra moeda não foram atualizados`}, por falta da cotação oficial do dia.`
      );
    }
    return mapped;
  });

  // Each known position is taken once, so two parts of the same share do not become one
  const reportedIds = new Set((snapshot.investments ?? []).map((inv) => inv.id));
  let free = currentState.b3Positions;
  const investments: B3Position[] = [];
  const leftOutInvestmentIds = new Set<string>();
  const isKnown = new Set(free.map((p) => p.pluggyInvestmentId));
  for (const reported of snapshot.investments ?? []) {
    const inv = reported.institution?.name
      ? { ...reported, institution: { ...reported.institution, name: keepName(reported.institution.name) } }
      : reported;
    const candidates = free.filter((p) => p.pluggyInvestmentId === inv.id || !reportedIds.has(p.pluggyInvestmentId ?? ''));
    const position = mapPluggyInvestment(inv, connection.institutionName, candidates, rateOf);
    if (!position) {
      leftOutInvestmentIds.add(inv.id);
      continue;
    }
    if (position.assetClass !== 'RENDA_FIXA' && !free.some((p) => p.pluggyInvestmentId === inv.id || p.id === position.id)) {
      const elsewhere = free.find((p) => isFromSheet(p) && isSameTicker(p.ticker, position.ticker));
      if (elsewhere) {
        snapshot.warnings.push(
          `${position.ticker}: somado em ${position.brokerName} e, pela planilha da B3, em ${elsewhere.brokerName}. Se for a mesma posição, importe a planilha de novo.`
        );
      }
    }
    free = free.filter((p) => p.id !== position.id);
    investments.push({ ...position, itemId });
  }
  const bonds = matchBonds(
    free.filter((p) => isFromSheet(p) && p.assetClass === 'RENDA_FIXA'),
    investments.filter((p) => p.assetClass === 'RENDA_FIXA')
  );
  for (const { bond, like } of bonds.doubtful) {
    const fresh = like.find((p) => !isKnown.has(p.pluggyInvestmentId));
    if (fresh) snapshot.warnings.push(describeDoubtfulBond(bond, fresh));
  }

  for (const [currency, rate] of known) {
    if (rate && snapshot.rates?.has(currency)) continue;
    const names = [
      ...received.filter((acc) => acc.currencyCode === currency).map((acc) => acc.marketingName || acc.name),
      ...(snapshot.investments ?? []).filter((inv) => inv.currencyCode === currency).map((inv) => inv.code || inv.name),
    ].join(', ') || 'Valor reservado';
    snapshot.warnings.push(
      rate
        ? `Sem cotação nova de ${currency} no Banco Central. ${names}: em reais pela cotação de ${rate.date.split('-').reverse().join('/')}.`
        : `Sem cotação oficial de ${currency}. ${names}: fora da soma até haver uma.`
    );
  }

  // Sold assets come marked as withdrawn. An empty list is more likely a failed read.
  const investmentsComplete = (snapshot.investments ?? []).length > 0;
  if (snapshot.investments && !investmentsComplete) {
    const cameFromItem = getItemOwnership(currentState, itemId);
    const kept = currentState.b3Positions.filter((p) =>
      cameFromItem(p, p.pluggyInvestmentId, p.brokerName)
    );
    if (kept.length > 0) {
      snapshot.warnings.push(
        `${connection.institutionName}: nenhum investimento foi devolvido. As posições anteriores foram mantidas.`
      );
    }
  }

  const debts = (snapshot.loans ?? []).map((loan) => ({
    ...mapPluggyLoan(
      loan,
      connection.institutionName,
      currentState.debts.find((d) => d.pluggyLoanId === loan.id || d.id === `debt-plg-${loan.id}`)
    ),
    itemId,
  }));

  const merged = mergeMappedItemIntoState(currentState, {
    connection,
    accounts,
    transactions,
    investments,
    investmentsComplete,
    leftOutInvestmentIds,
    repeatedPositionIds: new Set([...bonds.matched].map((p) => p.id)),
    debts,
    detectedDividends: detectDividendsFromTransactions(transactions, currentState.b3Dividends),
    syncedAt,
    utcDays: new Map(
      [...snapshot.transactionsByAccount.values()]
        .flat()
        .flatMap((tx) => {
          const day = toUtcDay(tx.date);
          return day ? [[tx.id, day] as const] : [];
        })
    ),
  });
  snapshot.warnings.push(...merged.warnings);
  return merged;
}

/**
 * Tells which positions and debts came from an item. Records saved before `itemId` existed
 * fall back to the institution name, and only when no other connection shares that name.
 */
function getItemOwnership(state: FinanceState, itemId: string) {
  const name = state.connections.find((c) => c.id === itemId)?.institutionName.toLowerCase();
  const nameIsUnique =
    name !== undefined &&
    !state.connections.some((c) => c.id !== itemId && c.institutionName.toLowerCase() === name);

  return (record: { itemId?: string }, pluggyId: string | undefined, institution: string) =>
    record.itemId !== undefined
      ? record.itemId === itemId
      : Boolean(pluggyId) && nameIsUnique && institution.toLowerCase() === name;
}

/** Removes one item and only what came from it. Positions imported from B3 spreadsheets stay. */
export function removeItemFromState(currentState: FinanceState, itemId: string): FinanceState {
  const removedAccountIds = new Set(
    currentState.accounts.filter((a) => a.itemId === itemId).map((a) => a.id)
  );
  const connections = currentState.connections.filter((c) => c.id !== itemId);
  const cameFromItem = getItemOwnership(currentState, itemId);

  const remaining: FinanceState = {
    ...currentState,
    connections,
    accounts: currentState.accounts.filter((a) => a.itemId !== itemId),
    transactions: currentState.transactions.filter((t) => !removedAccountIds.has(t.accountId)),
    b3Positions: currentState.b3Positions.filter(
      (p) => !cameFromItem(p, p.pluggyInvestmentId, p.brokerName)
    ),
    debts: currentState.debts.filter((d) => !cameFromItem(d, d.pluggyLoanId, d.institutionName)),
  };
  return { ...remaining, transactions: releaseBrokenPairs(remaining) };
}
