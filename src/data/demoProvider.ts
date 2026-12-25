import type { B3Position, FinanceState, Transaction } from '../domain/types';
import { applyRulesToTransactions } from '../domain/rulesEngine';
import { getInvoiceMonthForDate, round2 } from '../domain/calculations';
import { todayIso } from '../domain/localDate';
import { readCachedState, writeCachedState } from './localCache';
import { createDemoState } from './demoState';
import type { B3SyncResult, FinanceDataProvider, PluggySyncResult } from './provider';
import { createSeedState } from './seedData';

const SIMULATED_PLUGGY_FEED: Array<{
  description: string;
  amount: number;
  type: 'EXPENSE' | 'INCOME';
  accountId: string;
  day: number;
}> = [
  {
    description: 'iFood — Café da Manhã Padaria',
    amount: 46.9,
    type: 'EXPENSE',
    accountId: 'acc-nubank-card',
    day: 21,
  },
  {
    description: 'Uber — Corrida Av. Paulista',
    amount: 34.5,
    type: 'EXPENSE',
    accountId: 'acc-mp-card',
    day: 21,
  },
  {
    description: 'PIX Aporte Extra — BTG Pactual',
    amount: 500.0,
    type: 'EXPENSE',
    accountId: 'acc-nubank-checking',
    day: 21,
  },
  {
    description: 'Amazon Livros — Psicologia Financeira',
    amount: 64.9,
    type: 'EXPENSE',
    accountId: 'acc-nubank-card',
    day: 22,
  },
  {
    description: 'Rappi — Mercado Express',
    amount: 89.4,
    type: 'EXPENSE',
    accountId: 'acc-mp-card',
    day: 22,
  },
  {
    description: 'Reembolso Cashback Ultravioleta',
    amount: 72.3,
    type: 'INCOME',
    accountId: 'acc-nubank-checking',
    day: 22,
  },
];

const SESSION_KEY = 'finance_hub_demo_state';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Invented data and simulated syncs, kept in the browser. Used by the offline test suite. */
export class DemoDataProvider implements FinanceDataProvider {
  private syncCounter = 0;

  load(): FinanceState {
    const cached = readCachedState();
    if (cached) return cached;
    const seed = createSeedState();
    writeCachedState(seed);
    return seed;
  }

  save(state: FinanceState): void {
    writeCachedState(state);
  }

