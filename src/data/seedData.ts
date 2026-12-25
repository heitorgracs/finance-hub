import type {
  B3DividendEvent,
  B3Position,
  BenchmarkPoint,
  BudgetBucket,
  ClassificationRule,
  DebtContract,
  FinancialAccount,
  FinanceState,
  PluggyItemConnection,
  RecurringTemplate,
  Tag,
  Transaction,
  UserPreferences,
} from '../domain/types';
import { getMonthShortLabel, round2, shiftMonth } from '../domain/calculations';
import { DEFAULT_BUDGET_BUCKETS, DEFAULT_TAGS, STATE_VERSION } from './defaults';


const INITIAL_SYNC_TS = '2026-12-21T09:15:00.000Z';

const SEED_CONNECTIONS: PluggyItemConnection[] = [
  {
    id: 'conn-nubank',
    connectorId: 212,
    institutionName: 'Nubank',
    category: 'BANK',
    status: 'UPDATED',
    lastSyncedAt: INITIAL_SYNC_TS,
    brandColor: '#820AD1',
  },
  {
    id: 'conn-inter',
    connectorId: 204,
    institutionName: 'Inter',
    category: 'BANK',
    status: 'UPDATED',
    lastSyncedAt: INITIAL_SYNC_TS,
    brandColor: '#FF7A00',
  },
  {
    id: 'conn-mp',
    connectorId: 215,
    institutionName: 'Mercado Pago',
    category: 'BANK',
    status: 'UPDATED',
    lastSyncedAt: INITIAL_SYNC_TS,
    brandColor: '#009EE3',
  },
  {
    id: 'conn-btg',
    connectorId: 208,
    institutionName: 'BTG Pactual',
    category: 'BROKERAGE',
    status: 'UPDATED',
    lastSyncedAt: INITIAL_SYNC_TS,
    brandColor: '#1E3A5F',
  },
];

const SEED_ACCOUNTS: FinancialAccount[] = [
  {
    id: 'acc-nubank-checking',
    itemId: 'conn-nubank',
    pluggyAccountId: 'plg-acc-nu-01',
    institutionName: 'Nubank',
    name: 'NuConta Principal',
    type: 'CHECKING',
    maskedNumber: '•••• 4821',
    availableBalance: 8420.5,
    reservesBalance: 18500.0,
    reservesCount: 3,
    accentColor: '#820AD1',
    lastSyncedAt: INITIAL_SYNC_TS,
  },
  {
    id: 'acc-inter-checking',
    itemId: 'conn-inter',
    pluggyAccountId: 'plg-acc-int-01',
    institutionName: 'Inter',
    name: 'Conta Digital Inter',
    type: 'CHECKING',
    maskedNumber: '•••• 9104',
    availableBalance: 4185.2,
    reservesBalance: 6200.0,
    reservesCount: 2,
    accentColor: '#FF7A00',
    lastSyncedAt: INITIAL_SYNC_TS,
  },
  {
    id: 'acc-mp-checking',
    itemId: 'conn-mp',
    pluggyAccountId: 'plg-acc-mp-01',
    institutionName: 'Mercado Pago',
    name: 'Conta Mercado Pago',
    type: 'CHECKING',
    maskedNumber: '•••• 3745',
    availableBalance: 1890.3,
    reservesBalance: 2450.0,
    reservesCount: 1,
    accentColor: '#009EE3',
    lastSyncedAt: INITIAL_SYNC_TS,
  },
  {
    id: 'acc-nubank-card',
    itemId: 'conn-nubank',
    pluggyAccountId: 'plg-card-nu-01',
    institutionName: 'Nubank',
    name: 'Nubank Ultravioleta',
    type: 'CREDIT_CARD',
    maskedNumber: '•••• 8812',
    availableBalance: 0,
    reservesBalance: 0,
    reservesCount: 0,
    creditLimit: 24000,
    closingDay: 24,
    dueDay: 3,
    network: 'MASTERCARD',
    accentColor: '#820AD1',
    lastSyncedAt: INITIAL_SYNC_TS,
  },
  {
    id: 'acc-mp-card',
    itemId: 'conn-mp',
    pluggyAccountId: 'plg-card-mp-01',
    institutionName: 'Mercado Pago',
    name: 'Mercado Pago Visa',
    type: 'CREDIT_CARD',
    maskedNumber: '•••• 3745',
    availableBalance: 0,
    reservesBalance: 0,
    reservesCount: 0,
    creditLimit: 12000,
    closingDay: 21,
    dueDay: 1,
    network: 'VISA',
    accentColor: '#009EE3',
    lastSyncedAt: INITIAL_SYNC_TS,
  },
];

