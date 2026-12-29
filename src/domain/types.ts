export type RouteId =
  | 'path'
  | 'closing'
  | 'days'
  | 'habits'
  | 'bills'
  | 'home'
  | 'transactions'
  | 'budget'
  | 'accounts'
  | 'invoices'
  | 'investments'
  | 'yields'
  | 'debts'
  | 'tags'
  | 'settings';

export type ThemeMode = 'dark' | 'light';

export type TransactionType = 'INCOME' | 'EXPENSE' | 'TRANSFER';

export type BucketKind = 'EXPENSE' | 'INVESTMENT';

export type CashFlowCategory =
  | 'CONSUMPTION'
  | 'APORTE'
  | 'RESGATE'
  | 'DIVIDEND_REINVEST'
  | 'INTERNAL';

export type CreditCardReferenceMode = 'purchase_month' | 'invoice_month';

export type BudgetAllocationMode = 'PERCENT' | 'AMOUNT';

export type B3AssetClass = 'ACAO' | 'FII' | 'ETF' | 'RENDA_FIXA' | 'BDR' | 'CRIPTO';

export interface PluggyItemConnection {
  id: string;
  connectorId: number;
  institutionName: string;
  category: 'BANK' | 'BROKERAGE' | 'B3_DIRECT';
  status: 'UPDATED' | 'UPDATING' | 'LOGIN_ERROR';
  /** When the bank's data was read by Pluggy, not when this app asked for it. */
  lastSyncedAt: string;
  /** Earliest time Pluggy reads the bank again by itself. */
  nextSyncAt?: string;
  brandColor?: string;
}

/** One reservation ("cofrinho") exactly as Pluggy reports it. */
export interface AccountReserve {
  id: string;
  name: string;
  amount: number;
}

/** A closed bill as the bank reports it. */
export interface BankCardBill {
  /** Month it is due. */
  month: string;
  dueDate: string;
  closingDate?: string;
  totalAmount: number;
}

/** The value in the currency it is held in, and the official rate that turned it into reais. */
export interface ForeignValue {
  currencyCode: string;
  amount: number;
  rate: number;
  rateDate: string; // YYYY-MM-DD
}

export interface FinancialAccount {
  id: string;
  itemId: string;
  pluggyAccountId?: string;
  institutionName: string;
  name: string;
  type: 'CHECKING' | 'SAVINGS' | 'CREDIT_CARD';
  maskedNumber: string;
  availableBalance: number;
  reservesBalance: number;
  reservesCount: number;
  /** Absent when the institution does not report reservations one by one. */
  reserves?: AccountReserve[];
  /** Holder's full name as reported by the institution. */
  ownerName?: string;
  creditLimit?: number;
  closingDay?: number;
  dueDay?: number;
  /** `USER`: the days were typed in, and a sync never replaces them. */
  cardDaysSource?: 'USER';
  bankBills?: BankCardBill[];
  network?: 'VISA' | 'MASTERCARD' | 'ELO';
  accentColor?: string;
  lastSyncedAt: string;
  /** Only when the account is not in reais. */
  foreign?: ForeignValue;
}

export interface BudgetBucket {
  id: string;
  name: string;
  kind: BucketKind;
  color: string;
  targetPercent: number;
  targetAmount?: number;
}

export type TagScope = 'INCOME' | 'EXPENSE' | 'BOTH';

export interface Tag {
  id: string;
  name: string;
  color: string;
  scope?: TagScope;
  /** Shown on hover wherever the tag is a figure. */
  note?: string;
}

export interface TransactionInstallment {
  current: number;
  total: number;
  groupId: string;
}

/** Pix to/from the account owner without its other half, or a likely 13th salary. */
export type TransactionReviewReason = 'OWNER_TRANSFER_UNPAIRED' | 'POSSIBLE_13TH';

export type UserSetField = 'bucketId' | 'tagIds' | 'isInternalTransfer' | 'isHiddenFromReports';

