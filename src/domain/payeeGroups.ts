import { round2 } from './calculations';
import { hasNoPayee, normalizeMerchantKey } from './merchantNormalizer';
import { getFullPayeeName, getPayeeText } from './recurrences';
import type { Transaction } from './types';

/** Payments to, or receipts from, the same name. */
export interface PayeeGroup {
  key: string;
  name: string;
  ids: string[];
  total: number;
  /** Months it appears in. */
  months: number;
  lastDate: string;
}

/** Without a name, two payments may be to different people: each is a key of its own. */
export const getPayeeKey = (tx: Transaction): string =>
  (tx.bankPayee ? normalizeMerchantKey(tx.bankPayee) : hasNoPayee(tx.description) ? '' : getPayeeText(tx.description)) || tx.id;

export function groupByPayee(list: { tx: Transaction; amount: number }[]): (PayeeGroup & { items: Transaction[] })[] {
  const groups = new Map<string, PayeeGroup & { items: Transaction[] }>();
  for (const { tx, amount } of list) {
    const key = getPayeeKey(tx);
    const group = groups.get(key) ?? { key, name: '', ids: [], total: 0, months: 0, lastDate: '', items: [] };
    group.ids.push(tx.id);
    group.items.push(tx);
    group.total = round2(group.total + amount);
    if (tx.date > group.lastDate) {
      group.lastDate = tx.date;
      group.name = hasNoPayee(tx.description) ? (tx.bankPayee ?? tx.description) : getFullPayeeName(tx);
    }
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, months: new Set(g.items.map((t) => t.date.slice(0, 7))).size }))
    .sort((a, b) => b.total - a.total);
}