const SEED_RULES: ClassificationRule[] = [
  {
    id: 'rule-btg-aporte',
    name: 'PIX para BTG Pactual → Liberdade Financeira',
    enabled: true,
    priority: 1,
    match: {
      descriptionContains: 'btg pactual|corretora btg',
      transactionType: 'EXPENSE',
    },
    action: {
      setBucketId: 'freedom',
      addTagId: 'tag-aporte',
      setCashFlowCategory: 'APORTE',
    },
  },
  {
    id: 'rule-fatura-interna',
    name: 'Pagamento de fatura → Transferência Interna',
    enabled: true,
    priority: 2,
    match: {
      descriptionContains: 'pagamento de fatura|pagto fatura',
    },
    action: {
      markInternalTransfer: true,
      setCashFlowCategory: 'INTERNAL',
    },
  },
  {
    id: 'rule-delivery',
    name: 'Delivery (iFood / Rappi) → Conforto',
    enabled: true,
    priority: 3,
    match: {
      descriptionContains: 'ifood|rappi|uber eats',
      transactionType: 'EXPENSE',
    },
    action: {
      setBucketId: 'comfort',
      addTagId: 'tag-alimentacao',
      setCashFlowCategory: 'CONSUMPTION',
    },
  },
  {
    id: 'rule-transporte',
    name: 'Uber / 99 / Combustível → Conforto',
    enabled: true,
    priority: 4,
    match: {
      descriptionContains: 'uber|99app|posto shell',
      transactionType: 'EXPENSE',
    },
    action: {
      setBucketId: 'comfort',
      addTagId: 'tag-transporte',
      setCashFlowCategory: 'CONSUMPTION',
    },
  },
  {
    id: 'rule-educacao',
    name: 'Cursos & Livros → Conhecimento',
    enabled: true,
    priority: 5,
    match: {
      descriptionContains: 'udemy|alura|amazon livros|coursera|o\'reilly',
      transactionType: 'EXPENSE',
    },
    action: {
      setBucketId: 'knowledge',
      addTagId: 'tag-educacao',
      setCashFlowCategory: 'CONSUMPTION',
    },
  },
];

const SEED_RECURRENCES: RecurringTemplate[] = [
  {
    id: 'rec-salario',
    description: 'Salário Mensal — Horizonte Tech',
    amount: 12500,
    type: 'INCOME',
    dayOfMonth: 5,
    accountId: 'acc-nubank-checking',
    bucketId: null,
    tagIds: ['tag-salario'],
    enabled: true,
    lastGeneratedMonth: '2026-12',
  },
  {
    id: 'rec-aluguel',
    description: 'Aluguel + Condomínio — Vila Mariana',
    amount: 2850,
    type: 'EXPENSE',
    dayOfMonth: 7,
    accountId: 'acc-nubank-checking',
    bucketId: 'fixed',
    tagIds: ['tag-moradia'],
    cashFlowCategory: 'CONSUMPTION',
    enabled: true,
    lastGeneratedMonth: '2026-12',
  },
  {
    id: 'rec-internet',
    description: 'Vivo Fibra 600MB + Energia Enel',
    amount: 398,
    type: 'EXPENSE',
    dayOfMonth: 10,
    accountId: 'acc-inter-checking',
    bucketId: 'fixed',
    tagIds: ['tag-moradia'],
    cashFlowCategory: 'CONSUMPTION',
    enabled: true,
    lastGeneratedMonth: '2026-12',
  },
  {
    id: 'rec-academia',
    description: 'Smart Fit Black',
    amount: 149.9,
    type: 'EXPENSE',
    dayOfMonth: 12,
    accountId: 'acc-nubank-card',
    bucketId: 'fixed',
    tagIds: ['tag-saude'],
    cashFlowCategory: 'CONSUMPTION',
    enabled: true,
    lastGeneratedMonth: '2026-12',
  },
  {
    id: 'rec-assinaturas',
    description: 'Spotify Duo + iCloud+ + YouTube Premium',
    amount: 112.8,
    type: 'EXPENSE',
    dayOfMonth: 15,
    accountId: 'acc-mp-card',
    bucketId: 'comfort',
    tagIds: ['tag-assinaturas'],
    cashFlowCategory: 'CONSUMPTION',
    enabled: true,
    lastGeneratedMonth: '2026-12',
  },
  {
    id: 'rec-aporte',
    description: 'PIX Aporte Mensal — BTG Pactual',
    amount: 3400,
    type: 'EXPENSE',
    dayOfMonth: 6,
    accountId: 'acc-nubank-checking',
    bucketId: 'freedom',
    tagIds: ['tag-aporte'],
    cashFlowCategory: 'APORTE',
    enabled: true,
    lastGeneratedMonth: '2026-12',
  },
];