/** What money put into someone else's cofrinho was for. */
export type ReserveUse = 'SPENDING' | 'DEBT' | 'TRANSFER';

export interface Transaction {
  id: string;
  /** Short permanent name, such as "T491". Given by the server; see `transactionCodes.ts`. */
  code?: string;
  pluggyTransactionId?: string;
  accountId: string;
  description: string;
  amount: number;
  type: TransactionType;
  date: string; // YYYY-MM-DD
  invoiceMonth?: string; // YYYY-MM
  bucketId: string | null;
  tagIds: string[];
  installment?: TransactionInstallment;
  /** The bank's category code, as Pluggy sends it. Only suggests a tag; see `bankCategories.ts`. */
  bankCategory?: string;
  /** Who received it, when the description does not say. Pluggy knows it for some Pix. */
  bankPayee?: string;
  isInternalTransfer: boolean;
  isHiddenFromReports: boolean;
  cashFlowCategory?: CashFlowCategory;
  reconciledB3Asset?: string;
  notes?: string;
  splitParentId?: string;
  /** Set when the app cannot decide alone; cleared once the user answers. */
  review?: TransactionReviewReason;
  /** Fields the user set by hand. Automatic classification must never change them. */
  userSetFields?: UserSetField[];
  /** The other half of a transfer between own accounts. Always set on both halves. */
  transferPairId?: string;
  /** The other half of a payment made straight from a cofrinho. Set on both; see `cofrinhoPayments.ts`. */
  cofrinhoPairId?: string;
  /**
   * Withdrawal from someone else's cofrinho that paid part of this expense: only the rest is
   * the user's spending. Null when the user said it did not.
   */
  coveredBy?: string | null;
  /** Only on deposits into someone else's cofrinho; absent until the user answers. */
  reserveUse?: ReserveUse;
  /** Last values received from the bank; a field that differs was edited by hand. */
  pluggyOriginal?: {
    description: string;
    amount: number;
    type: TransactionType;
    date: string;
    invoiceMonth?: string;
  };
  recurrenceId?: string;
  /** Pix to or from this exchange, matched with the exchange's own record. */
  exchange?: 'BINANCE';
  /** Only when the bank reported it in another currency. */
  foreign?: ForeignValue;
}

export interface CreditCardBill {
  id: string;
  accountId: string;
  month: string; // YYYY-MM
  status: 'OPEN' | 'CLOSED' | 'PAID';
  closingDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  totalAmount: number;
  ignoredAmount: number;
  transactionCount: number;
  ignoredCount: number;
  transactions: Transaction[];
}

export interface B3Position {
  id: string;
  pluggyInvestmentId?: string;
  /** Pluggy item that reported this position. Absent for B3 spreadsheet imports. */
  itemId?: string;
  ticker: string;
  name: string;
  assetClass: B3AssetClass;
  brokerName: string;
  quantity: number;
  averagePrice: number;
  currentPrice: number;
  grossValue: number;
  netValue: number;
  accumulatedFixedYield?: number;
  maturityDate?: string; // YYYY-MM-DD
  rateLabel?: string;
  /** Fixed income only, to recognise the same bond in the spreadsheet and in Pluggy. */
  isin?: string;
  issuer?: string;
  valuationDate: string; // YYYY-MM-DD
  /** Where the price came from, when it is not the broker or the B3 spreadsheet. */
  quoteSource?: 'YAHOO' | 'BINANCE';
  /** Full name of the company, as the quotes source gives it. */
  companyName?: string;
  /** Daily closes of the last weeks, oldest first, to compare with a past day. */
  closes?: { date: string; price: number }[];
  /** Only when it is not held in reais. Every other value here is already in reais. */
  foreign?: ForeignValue;
}

export interface B3DividendEvent {
  id: string;
  ticker: string;
  eventType: 'DIVIDENDO' | 'JCP' | 'RENDIMENTO_FII';
  paymentDate: string; // YYYY-MM-DD
  netAmount: number;
  /** Two brokers may pay the same amount on the same day. Missing in what came before it was kept. */
  brokerName?: string;
  reinvested: boolean;
  status?: 'PAID' | 'PROVISIONED';
}

