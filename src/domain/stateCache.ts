import type { FinanceState, Transaction } from './types';

/**
 * Results kept between calculations, so that an edit only redoes what it touched.
 *
 * The rule that keeps the numbers right: a state is never changed in place. Whoever changes a
 * transaction, an account or a list makes a new one, and a new state with it, because what is
 * kept is found by reference; asking the same objects again gives the old answer. What the
 * calculations give back is shared too, and must not be changed either.
 */

type WithTransactions = Pick<FinanceState, 'transactions'>;

/** Results kept for each key, and older values compared with a new one: today, a month ago, and a day of the replay. */
const VERSIONS = 4;
/** More different texts than this start over, so the memory has an end. */
const MAX_TEXTS = 200_000;

/** Keeps a result while the key exists and the other parts it was made from are the same. */
export function createKeeper<T>(): (key: object, parts: readonly unknown[], work: () => T) => T {
  const kept = new WeakMap<object, { parts: readonly unknown[]; value: T }[]>();
  return (key, parts, work) => {
    const list = kept.get(key) ?? [];
    const known = list.find((k) => k.parts.every((part, i) => part === parts[i]));
    if (known) return known.value;
    const value = work();
    kept.set(key, [{ parts, value }, ...list.slice(0, VERSIONS - 1)]);
    return value;
  };
}

/**
 * Works something out once for each state. Every write gives a new list of transactions, and with
 * it the result is lost; `partsOf` is whatever else it reads.
 */
export function keepByState<S extends WithTransactions, T>(
  work: (state: S) => T,
  partsOf: (state: S) => readonly unknown[] = () => []
): (state: S) => T {
  const keep = createKeeper<T>();
  return (state) =>
    keep(state.transactions, [state.transactions.length, ...partsOf(state)], () => work(state));
}

/** Reads each different text once. The same descriptions come back month after month. */
export function keepByText<T>(work: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    let value = known.get(text);
    if (value === undefined) {
      value = work(text);
      if (known.size >= MAX_TEXTS) known.clear();
      known.set(text, value);
    }
    return value;
  };
}

/** The value of a key, worked out the first time it is asked for. */
export function getOrAdd<K, V>(map: Map<K, V>, key: K, work: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = work();
    map.set(key, value);
  }
  return value;
}

export function groupBy<T, K>(list: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of list) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** How many items at the start of a sorted list pass the test. */
export function countStart<T>(list: readonly T[], passes: (item: T) => boolean): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (passes(list[middle])) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function isSameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const isSameMap = (a: ReadonlyMap<unknown, unknown>, b: ReadonlyMap<unknown, unknown>) =>
  a.size === b.size && isSameList([...a].flat(), [...b].flat());

/** Gives back the value of an earlier state when nothing in it changed, and with it all it led to. */
export function createSharer<T>(isSame: (a: T, b: T) => boolean): (value: T) => T {
  let recent: T[] = [];
  return (value) => {
    const shared = recent.find((older) => isSame(older, value)) ?? value;
    recent = [shared, ...recent.filter((older) => older !== shared)].slice(0, VERSIONS);
    return shared;
  };
}

/** The pieces each transaction was the first of, in the last states. */
const piecesByFirst = new WeakMap<Transaction, Transaction[][]>();

/**
 * The transactions cut where the month changes: a list sorted by date has one piece for each
 * month. A piece that did not change is the same list in the next state, so what was read from
 * it is still good; finding that out only compares references.
 */
const readPieces = keepByState(({ transactions }: WithTransactions) => {
  const pieces: Transaction[][] = [];
  for (let start = 0; start < transactions.length; ) {
    const first = transactions[start];
    const month = first.date.slice(0, 7);
    const known = piecesByFirst.get(first) ?? [];
    let piece = known.find((older) => {
      const next = transactions[start + older.length];
      return older.every((tx, i) => tx === transactions[start + i]) && !next?.date.startsWith(month);
    });
    if (!piece) {
      let end = start + 1;
      while (end < transactions.length && transactions[end].date.startsWith(month)) end++;
      piece = transactions.slice(start, end);
      piecesByFirst.set(first, [piece, ...known].slice(0, VERSIONS));
    }
    pieces.push(piece);
    start += piece.length;
  }
  return pieces;
});

