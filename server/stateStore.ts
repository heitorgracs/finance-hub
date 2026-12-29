/**
 * How the state is kept: one row per transaction, and the rest as one JSON in `app_state`.
 * A write stores only the rows that changed, so its cost does not grow with the years of data.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { FinanceState, Transaction } from '../src/domain/types.ts';
import { diffTransactions, spliceList, type StateChanges, type TransactionSplice } from '../src/utils/stateChanges.ts';
import type { DataMode } from './db.ts';

export const STATE_SCHEMA = `
  -- The order of the list is the order of the numbers, which have room between them for new ones.
  CREATE TABLE IF NOT EXISTS state_transactions (
    position INTEGER PRIMARY KEY,
    tx_json TEXT NOT NULL
  );
`;
const GAP = 2 ** 20;

/** The state as it is in the database. Shared by every read. */
export interface StoredState {
  state: FinanceState;
  mode: DataMode;
  updatedAt: string;
  revision: number;
  /** The text of each field other than the transactions. */
  texts: Map<string, string>;
  /** The number of each transaction in the table. */
  positions: number[];
  /** Every transaction has the code the list of codes gives it. Undefined until someone checks. */
  hasRightCodes?: boolean;
}

/** Reading and parsing twenty years takes half a second, so it is done once per open database. */
const kept = new WeakMap<DatabaseSync, StoredState>();
export const forgetState = (db: DatabaseSync): void => void kept.delete(db);
export const keepState = (db: DatabaseSync, stored: StoredState): void => void kept.set(db, stored);

/** After a write undone: its revision may be given again, to another state. */
export function forgetUndone(db: DatabaseSync): void {
  if (kept.get(db)?.revision !== readRevision(db)) forgetState(db);
}

export function readRevision(db: DatabaseSync): number {
  return (db.prepare('SELECT revision FROM state_revision WHERE id = 1').get() as { revision: number }).revision;
}

/** Mode and date, without touching the state. Null when nothing was ever stored. */
export function readStateInfo(db: DatabaseSync): { mode: DataMode; updatedAt: string } | null {
  const row = db.prepare('SELECT mode, updated_at FROM app_state WHERE id = 1').get() as
    | { mode: string; updated_at: string }
    | undefined;
  return row ? { mode: row.mode === 'REAL' ? 'REAL' : 'MOCK', updatedAt: row.updated_at } : null;
}

const readRestText = (db: DatabaseSync): string =>
  (db.prepare('SELECT state_json FROM app_state WHERE id = 1').get() as { state_json: string }).state_json;

/** The state without its transactions, which is small. */
export const readRest = (db: DatabaseSync): Omit<FinanceState, 'transactions'> =>
  JSON.parse(readRestText(db)) as Omit<FinanceState, 'transactions'>;

function readRows(db: DatabaseSync): [position: number, text: string][] {
  const all = db.prepare('SELECT position, tx_json FROM state_transactions ORDER BY position');
  all.setReturnArrays(true);
  return all.all() as unknown as [number, string][];
}
const joinRows = (rows: [number, string][]): string => `[${rows.map((row) => row[1]).join(',')}]`;

/** The whole state as JSON, ready to send: the rows already are JSON, so nothing is parsed. */
export function readStateText(db: DatabaseSync): string {
  const rest = readRestText(db);
  return `${rest.slice(0, -1)}${rest === '{}' ? '' : ','}"transactions":${joinRows(readRows(db))}}`;
}

function parseTransactions(text: string): Transaction[] {
  const list = JSON.parse(text) as Transaction[];
  for (const tx of list) {
    for (const value of Object.values(tx)) if (typeof value === 'object') Object.freeze(value);
    Object.freeze(tx);
  }
  return Object.freeze(list) as Transaction[];
}

/** Null when nothing was ever stored. A write by another program changes the revision, and is read again. */
export function readStored(db: DatabaseSync): StoredState | null {
  const info = readStateInfo(db);
  if (!info) return null;
  const revision = readRevision(db);
  const known = kept.get(db);
  if (known?.revision === revision) return known;

  const rest = readRest(db);
  const rows = readRows(db);
  const stored: StoredState = {
    ...info,
    revision,
    state: { ...rest, transactions: parseTransactions(joinRows(rows)) },
    texts: new Map(Object.entries(rest).map(([key, value]) => [key, JSON.stringify(value)])),
    positions: rows.map((row) => row[0]),
  };
  kept.set(db, stored);
  return stored;
}

/**
 * A state for the caller to work on. The transactions and their list are the ones kept here, and frozen: copying a
 * hundred thousand of them would take longer than all the rest. Whoever changes one makes a new
 * object, as everywhere in the app; a change in place throws, and the write is undone.
 */
export function shareState({ texts, state }: StoredState): FinanceState {
  const rest = Object.fromEntries([...texts].map(([key, text]) => [key, JSON.parse(text) as unknown]));
  return { ...rest, transactions: state.transactions } as unknown as FinanceState;
}