export interface DebtContract {
  id: string;
  pluggyLoanId?: string;
  /** Pluggy item that reported this contract. */
  itemId?: string;
  institutionName: string;
  name: string;
  category: 'FINANCING' | 'PERSONAL_LOAN' | 'REAL_ESTATE' | 'CONSIGNED' | 'OTHER';
  originalAmount: number;
  remainingBalance: number;
  monthlyInstallment: number;
  interestRateMonthly: number; // % a.m., e.g. 1.19
  totalInstallments: number;
  paidInstallments: number;
  startDate: string; // YYYY-MM-DD
  nextDueDate: string; // YYYY-MM-DD
  status: 'ACTIVE' | 'PAID_OFF';
  notes?: string;
}

export interface RecurrenceShare {
  /** The bill is divided in this many equal parts, one of them the user's. */
  parts?: number;
  /** Or the user's part is always this amount. */
  amount?: number;
  with?: string;
  settle: 'I_PAY' | 'THEY_PAY' | 'VARIES';
}

export interface RecurringTemplate {
  id: string;
  description: string;
  /** The whole bill, also when it is shared. */
  amount: number;
  /** Absent means every month. */
  frequency?: 'MONTHLY' | 'SOMETIMES';
  share?: RecurrenceShare;
  /** The user would keep paying it after cutting everything else. */
  essential?: boolean;
  /** Last month, YYYY-MM, for what has an end. */
  endsOn?: string;
  /** How its payments are recognised in what the bank sends. */
  match?: { names?: string[]; tagId?: string };
  /** Payments the user pointed at by hand: month -> transaction. */
  linked?: Record<string, string>;
  type: 'INCOME' | 'EXPENSE';
  /** Only in old records: the date is known when the payment arrives. */
  dayOfMonth?: number;
  accountId: string;
  bucketId: string | null;
  tagIds: string[];
  cashFlowCategory?: CashFlowCategory;
  enabled: boolean;
  lastGeneratedMonth?: string; // YYYY-MM
}

export interface ClassificationRuleMatch {
  descriptionContains?: string;
  accountId?: string;
  transactionType?: TransactionType;
  minAmount?: number;
  maxAmount?: number;
}

export interface ClassificationRuleAction {
  setBucketId?: string | null;
  addTagId?: string;
  markInternalTransfer?: boolean;
  markHidden?: boolean;
  setCashFlowCategory?: CashFlowCategory;
}

export interface ClassificationRule {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  match: ClassificationRuleMatch;
  action: ClassificationRuleAction;
}

export interface BenchmarkPoint {
  month: string; // YYYY-MM
  label: string; // e.g. 'jan/26'
  /** Null when there are no quotes for the month: never a guess. */
  portfolioMonthly: number | null; // %
  cdiMonthly: number; // %
  /** Read after the end of the month. Absent when it is not known. */
  isComplete?: boolean;
  ibovMonthly: number | null; // %
  portfolioAccumulated: number | null; // %
  cdiAccumulated: number; // %
  ibovAccumulated: number | null; // %
}

export interface UserPreferences {
  userName: string;
  referenceMonthlyIncome: number;
  budgetMode: BudgetAllocationMode;
  creditCardReferenceMode: CreditCardReferenceMode;
  autoClassifyOnSync: boolean;
  /** Absent means on. */
  checkForUpdates?: boolean;
  /** Minutes without use until the app asks for the password again. 0 never asks. Absent: 15. */
  autoLockMinutes?: number;
  /** Absent: the path when there is a goal, or the month. */
  firstRoute?: 'path' | 'home';
  /** How the month divides the spending when it opens: by how often, or by how it was paid. Absent: RHYTHM. */
  spendingView?: 'RHYTHM' | 'METHOD';
  /** Opens with the amounts hidden. Absent: as they were left. */
  startHidden?: boolean;
  /** Totals and figures without cents. Each entry keeps its own. */
  roundTotals?: boolean;
  /** Reads the banks again when the app opens. */
  syncOnOpen?: boolean;
}

