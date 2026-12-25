import { isCardRefund } from './calculations';
import type { BudgetBucket, FinancialAccount, Tag, Transaction, TransactionType } from './types';

/** Which lists serve a transaction: money in or money out. */
export type Direction = 'INCOME' | 'EXPENSE';

export function getDirection(type: TransactionType): Direction {
  return type === 'INCOME' ? 'INCOME' : 'EXPENSE';
}

/** A card refund gives spending back, so it carries the tags of the purchase. */
export function getTransactionDirection(tx: Transaction, accounts: FinancialAccount[]): Direction {
  return isCardRefund(tx, accounts) ? 'EXPENSE' : getDirection(tx.type);
}

export function isTagFor(tag: Tag, direction: Direction | null): boolean {
  return !direction || !tag.scope || tag.scope === 'BOTH' || tag.scope === direction;
}

/**
 * Tags to offer; null offers all. Those in `keep` are already in use, and hiding them would
 * make the transaction look untagged.
 */
export function getTagsFor(tags: Tag[], direction: Direction | null, keep: readonly string[] = []): Tag[] {
  return tags.filter((tag) => keep.includes(tag.id) || isTagFor(tag, direction));
}

/** Buckets only receive money that goes out. */
export function getBucketsFor(buckets: BudgetBucket[], direction: Direction | null): BudgetBucket[] {
  return direction === 'INCOME' ? [] : buckets;
}