/** Numbers for the transactions that enter, between those of their neighbours. Null when there is no room. */
function choosePositions(positions: number[], [start, removed, added]: TransactionSplice): number[] | null {
  const free = positions.slice(start, start + removed.length);
  if (added.length <= free.length) return free.slice(0, added.length);
  const before = positions[start - 1];
  const after = positions[start + removed.length];
  if (after === undefined) return added.map((_, k) => (before ?? 0) + GAP * (k + 1));
  if (before === undefined) return added.map((_, k) => after - GAP * (added.length - k));
  const step = Math.floor((after - before) / (added.length + 1));
  return step < 1 ? null : added.map((_, k) => before + step * (k + 1));
}

/**
 * Stores what differs from `stored`, inside the transaction of the caller, who keeps the result
 * after the commit. What is returned is as the database holds it, and shares nothing with `next`.
 */
export function writeState(
  db: DatabaseSync,
  stored: StoredState | null,
  next: FinanceState,
  options: { mode: DataMode; now: string; splices?: TransactionSplice[] }
): { stored: StoredState; changes: StateChanges } {
  const before = stored?.state.transactions ?? [];
  const positions = stored?.positions ?? [];
  const splices = options.splices ?? diffTransactions(before, next.transactions);
  const { transactions: _transactions, ...rest } = next;

  const texts = new Map<string, string>();
  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    const text = JSON.stringify(value) as string | undefined;
    if (text === undefined) continue;
    texts.set(key, text);
    if (stored?.texts.get(key) !== text) set[key] = JSON.parse(text) as unknown;
  }
  const unset = [...(stored?.texts.keys() ?? [])].filter((key) => !texts.has(key));

  const addedTexts = splices.map(([, , added]) => added.map((tx) => JSON.stringify(tx)));
  const asStored = splices.map(
    ([start, removed], i): TransactionSplice => [start, removed, parseTransactions(`[${addedTexts[i].join(',')}]`)]
  );
  const transactions = Object.freeze(spliceList(before, asStored, (splice) => splice[2])) as Transaction[];
  const insert = db.prepare('INSERT OR REPLACE INTO state_transactions (position, tx_json) VALUES (?, ?)');
  const chosen = splices.map((splice) => choosePositions(positions, splice));
  let nextPositions: number[];
  if (!stored || chosen.includes(null)) {
    db.exec('DELETE FROM state_transactions');
    nextPositions = transactions.map((_, i) => GAP * (i + 1));
    transactions.forEach((tx, i) => insert.run(nextPositions[i], JSON.stringify(tx)));
  } else {
    const places = chosen as number[][];
    const remove = db.prepare('DELETE FROM state_transactions WHERE position = ?');
    splices.forEach(([start, removed], i) => {
      const reused = new Set(places[i]);
      for (let k = start; k < start + removed.length; k += 1) if (!reused.has(positions[k])) remove.run(positions[k]);
      places[i].forEach((position, k) => insert.run(position, addedTexts[i][k]));
    });
    nextPositions = spliceList(positions, splices, (_, i) => places[i]);
  }

  db.prepare('INSERT OR REPLACE INTO app_state (id, mode, state_json, updated_at) VALUES (1, ?, ?, ?)').run(
    options.mode,
    `{${[...texts].map(([key, text]) => `${JSON.stringify(key)}:${text}`).join(',')}}`,
    options.now
  );

  const state = { ...stored?.state, ...set, transactions } as unknown as FinanceState;
  for (const key of unset) delete (state as unknown as Record<string, unknown>)[key];
  return {
    stored: { state, mode: options.mode, updatedAt: options.now, revision: readRevision(db), texts, positions: nextPositions },
    changes: { set, unset, size: before.length, transactions: asStored } as StateChanges,
  };
}

/** Up to version 1.2 the transactions were inside the JSON of `app_state`. */
export function hasOldFormat(db: DatabaseSync): boolean {
  const row = db.prepare("SELECT json_type(state_json, '$.transactions') AS type FROM app_state WHERE id = 1").get() as
    | { type: string | null }
    | undefined;
  return Boolean(row?.type);
}

/** Runs inside the transaction of the caller. Reads everything back and throws if anything differs. */
export function convertOldFormat(db: DatabaseSync): void {
  if (!hasOldFormat(db)) return;
  const old = JSON.parse(readRestText(db)) as FinanceState;
  const { mode, updatedAt } = readStateInfo(db)!;
  writeState(db, null, old, { mode, now: updatedAt });
  forgetState(db);
  // By text: each field and each transaction, in the same order
  const now = JSON.parse(readStateText(db)) as FinanceState;
  const isEqual =
    now.transactions.length === old.transactions.length &&
    now.transactions.every((tx, i) => JSON.stringify(tx) === JSON.stringify(old.transactions[i])) &&
    JSON.stringify({ ...now, transactions: [] }) === JSON.stringify({ ...withLast(old), transactions: [] });
  if (!isEqual) throw new Error('A conversão do banco saiu diferente do original. Nada foi mudado.');
}

/** The transactions go to the end, as `readStateText` writes them. */
function withLast({ transactions, ...rest }: FinanceState): FinanceState {
  return { ...rest, transactions };
}