const SEED_DEBTS: DebtContract[] = [
  {
    id: 'debt-veiculo-inter',
    pluggyLoanId: 'plg-loan-001',
    institutionName: 'Inter',
    name: 'Financiamento Veículo — Honda HR-V',
    category: 'FINANCING',
    originalAmount: 68000,
    remainingBalance: 27450,
    monthlyInstallment: 1580,
    interestRateMonthly: 1.19,
    totalInstallments: 48,
    paidInstallments: 29,
    startDate: '2024-07-15',
    nextDueDate: '2027-01-15',
    status: 'ACTIVE',
    notes: 'Parcelas em débito automático na Conta Digital Inter. Desconto para amortização antecipada disponível.',
  },
];

const SEED_B3_POSITIONS: B3Position[] = [
  {
    id: 'pos-bbse3',
    pluggyInvestmentId: 'plg-inv-bbse3',
    ticker: 'BBSE3',
    name: 'BB Seguridade ON',
    assetClass: 'ACAO',
    brokerName: 'BTG Pactual',
    quantity: 520,
    averagePrice: 31.8,
    currentPrice: 37.45,
    grossValue: 19474.0,
    netValue: 19474.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-vivt3',
    pluggyInvestmentId: 'plg-inv-vivt3',
    ticker: 'VIVT3',
    name: 'Telefônica Brasil ON',
    assetClass: 'ACAO',
    brokerName: 'BTG Pactual',
    quantity: 310,
    averagePrice: 46.2,
    currentPrice: 52.8,
    grossValue: 16368.0,
    netValue: 16368.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-itub4',
    pluggyInvestmentId: 'plg-inv-itub4',
    ticker: 'ITUB4',
    name: 'Itaú Unibanco PN',
    assetClass: 'ACAO',
    brokerName: 'BTG Pactual',
    quantity: 480,
    averagePrice: 29.4,
    currentPrice: 34.9,
    grossValue: 16752.0,
    netValue: 16752.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-wege3',
    pluggyInvestmentId: 'plg-inv-wege3',
    ticker: 'WEGE3',
    name: 'WEG S.A. ON',
    assetClass: 'ACAO',
    brokerName: 'BTG Pactual',
    quantity: 280,
    averagePrice: 39.5,
    currentPrice: 51.2,
    grossValue: 14336.0,
    netValue: 14336.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-hglg11',
    pluggyInvestmentId: 'plg-inv-hglg11',
    ticker: 'HGLG11',
    name: 'CSHG Logística FII',
    assetClass: 'FII',
    brokerName: 'BTG Pactual',
    quantity: 110,
    averagePrice: 158.4,
    currentPrice: 162.8,
    grossValue: 17908.0,
    netValue: 17908.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-xpml11',
    pluggyInvestmentId: 'plg-inv-xpml11',
    ticker: 'XPML11',
    name: 'XP Malls FII',
    assetClass: 'FII',
    brokerName: 'BTG Pactual',
    quantity: 135,
    averagePrice: 109.2,
    currentPrice: 112.4,
    grossValue: 15174.0,
    netValue: 15174.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-mxrf11',
    pluggyInvestmentId: 'plg-inv-mxrf11',
    ticker: 'MXRF11',
    name: 'Maxi Renda FII',
    assetClass: 'FII',
    brokerName: 'BTG Pactual',
    quantity: 1050,
    averagePrice: 10.18,
    currentPrice: 10.04,
    grossValue: 10542.0,
    netValue: 10542.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-ivvb11',
    pluggyInvestmentId: 'plg-inv-ivvb11',
    ticker: 'IVVB11',
    name: 'iShares S&P 500 FIC ETF',
    assetClass: 'ETF',
    brokerName: 'BTG Pactual',
    quantity: 48,
    averagePrice: 312.5,
    currentPrice: 374.0,
    grossValue: 17952.0,
    netValue: 17952.0,
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-ipca2035',
    pluggyInvestmentId: 'plg-inv-ipca35',
    ticker: 'TESOURO IPCA+ 2035',
    name: 'Tesouro IPCA+ 2035 (NTN-B Principal)',
    assetClass: 'RENDA_FIXA',
    brokerName: 'BTG Pactual',
    quantity: 1,
    averagePrice: 18500.0,
    currentPrice: 21420.0,
    grossValue: 21980.0,
    netValue: 21420.0,
    accumulatedFixedYield: 2920.0,
    maturityDate: '2035-05-15',
    rateLabel: 'IPCA + 6,45% a.a.',
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-cdb-inter',
    pluggyInvestmentId: 'plg-inv-cdb-inter',
    ticker: 'CDB INTER 110% CDI',
    name: 'CDB Banco Inter 110% CDI',
    assetClass: 'RENDA_FIXA',
    brokerName: 'Inter',
    quantity: 1,
    averagePrice: 12000.0,
    currentPrice: 13640.0,
    grossValue: 13930.0,
    netValue: 13640.0,
    accumulatedFixedYield: 1640.0,
    maturityDate: '2027-04-18',
    rateLabel: '110% CDI',
    valuationDate: '2026-12-21',
  },
  {
    id: 'pos-lci-btg',
    pluggyInvestmentId: 'plg-inv-lci-btg',
    ticker: 'LCI BTG 94% CDI',
    name: 'LCI BTG Pactual 94% CDI (Isento IR)',
    assetClass: 'RENDA_FIXA',
    brokerName: 'BTG Pactual',
    quantity: 1,
    averagePrice: 10000.0,
    currentPrice: 11185.0,
    grossValue: 11185.0,
    netValue: 11185.0,
    accumulatedFixedYield: 1185.0,
    maturityDate: '2027-08-22',
    rateLabel: '94% CDI · Isento IR',
    valuationDate: '2026-12-21',
  },
];

