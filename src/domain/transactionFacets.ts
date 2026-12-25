import type { CashFlowKind } from './calculations';
import type { Transaction, TransactionFilterPreset, TransactionFlowScope, TransactionType } from './types';

export interface TxFilters {
  search: string;
  type: TransactionType | 'ALL';
  flowScope: TransactionFlowScope;
  accountId: string | 'ALL';
  bucketId: string | 'ALL' | 'UNCATEGORIZED';
  tagId: string | 'ALL' | 'UNTAGGED';
  includeInternal: boolean;
  includeHidden: boolean;
  needsReview: boolean;
  date: string;
  only: NonNullable<TransactionFilterPreset['only']> | null;
}

export const DEFAULT_FILTERS: TxFilters = {
  search: '',
  type: 'ALL',
  flowScope: 'ALL',
  accountId: 'ALL',
  bucketId: 'ALL',
  tagId: 'ALL',
  includeInternal: false,
  includeHidden: false,
  needsReview: false,
  date: '',
  only: null,
};

const FLOW_SCOPE_KINDS: Record<Exclude<TransactionFlowScope, 'ALL'>, CashFlowKind[]> = {
  INCOME: ['INCOME'],
  EXPENSE: ['EXPENSE', 'REFUND'],
  INVESTMENTS: ['APORTE', 'RESGATE'],
};

/** Money between the user's own accounts comes from the bank as an entry or an exit. */
export function isOfType(tx: Transaction, type: TxFilters['type']): boolean {
  if (type === 'ALL') return true;
  return type === 'TRANSFER' ? tx.type === 'TRANSFER' || tx.isInternalTransfer : tx.type === type;
}

export type FacetId = 'type' | 'accountId' | 'bucketId' | 'tagId';

export interface FilterContext {
  kindOf: (tx: Transaction) => CashFlowKind | undefined;
  /** The search is a code and already chose the transactions. */
  isCode: boolean;
}

/** Whether a transaction passes every filter, leaving out `except`. */
export function matchesFilters(tx: Transaction, filters: TxFilters, context: FilterContext, except?: FacetId): boolean {
  const query = filters.search.trim().toLowerCase();
  if (query && !context.isCode && !tx.description.toLowerCase().includes(query)) return false;
  if (except !== 'type' && !isOfType(tx, filters.type)) return false;
  if (filters.flowScope !== 'ALL') {
    const kind = context.kindOf(tx);
    if (!kind || !FLOW_SCOPE_KINDS[filters.flowScope].includes(kind)) return false;
  }
  if (except !== 'accountId' && filters.accountId !== 'ALL' && tx.accountId !== filters.accountId) return false;
  if (except !== 'bucketId' && filters.bucketId !== 'ALL') {
    if (filters.bucketId === 'UNCATEGORIZED' ? tx.type === 'INCOME' || tx.bucketId !== null : tx.bucketId !== filters.bucketId) {
      return false;
    }
  }
  if (except !== 'tagId' && filters.tagId !== 'ALL') {
    if (filters.tagId === 'UNTAGGED' ? tx.tagIds.length > 0 : !tx.tagIds.includes(filters.tagId)) return false;
  }
  return !filters.date || tx.date === filters.date;
}

/** For each choice of a filter, the transactions the list would have with it. */
export type Facets = Record<FacetId, ReadonlyMap<string, Transaction[]>>;

export function getFacets(candidates: readonly Transaction[], filters: TxFilters, context: FilterContext): Facets {
  const group = (id: FacetId, keysOf: (tx: Transaction) => string[]) => {
    const map = new Map<string, Transaction[]>();
    for (const tx of candidates) {
      if (!matchesFilters(tx, filters, context, id)) continue;
      for (const key of keysOf(tx)) map.set(key, [...(map.get(key) ?? []), tx]);
    }
    return map;
  };
  return {
    type: group('type', (tx) => (['INCOME', 'EXPENSE', 'TRANSFER'] as const).filter((type) => isOfType(tx, type))),
    accountId: group('accountId', (tx) => [tx.accountId]),
    bucketId: group('bucketId', (tx) => (tx.bucketId !== null ? [tx.bucketId] : tx.type === 'INCOME' ? [] : ['UNCATEGORIZED'])),
    tagId: group('tagId', (tx) => (tx.tagIds.length > 0 ? tx.tagIds : ['UNTAGGED'])),
  };
}