  async syncPluggy(
    currentState: FinanceState,
    selectedMonth: string
  ): Promise<PluggySyncResult> {
    await sleep(380);

    const syncedAt = new Date().toISOString();
    const firstTemplate =
      SIMULATED_PLUGGY_FEED[this.syncCounter % SIMULATED_PLUGGY_FEED.length];
    const secondTemplate =
      SIMULATED_PLUGGY_FEED[(this.syncCounter + 1) % SIMULATED_PLUGGY_FEED.length];
    this.syncCounter += 2;

    const batchTemplates = [firstTemplate, secondTemplate];
    const stamp = Date.now();

    let addedTransactions: Transaction[] = batchTemplates.map((tpl, idx) => {
      const account = currentState.accounts.find((a) => a.id === tpl.accountId);
      const isCard = account?.type === 'CREDIT_CARD';
      const date = `${selectedMonth}-${String(tpl.day).padStart(2, '0')}`;

      return {
        id: `tx-sync-${stamp}-${idx}`,
        pluggyTransactionId: `plg-live-${stamp}-${idx}`,
        accountId: tpl.accountId,
        description: tpl.description,
        amount: tpl.amount,
        type: tpl.type,
        date,
        invoiceMonth: isCard ? getInvoiceMonthForDate(date, account) : undefined,
        bucketId: null,
        tagIds: [],
        isInternalTransfer: false,
        isHiddenFromReports: false,
        cashFlowCategory: tpl.type === 'EXPENSE' ? 'CONSUMPTION' : undefined,
      };
    });

    let classifiedCount = 0;
    if (currentState.preferences.autoClassifyOnSync) {
      const evaluated = applyRulesToTransactions(
        addedTransactions,
        currentState.rules,
        currentState.buckets
      );
      addedTransactions = evaluated.transactions;
      classifiedCount = evaluated.updatedCount;
    }

    const nextConnections = currentState.connections.map((conn) =>
      conn.category === 'BANK'
        ? { ...conn, status: 'UPDATED' as const, lastSyncedAt: syncedAt }
        : conn
    );

    const nextAccounts = currentState.accounts.map((acc) => {
      let delta = 0;
      for (const tx of addedTransactions) {
        if (tx.accountId === acc.id && acc.type !== 'CREDIT_CARD') {
          delta += tx.type === 'INCOME' ? tx.amount : -tx.amount;
        }
      }
      return {
        ...acc,
        availableBalance: round2(acc.availableBalance + delta),
        lastSyncedAt: syncedAt,
      };
    });

    const nextTransactions = [...addedTransactions, ...currentState.transactions].sort(
      (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
    );

    const nextState: FinanceState = {
      ...currentState,
      connections: nextConnections,
      accounts: nextAccounts,
      transactions: nextTransactions,
    };

    this.save(nextState);

    return {
      nextState,
      addedTransactions,
      classifiedCount,
      syncedAt,
    };
  }

  async syncB3(currentState: FinanceState): Promise<B3SyncResult> {
    await sleep(360);

    const syncedAt = new Date().toISOString();
    const todayDate = todayIso();

    // Deterministic gentle realistic quote variations (-0.45% to +0.85%)
    const deltas = [0.0042, -0.0021, 0.0065, 0.0034, -0.0018, 0.0051, 0.0022, 0.0074];
    const seedOffset = this.syncCounter;
    this.syncCounter += 1;

    const nextPositions: B3Position[] = currentState.b3Positions.map((pos, idx) => {
      if (pos.assetClass === 'RENDA_FIXA') {
        const dailyAccrual = 1.0004;
        const nextNet = round2(pos.netValue * dailyAccrual);
        const nextGross = round2(pos.grossValue * dailyAccrual);
        const addedYield = round2(nextNet - pos.netValue);
        return {
          ...pos,
          currentPrice: nextNet,
          grossValue: nextGross,
          netValue: nextNet,
          accumulatedFixedYield: round2((pos.accumulatedFixedYield ?? 0) + addedYield),
          valuationDate: todayDate,
        };
      }

      const delta = deltas[(idx + seedOffset) % deltas.length];
      const nextPrice = round2(pos.currentPrice * (1 + delta));
      const nextVal = round2(nextPrice * pos.quantity);
      return {
        ...pos,
        currentPrice: nextPrice,
        grossValue: nextVal,
        netValue: nextVal,
        valuationDate: todayDate,
      };
    });

    const nextConnections = currentState.connections.map((conn) =>
      conn.category === 'BROKERAGE' || conn.category === 'B3_DIRECT'
        ? { ...conn, status: 'UPDATED' as const, lastSyncedAt: syncedAt }
        : conn
    );

    const nextState: FinanceState = {
      ...currentState,
      connections: nextConnections,
      b3Positions: nextPositions,
    };

    this.save(nextState);

    return {
      nextState,
      updatedPositionsCount: nextPositions.length,
      syncedAt,
    };
  }

  resetToSeed(): FinanceState {
    const seed = createSeedState();
    this.save(seed);
    return seed;
  }
}

/** What a visitor sees: the same simulated bank, in this tab only and with dates up to today. */
export class DemoSessionProvider extends DemoDataProvider {
  load(): FinanceState {
    return readCachedState(window.sessionStorage, SESSION_KEY) ?? this.resetToSeed();
  }

  save(state: FinanceState): void {
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(state));
    } catch {
      // It only means the demonstration starts over when the page reloads
    }
  }

  async syncPluggy(currentState: FinanceState, _month: string): Promise<PluggySyncResult> {
    const today = todayIso();
    const result = await super.syncPluggy(currentState, today.slice(0, 7));
    const day = (tx: Transaction) => (tx.date > today ? { ...tx, date: today } : tx);
    const nextState = { ...result.nextState, transactions: result.nextState.transactions.map((t) => (t.installment ? t : day(t))) };
    this.save(nextState);
    return { ...result, addedTransactions: result.addedTransactions.map(day), nextState };
  }

  resetToSeed(): FinanceState {
    const state = createDemoState(todayIso());
    this.save(state);
    return state;
  }
}