export interface MerchantMemoryEntry {
  merchantKey: string;
  transactionType?: TransactionType;
  sampleDescription: string;
  bucketId: string | null;
  tagIds: string[];
  updatedAt: string;
}

/**
 * Whether a cofrinho counts for the investment goal in Orçamento: INVESTMENT does, SAVINGS does not.
 * Absent means INVESTMENT. On Home both are "Guardado"; see `splitPutAside`.
 */
export type CofrinhoPurpose = 'INVESTMENT' | 'SAVINGS';

export interface CofrinhoSnapshot {
  id: string;
  name: string;
  sourceAliases?: string[];
  rateLabel: string;
  cdiPercent?: number; // e.g., 120, 130, 140
  currentBalance: number;
  lastUpdatedDate: string; // YYYY-MM-DD
  excludeFromTotals?: boolean;
  ownerLabel?: string;
  purpose?: CofrinhoPurpose;
  /** Adds the estimated net yield to the month's income. Always false for third parties. */
  countYieldAsIncome?: boolean;
  /** Matches AccountReserve.id once known. */
  pluggyReserveId?: string;
  /** Created from a Pluggy reserve the user has not described yet, or gone from the bank's list. */
  needsReview?: boolean;
  /** Ended by the user: its history still counts, but it leaves the lists. */
  closed?: boolean;
  /** Withdrawals without a record that the user chose not to look for. */
  ignoredGap?: number;
  /** Both cofrinhos as they were before the user joined them, so that it can be undone. */
  joined?: { before: CofrinhoSnapshot; other: CofrinhoSnapshot };
}

/** What the user wants the money for. The dates are always worked out, never stored: see `goals.ts`. */
export type GoalKind = 'BUY' | 'SAVE' | 'DEBT';
export type PurchaseType = 'CAR' | 'MOTORCYCLE' | 'HOME' | 'TRIP' | 'DEVICE' | 'WORKS' | 'COURSE' | 'PARTY' | 'OTHER';

export interface Purchase {
  type: PurchaseType;
  /** Costs besides the price, paid once. */
  once: number;
  /** Costs of every month after it is bought. */
  after: number;
  tradeIn: number;
  payment: 'CASH' | 'INSTALLMENTS' | 'FINANCED';
  down: number;
  installments: number;
  /** % a month, only when financed. */
  rate: number;
  /** The price of a trip told by its parts. */
  trip?: { people: number; days: number; fare: number; daily: number };
}

/** A debt typed by hand, or a copy of the contract while `debtId` has none. */
export interface GoalDebt {
  installment: number;
  left: number;
  /** % a month. */
  rate: number;
}

export interface Goal {
  id: string;
  kind: GoalKind;
  name: string;
  /** What it costs, or how much to save. 0 for a debt. */
  price: number;
  purchase?: Purchase;
  debtId?: string;
  debt?: GoalDebt;
  /** What is already put aside for it. Without an amount, all that the cofrinho has left. */
  cofrinhos: { id: string; amount?: number }[];
  /** Whatever fits in the month, enough to be ready by a month, or the same every month. */
  pace: 'FREE' | 'DATE' | 'AMOUNT';
  by?: string; // YYYY-MM
  monthly?: number;
  /** In a tight month it still takes its part, instead of letting the date wait. */
  isFirm?: boolean;
}

/** What the user decided for a month, to be compared with what the bank shows after it. */
export interface MonthAgreement {
  month: string; // YYYY-MM
  /** Spending of a tag: what it was on average and what was agreed. */
  limits: { tagId: string; was: number; limit: number }[];
  /** How much each goal should receive, and the month it would be ready. */
  goals: { goalId: string; amount: number; end: string | null }[];
  /** Bills the user said would stop. The app cancels nothing: the closing looks for them. */
  cuts?: { id: string; name: string; amount: number }[];
}