function buildSeedBenchmarks(): BenchmarkPoint[] {
  const raw: Array<{ month: string; port: number; cdi: number; ibov: number }> = [
    { month: '2026-01', port: 1.42, cdi: 0.96, ibov: 1.85 },
    { month: '2026-02', port: 0.88, cdi: 0.84, ibov: -1.12 },
    { month: '2026-03', port: 1.65, cdi: 0.98, ibov: 2.4 },
    { month: '2026-04', port: 0.54, cdi: 0.92, ibov: -1.75 },
    { month: '2026-05', port: 1.38, cdi: 0.95, ibov: 1.6 },
    { month: '2026-06', port: 1.12, cdi: 0.91, ibov: 0.45 },
    { month: '2026-07', port: 1.74, cdi: 0.99, ibov: 2.95 },
    { month: '2026-08', port: 0.96, cdi: 0.94, ibov: -0.65 },
    { month: '2026-09', port: 1.29, cdi: 0.93, ibov: 1.15 },
    { month: '2026-10', port: 0.72, cdi: 0.97, ibov: -0.9 },
    { month: '2026-11', port: 1.48, cdi: 0.92, ibov: 1.35 },
    { month: '2026-12', port: 1.56, cdi: 0.96, ibov: 1.1 },
  ];

  let pAcc = 1;
  let cAcc = 1;
  let iAcc = 1;

  return raw.map((item) => {
    pAcc *= 1 + item.port / 100;
    cAcc *= 1 + item.cdi / 100;
    iAcc *= 1 + item.ibov / 100;

    return {
      month: item.month,
      label: getMonthShortLabel(item.month),
      portfolioMonthly: item.port,
      cdiMonthly: item.cdi,
      ibovMonthly: item.ibov,
      portfolioAccumulated: round2((pAcc - 1) * 100),
      cdiAccumulated: round2((cAcc - 1) * 100),
      ibovAccumulated: round2((iAcc - 1) * 100),
    };
  });
}