/** For a list made by `cutAfter`: its pieces, and the list it was cut from. */
const cuts = new WeakMap<readonly Transaction[], { pieces: Transaction[][]; whole: Transaction[] }>();

const getPieces = (state: WithTransactions): Transaction[][] => cuts.get(state.transactions)?.pieces ?? readPieces(state);

const keepLastDay = createKeeper<string>();
const getLastDay = (piece: Transaction[]): string =>
  keepLastDay(piece, [], () => piece.reduce((last, tx) => (tx.date > last ? tx.date : last), ''));

/** The state as it was at the end of a day. Only the months after it, or cut by it, are made again. */
export function cutAfter<S extends WithTransactions>(state: S, day: string): S {
  const pieces = getPieces(state).flatMap((piece) => {
    if (getLastDay(piece) <= day) return [piece];
    const before = piece.filter((tx) => tx.date <= day);
    return before.length > 0 ? [before] : [];
  });
  const transactions = pieces.flat();
  cuts.set(transactions, { pieces, whole: getWhole(state).transactions });
  return { ...state, transactions };
}

/** The state before `cutAfter`, for what only looks at what came before a transaction. */
export function getWhole<S extends WithTransactions>(state: S): S {
  const cut = cuts.get(state.transactions);
  return cut ? { ...state, transactions: cut.whole } : state;
}

/** Groups the transactions of a state, each group in the order of the state. */
export function createGrouping(keyOf: (tx: Transaction) => string) {
  const keep = createKeeper<Map<string, Transaction[]>>();
  let recent: ReadonlyMap<string, readonly Transaction[]>[] = [];
  return keepByState((state: WithTransactions): ReadonlyMap<string, readonly Transaction[]> => {
    const parts = new Map<string, Transaction[][]>();
    for (const piece of getPieces(state)) {
      for (const [key, list] of keep(piece, [], () => groupBy(piece, keyOf))) getOrAdd(parts, key, () => []).push(list);
    }
    const groups = new Map<string, readonly Transaction[]>();
    for (const [key, lists] of parts) {
      const list = lists.length === 1 ? lists[0] : lists.flat();
      const older = recent.map((known) => known.get(key)).find((known) => known && isSameList(known, list));
      groups.set(key, older ?? list);
    }
    recent = [groups, ...recent].slice(0, VERSIONS);
    return groups;
  });
}

export const getTransactionsByAccount = createGrouping((tx) => tx.accountId);
/** By the month of the date, never of the bill. */
export const getTransactionsByMonth = createGrouping((tx) => tx.date.slice(0, 7));

/** Filters the transactions of a state. `parts` is everything else the test reads. */
export function createPicker<S extends WithTransactions, P extends readonly unknown[]>(
  createTest: (state: S, ...parts: P) => (tx: Transaction) => unknown
) {
  const keep = createKeeper<Transaction[]>();
  return (state: S, ...parts: P): Transaction[] => {
    const test = createTest(state, ...parts);
    return getPieces(state).flatMap((piece) => keep(piece, parts, () => piece.filter(test)));
  };
}

/** Keeps a result while the transactions that `pick` takes from the state are the same. */
export function keepByPick<S extends WithTransactions, T>(
  pick: (state: S) => Transaction[],
  work: (picked: Transaction[], state: S) => T,
  partsOf: (state: S) => readonly unknown[] = () => []
): (state: S) => T {
  const share = createSharer<Transaction[]>(isSameList);
  const keep = createKeeper<T>();
  return keepByState((state) => {
    const picked = share(pick(state));
    return keep(picked, partsOf(state), () => work(picked, state));
  }, partsOf);
}
