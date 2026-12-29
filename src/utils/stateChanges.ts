/**
 * What changed between two states, instead of the whole state. With twenty years of data the
 * whole is 40 MB, and an edit is one transaction: the server stores, and the two sides send, only that.
 */
import type { FinanceState, Transaction } from '../domain/types';

/** At this index of the list before, these ids leave and these transactions enter. */
export type TransactionSplice = [start: number, removed: string[], added: Transaction[]];

export interface StateChanges {
  /** The fields other than the transactions, whole, when something in them changed. */
  set: Partial<Omit<FinanceState, 'transactions'>>;
  unset: string[];
  /** How many transactions there were. */
  size: number;
  /** In order, without touching each other. */
  transactions: TransactionSplice[];
}

type Dict = Record<string, unknown>;

/** Equal once stored: a key without a value is the same as no key. Parts shared by both cost nothing. */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!isSame(a[i], b[i])) return false;
    return true;
  }
  for (const key in a) if (!isSame((a as Dict)[key], (b as Dict)[key])) return false;
  for (const key in b) if ((a as Dict)[key] === undefined && (b as Dict)[key] !== undefined) return false;
  return true;
}

export function diffTransactions(before: readonly Transaction[], after: readonly Transaction[]): TransactionSplice[] {
  const splices: TransactionSplice[] = [];
  let i = 0;
  let j = 0;
  const change = (removes: boolean, adds: boolean) => {
    let last = splices.at(-1);
    if (!last || last[0] + last[1].length !== i) splices.push((last = [i, [], []]));
    if (removes) last[1].push(before[i++].id);
    if (adds) last[2].push(after[j++]);
  };

  const walkTogether = (endBefore: number, endAfter: number) => {
    while (i < endBefore && j < endAfter && before[i].id === after[j].id) {
      if (isSame(before[i], after[j])) {
        i += 1;
        j += 1;
      } else change(true, true);
    }
  };

  walkTogether(before.length, after.length);
  // Equal ends stay out of the index: almost every write is one edit or a few new ones at one end
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > i && endAfter > j && before[endBefore - 1].id === after[endAfter - 1].id) {
    endBefore -= 1;
    endAfter -= 1;
  }
  const placeBefore = new Map<string, number>();
  const placeAfter = new Map<string, number>();
  if (i < endBefore && j < endAfter) {
    for (let k = i; k < endBefore; k += 1) placeBefore.set(before[k].id, k);
    for (let k = j; k < endAfter; k += 1) placeAfter.set(after[k].id, k);
  }
  while (i < endBefore && j < endAfter) {
    const wasAt = placeBefore.get(after[j].id) ?? -1;
    const goesTo = placeAfter.get(before[i].id) ?? -1;
    if (wasAt < i) change(false, true);
    else if (goesTo < j) change(true, false);
    // Both exist further on: the one that moved the most is the one taken out of its place
    else if (goesTo - j >= wasAt - i) change(true, false);
    else change(false, true);
    walkTogether(endBefore, endAfter);
  }
  while (i < endBefore) change(true, false);
  while (j < endAfter) change(false, true);
  walkTogether(before.length, after.length);
  return splices;
}

/** The list with the changes, taking from `pick` what enters. The same list when there are none. */
export function spliceList<T>(list: T[], splices: readonly TransactionSplice[], pick: (splice: TransactionSplice, index: number) => T[]): T[] {
  if (splices.length === 0) return list;
  const next: T[] = [];
  let from = 0;
  splices.forEach((splice, index) => {
    for (; from < splice[0]; from += 1) next.push(list[from]);
    for (const item of pick(splice, index)) next.push(item);
    from += splice[1].length;
  });
  for (; from < list.length; from += 1) next.push(list[from]);
  return next;
}

export function getStateChanges(before: FinanceState, after: FinanceState): StateChanges {
  const { transactions: _old, ...restBefore } = before;
  const { transactions: _new, ...restAfter } = after;
  const set: Dict = {};
  for (const [key, value] of Object.entries(restAfter)) {
    if (value !== undefined && !isSame((restBefore as Dict)[key], value)) set[key] = value;
  }
  return {
    set,
    unset: Object.keys(restBefore).filter((key) => (restAfter as Dict)[key] === undefined),
    size: before.transactions.length,
    transactions: diffTransactions(before.transactions, after.transactions),
  };
}

export const isEmptyChange = (changes: StateChanges): boolean =>
  changes.transactions.length === 0 && changes.unset.length === 0 && Object.keys(changes.set).length === 0;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
export function isStateChanges(value: unknown): value is StateChanges {
  if (!isDict(value) || !isDict(value.set) || 'transactions' in value.set) return false;
  if (!Array.isArray(value.unset) || !Number.isInteger(value.size) || !Array.isArray(value.transactions)) return false;
  return value.transactions.every(
    (s) =>
      Array.isArray(s) &&
      Number.isInteger(s[0]) &&
      Array.isArray(s[1]) &&
      Array.isArray(s[2]) &&
      s[2].every((tx) => isDict(tx) && typeof tx.id === 'string')
  );
}

/** Null when the changes were made over another state: they must not be guessed into this one. */
export function applyStateChanges(state: FinanceState, changes: StateChanges): FinanceState | null {
  const { transactions } = state;
  if (transactions.length !== changes.size) return null;
  let from = 0;
  for (const [start, removed] of changes.transactions) {
    if (start < from || start + removed.length > transactions.length) return null;
    if (removed.some((id, k) => transactions[start + k].id !== id)) return null;
    from = start + removed.length;
  }
  const next: FinanceState = {
    ...state,
    ...changes.set,
    transactions: spliceList(transactions, changes.transactions, (splice) => splice[2]),
  };
  for (const key of changes.unset) if (key !== 'transactions') delete (next as unknown as Dict)[key];
  return next;
}