function buildSeedDividends(): B3DividendEvent[] {
  const events: B3DividendEvent[] = [];
  let seq = 1;

  for (let m = 1; m <= 12; m += 1) {
    const monthStr = `2026-${String(m).padStart(2, '0')}`;
    const growth = 1 + (m - 1) * 0.014;

    // Monthly FIIs
    events.push(
      {
        id: `div-${seq++}`,
        ticker: 'HGLG11',
        eventType: 'RENDIMENTO_FII',
        paymentDate: `${monthStr}-14`,
        netAmount: round2(121.0 * growth),
        reinvested: true,
      },
      {
        id: `div-${seq++}`,
        ticker: 'XPML11',
        eventType: 'RENDIMENTO_FII',
        paymentDate: `${monthStr}-22`,
        netAmount: round2(124.2 * growth),
        reinvested: true,
      },
      {
        id: `div-${seq++}`,
        ticker: 'MXRF11',
        eventType: 'RENDIMENTO_FII',
        paymentDate: `${monthStr}-15`,
        netAmount: round2(105.0 * growth),
        reinvested: m % 2 === 0,
      }
    );

    // Monthly JCP from ITUB4
    events.push({
      id: `div-${seq++}`,
      ticker: 'ITUB4',
      eventType: 'JCP',
      paymentDate: `${monthStr}-02`,
      netAmount: round2(m === 3 || m === 9 || m === 12 ? 218.4 : 44.8),
      reinvested: m === 12 || m === 9,
    });

    // Semi-annual / quarterly dividends
    if (m === 2 || m === 8) {
      events.push({
        id: `div-${seq++}`,
        ticker: 'BBSE3',
        eventType: 'DIVIDENDO',
        paymentDate: `${monthStr}-18`,
        netAmount: round2(m === 2 ? 785.0 : 842.0),
        reinvested: true,
      });
    }

    if (m === 4 || m === 7 || m === 10 || m === 12) {
      events.push({
        id: `div-${seq++}`,
        ticker: 'VIVT3',
        eventType: 'DIVIDENDO',
        paymentDate: `${monthStr}-19`,
        netAmount: round2(m === 12 ? 312.5 : 265.0),
        reinvested: m === 12 || m === 7,
      });
    }

    if (m === 3 || m === 6 || m === 11) {
      events.push({
        id: `div-${seq++}`,
        ticker: 'WEGE3',
        eventType: 'DIVIDENDO',
        paymentDate: `${monthStr}-21`,
        netAmount: round2(168.0 + m * 4.5),
        reinvested: true,
      });
    }
  }

  return events;
}