/** How much and when: day of the month, or which working day of it. */
export interface IncomePayment {
  amount: number;
  day: number;
  isBusiness: boolean;
}

/** An income as the user confirmed it. */
export interface IncomePlan {
  id: string;
  name: string;
  /** What the bank calls who pays it. Empty when it was typed. */
  keys: string[];
  /** Every month, every two weeks, every week, or without a date. */
  rhythm: 'MONTH' | 'HALF' | 'WEEK' | 'LOOSE';
  /** A date it came or will come, to count the weeks from. */
  since?: string; // YYYY-MM-DD
  payments: IncomePayment[];
}

export interface SpendingEase {
  /** The part that will be gone at the end: 0.2 is 20% less. */
  cut: number;
  from: string; // YYYY-MM
  /** What the purchases took from a month back then. */
  was: number;
}

export interface PathPlan {
  /** By importance; the first is the one the app opens on. */
  goals: Goal[];
  order: 'TOGETHER' | 'ONE_BY_ONE';
  incomeVaries?: boolean;
  /** Before the incomes had days of their own. */
  payDay?: number;
  incomes?: IncomePlan[];
  /** Every month to investments. Absent: the average of the last months. */
  investing?: number;
  /** Purchases that fall little by little, from what they were when it was chosen. */
  ease?: SpendingEase;
  /** What was typed while no bank shows a whole month. What the bank shows takes its place. */
  typed?: { bills: { name: string; amount: number; essential: boolean }[]; habits: { name: string; amount: number }[] };
  /** One per month, oldest first. */
  agreements: MonthAgreement[];
}

/** Answers of the setup not confirmed yet, so that it can stop and go on later. Only the setup reads them. */
export interface SetupDraft {
  step: number;
  seen: number;
  answers: Record<string, unknown>;
}

export interface FinanceState {
  version: number;
  connections: PluggyItemConnection[];
  accounts: FinancialAccount[];
  transactions: Transaction[];
  buckets: BudgetBucket[];
  tags: Tag[];
  rules: ClassificationRule[];
  recurrences: RecurringTemplate[];
  /** Keys of the suggested recurrences the user refused. */
  dismissedRecurrences?: string[];
  /**
   * The first-connection setup: open, left for later, opened again by hand or finished.
   * Absent if never offered.
   */
  setup?: 'PENDING' | 'LATER' | 'REVIEW' | 'DONE';
  setupDraft?: SetupDraft;
  b3Positions: B3Position[];
  b3Dividends: B3DividendEvent[];
  debts: DebtContract[];
  benchmarks: BenchmarkPoint[];
  preferences: UserPreferences;
  merchantMemory?: MerchantMemoryEntry[];
  cofrinhos?: CofrinhoSnapshot[];
  /** Goals and what was agreed about the months. Absent until the user has one. */
  path?: PathPlan;
  /** Bank ids of transactions the user deleted, so that a sync does not bring them back. */
  deletedPluggyTransactionIds?: string[];
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'info' | 'warning' | 'error';
}

export type TransactionFlowScope = 'ALL' | 'INCOME' | 'EXPENSE' | 'INVESTMENTS';

export interface TransactionFilterPreset {
  search?: string;
  type?: TransactionType | 'ALL';
  flowScope?: TransactionFlowScope;
  month?: string;
  accountId?: string | 'ALL';
  bucketId?: string | 'ALL' | 'UNCATEGORIZED';
  tagId?: string | 'ALL' | 'UNTAGGED';
  includeInternal?: boolean;
  includeHidden?: boolean;
  date?: string;
  /** Only what waits for an answer of the user, in every month. */
  needsReview?: boolean;
  /** Exactly these, of any month: what an item of Home is made of. */
  only?: {
    label: string;
    ids: string[];
    /** Set when they are what was saved or invested; `yielded` completes the amount on Home. */
    put?: { kind: 'SAVED' | 'INVESTED'; yielded: number };
  };
}