function buildSeedTransactions(): Transaction[] {
  const txs: Transaction[] = [];
  let seq = 1;

  const nextId = () => `tx-${String(seq++).padStart(4, '0')}`;

  const b3Assets = ['BBSE3', 'ITUB4', 'HGLG11', 'IVVB11', 'WEGE3', 'VIVT3'];

  // Monthly transactions across 2026-01 .. 2026-12
  for (let m = 1; m <= 12; m += 1) {
    const monthStr = `2026-${String(m).padStart(2, '0')}`;
    const isDec = m === 12;
    const varFactor = ((m * 7) % 5) - 2; // deterministic -2..+2

    // 1. Salary (Income)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-sal-${m}`,
      accountId: 'acc-nubank-checking',
      description: 'Salário Mensal — Horizonte Tech',
      amount: 12500,
      type: 'INCOME',
      date: `${monthStr}-05`,
      bucketId: null,
      tagIds: ['tag-salario'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      recurrenceId: 'rec-salario',
    });

    // 2. Freelance / Consulting income (10 of 12 months, higher in Dec)
    if (m !== 2 && m !== 7) {
      txs.push({
        id: nextId(),
        pluggyTransactionId: `plg-tx-frl-${m}`,
        accountId: 'acc-inter-checking',
        description: isDec
          ? 'Consultoria Arquitetura Cloud + Bônus Anual'
          : 'Consultoria Arquitetura Front-end',
        amount: isDec ? 3450 : round2(2150 + varFactor * 180),
        type: 'INCOME',
        date: `${monthStr}-18`,
        bucketId: null,
        tagIds: ['tag-freelance'],
        isInternalTransfer: false,
        isHiddenFromReports: false,
      });
    }

    // 3. Rent + Condo (Fixed)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-rent-${m}`,
      accountId: 'acc-nubank-checking',
      description: 'Aluguel + Condomínio — Vila Mariana',
      amount: 2850,
      type: 'EXPENSE',
      date: `${monthStr}-07`,
      bucketId: 'fixed',
      tagIds: ['tag-moradia'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
      recurrenceId: 'rec-aluguel',
    });

    // 4. Utilities (Fixed)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-util-${m}`,
      accountId: 'acc-inter-checking',
      description: 'Vivo Fibra 600MB + Energia Enel',
      amount: round2(398 + varFactor * 14.5),
      type: 'EXPENSE',
      date: `${monthStr}-10`,
      bucketId: 'fixed',
      tagIds: ['tag-moradia'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
      recurrenceId: 'rec-internet',
    });

    // 5. Supermarket 1 (Fixed)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-mkt1-${m}`,
      accountId: 'acc-nubank-card',
      description: 'Pão de Açúcar — Compras do Mês',
      amount: round2(582.4 + varFactor * 28.2),
      type: 'EXPENSE',
      date: `${monthStr}-08`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'fixed',
      tagIds: ['tag-mercado'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 6. Supermarket 2 (Fixed)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-mkt2-${m}`,
      accountId: 'acc-mp-card',
      description: 'Hortifruti Natural da Terra',
      amount: round2(289.9 + varFactor * 19.4),
      type: 'EXPENSE',
      date: `${monthStr}-19`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'fixed',
      tagIds: ['tag-mercado'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 7. Gym (Fixed)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-gym-${m}`,
      accountId: 'acc-nubank-card',
      description: 'Smart Fit Black',
      amount: 149.9,
      type: 'EXPENSE',
      date: `${monthStr}-12`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'fixed',
      tagIds: ['tag-saude'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
      recurrenceId: 'rec-academia',
    });

    // 8. iFood Delivery 1 (Comfort)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-if1-${m}`,
      accountId: 'acc-nubank-card',
      description: 'iFood — Jantar Japonês',
      amount: round2(158.9 + (isDec ? 65 : varFactor * 12)),
      type: 'EXPENSE',
      date: `${monthStr}-04`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'comfort',
      tagIds: ['tag-alimentacao'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 9. iFood Delivery 2 (Comfort)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-if2-${m}`,
      accountId: 'acc-mp-card',
      description: 'iFood — Almoço & Café Especial',
      amount: round2(132.5 + (isDec ? 92 : varFactor * 10)),
      type: 'EXPENSE',
      date: `${monthStr}-16`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'comfort',
      tagIds: ['tag-alimentacao'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 10. Uber & Fuel (Comfort)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-trp-${m}`,
      accountId: 'acc-mp-card',
      description: 'Uber + Posto Shell V-Power',
      amount: round2(412.0 + (isDec ? 145 : varFactor * 32)),
      type: 'EXPENSE',
      date: `${monthStr}-14`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'comfort',
      tagIds: ['tag-transporte'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 11. Streaming & Digital Subscriptions (Comfort)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-sub-${m}`,
      accountId: 'acc-mp-card',
      description: 'Spotify Duo + iCloud+ + YouTube Premium',
      amount: 112.8,
      type: 'EXPENSE',
      date: `${monthStr}-15`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'comfort',
      tagIds: ['tag-assinaturas'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
      recurrenceId: 'rec-assinaturas',
    });

    // 12. Comfort shopping / home upgrades (makes Dec slightly exceed Comfort bucket)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-shp-${m}`,
      accountId: 'acc-nubank-card',
      description: isDec
        ? 'Presentes de Natal — Shopping Iguatemi'
        : 'Amazon Brasil — Casa & Escritório',
      amount: isDec ? 585.0 : round2(240 + Math.abs(varFactor) * 45),
      type: 'EXPENSE',
      date: `${monthStr}-20`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'comfort',
      tagIds: ['tag-compras'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 13. Pleasures: Restaurant / Cinema / Weekend
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-pl1-${m}`,
      accountId: 'acc-nubank-card',
      description: isDec
        ? 'Restaurante A Figueira Rubaiyat — Confraternização'
        : 'Bistrô & Vinho — Final de Semana',
      amount: isDec ? 492.0 : round2(365 + varFactor * 35),
      type: 'EXPENSE',
      date: `${monthStr}-13`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'pleasures',
      tagIds: ['tag-lazer'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 14. Pleasures 2
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-pl2-${m}`,
      accountId: 'acc-mp-card',
      description: 'Cinemark Prime + Café Cultural',
      amount: round2(186.5 + Math.abs(varFactor) * 24),
      type: 'EXPENSE',
      date: `${monthStr}-23`,
      invoiceMonth: shiftMonth(monthStr, 2), // bought after MP closing day 21 -> one bill later
      bucketId: 'pleasures',
      tagIds: ['tag-lazer'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 15. Knowledge (Courses / Books)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-knw-${m}`,
      accountId: 'acc-nubank-card',
      description:
        m % 2 === 0
          ? 'Alura Pro + Amazon Livros Finanças'
          : 'Udemy & O\'Reilly — Engenharia de Software',
      amount: round2(348.0 + (m % 3) * 65),
      type: 'EXPENSE',
      date: `${monthStr}-11`,
      invoiceMonth: shiftMonth(monthStr, 1),
      bucketId: 'knowledge',
      tagIds: ['tag-educacao'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });

    // 16. Aporte Liberdade Financeira (BTG Pactual — reconciled with B3)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-apt-${m}`,
      accountId: 'acc-nubank-checking',
      description: `PIX Aporte Mensal — BTG Pactual (${b3Assets[m % b3Assets.length]})`,
      amount: isDec ? 3850 : round2(3150 + (m % 4) * 150),
      type: 'EXPENSE',
      date: `${monthStr}-06`,
      bucketId: 'freedom',
      tagIds: ['tag-aporte'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'APORTE',
      reconciledB3Asset: b3Assets[m % b3Assets.length],
      recurrenceId: 'rec-aporte',
    });

    // 17. Aporte Metas (Caixinha / CDB Inter)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-gol-${m}`,
      accountId: 'acc-inter-checking',
      description: 'Aplicação CDB Liquidez — Meta Viagem 2027',
      amount: isDec ? 1950 : round2(1450 + (m % 3) * 120),
      type: 'EXPENSE',
      date: `${monthStr}-09`,
      bucketId: 'goals',
      tagIds: ['tag-reserva'],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'APORTE',
      reconciledB3Asset: 'CDB INTER 110% CDI',
    });

    // 18. Credit card bill payment (Internal transfer — excluded from reports)
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-fat-${m}`,
      accountId: 'acc-nubank-checking',
      description: 'Pagamento de Fatura — Nubank Ultravioleta',
      amount: round2(2480 + varFactor * 110),
      type: 'TRANSFER',
      date: `${monthStr}-03`,
      bucketId: null,
      tagIds: [],
      isInternalTransfer: true,
      isHiddenFromReports: false,
      cashFlowCategory: 'INTERNAL',
      notes: 'Transferência interna entre conta corrente e cartão de crédito.',
    });

    // Occasional redemption (Resgate) in May, Sept, and Dec so B3 bridge & budget show net aportes accurately
    if (m === 5 || m === 9 || m === 12) {
      txs.push({
        id: nextId(),
        pluggyTransactionId: `plg-tx-rsg-${m}`,
        accountId: 'acc-inter-checking',
        description:
          m === 12
            ? 'Resgate Parcial Meta — Passagens Fim de Ano'
            : 'Resgate Pontual — Reserva Metas',
        amount: m === 12 ? 450 : 600,
        type: 'INCOME',
        date: `${monthStr}-17`,
        bucketId: 'goals',
        tagIds: ['tag-reserva'],
        isInternalTransfer: false,
        isHiddenFromReports: false,
        cashFlowCategory: 'RESGATE',
      });
    }
  }

  // Installment Series 1: MacBook Air M4 (12x R$ 649.90 on Nubank Ultravioleta, Sep 2026 .. Aug 2027)
  // Dec 2026 is installment 4/12!
  const macbookGroupId = 'inst-macbook-m4';
  for (let i = 0; i < 12; i += 1) {
    const instMonth = shiftMonth('2026-09', i);
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-mac-${i + 1}`,
      accountId: 'acc-nubank-card',
      description: `Apple Store Brasil — MacBook Air M4 (${i + 1}/12)`,
      amount: 649.9,
      type: 'EXPENSE',
      date: `${instMonth}-09`,
      invoiceMonth: shiftMonth(instMonth, 1),
      bucketId: 'comfort',
      tagIds: ['tag-tecnologia'],
      installment: { current: i + 1, total: 12, groupId: macbookGroupId },
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });
  }

  // Installment Series 2: LATAM Flight (6x R$ 418.50 on Mercado Pago Visa, Nov 2026 .. Apr 2027)
  // Dec 2026 is installment 2/6!
  const latamGroupId = 'inst-latam-ferias';
  for (let i = 0; i < 6; i += 1) {
    const instMonth = shiftMonth('2026-11', i);
    txs.push({
      id: nextId(),
      pluggyTransactionId: `plg-tx-latam-${i + 1}`,
      accountId: 'acc-mp-card',
      description: `LATAM Linhas Aéreas — Férias (${i + 1}/6)`,
      amount: 418.5,
      type: 'EXPENSE',
      date: `${instMonth}-11`,
      invoiceMonth: shiftMonth(instMonth, 1),
      bucketId: 'pleasures',
      tagIds: ['tag-lazer'],
      installment: { current: i + 1, total: 6, groupId: latamGroupId },
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    });
  }

  // Intentional 2026-12 triage items (uncategorized & untagged) so BudgetPage + HomePage Sem Tags work immediately
  txs.push(
    {
      id: nextId(),
      pluggyTransactionId: 'plg-tx-triage-1',
      accountId: 'acc-nubank-checking',
      description: 'PIX — Padaria Bella Paulista',
      amount: 68.4,
      type: 'EXPENSE',
      date: '2026-12-19',
      bucketId: null,
      tagIds: [],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    },
    {
      id: nextId(),
      pluggyTransactionId: 'plg-tx-triage-2',
      accountId: 'acc-nubank-card',
      description: 'Drogasil — Farmácia Vila Mariana',
      amount: 114.9,
      type: 'EXPENSE',
      date: '2026-12-18',
      invoiceMonth: '2027-01',
      bucketId: null,
      tagIds: [],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    },
    {
      id: nextId(),
      pluggyTransactionId: 'plg-tx-triage-3',
      accountId: 'acc-mp-checking',
      description: 'Estapar — Estacionamento Shopping',
      amount: 42.0,
      type: 'EXPENSE',
      date: '2026-12-20',
      bucketId: null,
      tagIds: [],
      isInternalTransfer: false,
      isHiddenFromReports: false,
      cashFlowCategory: 'CONSUMPTION',
    },
    // Ignored / hidden card transaction so InvoicesPage toggle "Incluir transações ignoradas" reveals real data
    {
      id: nextId(),
      pluggyTransactionId: 'plg-tx-ignored-1',
      accountId: 'acc-mp-card',
      description: 'Cobrança duplicada em estorno — Mercado Livre',
      amount: 189.9,
      type: 'EXPENSE',
      date: '2026-12-16',
      invoiceMonth: '2027-01',
      bucketId: null,
      tagIds: ['tag-compras'],
      isInternalTransfer: false,
      isHiddenFromReports: true,
      cashFlowCategory: 'CONSUMPTION',
      notes: 'Ocultada dos relatórios aguardando crédito de estorno da bandeira.',
    }
  );

  // Sort newest first
  return txs.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

const DEFAULT_PREFERENCES: UserPreferences = {
  userName: 'Ana',
  referenceMonthlyIncome: 14500,
  budgetMode: 'PERCENT',
  financialMonthStartDay: 1,
  creditCardReferenceMode: 'purchase_month',
  autoClassifyOnSync: true,
};

/** Invented data for tests and for the demo mode only. The real app and server never load it. */
export function createSeedState(): FinanceState {
  return {
    version: STATE_VERSION,
    connections: SEED_CONNECTIONS.map((c) => ({ ...c })),
    accounts: SEED_ACCOUNTS.map((a) => ({ ...a })),
    transactions: buildSeedTransactions(),
    buckets: DEFAULT_BUDGET_BUCKETS.map((b) => ({ ...b })),
    tags: DEFAULT_TAGS.map((t) => ({ ...t })),
    rules: SEED_RULES.map((r) => ({
      ...r,
      match: { ...r.match },
      action: { ...r.action },
    })),
    recurrences: SEED_RECURRENCES.map((rec) => ({
      ...rec,
      tagIds: [...rec.tagIds],
    })),
    b3Positions: SEED_B3_POSITIONS.map((p) => ({ ...p })),
    b3Dividends: buildSeedDividends(),
    debts: SEED_DEBTS.map((d) => ({ ...d })),
    benchmarks: buildSeedBenchmarks(),
    preferences: { ...DEFAULT_PREFERENCES },
  };
}
