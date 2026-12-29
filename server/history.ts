import type { DatabaseSync } from 'node:sqlite';
import { assignTransactionCodes } from '../src/domain/transactionCodes.ts';
import {
  BANK_FIELDS,
  getFieldChanges,
  getSnapshot,
  type FieldChange,
  type HistoryEvent,
  type HistoryKind,
  type SyncUpdate,
} from '../src/domain/transactionHistory.ts';
import type { FinanceState, Transaction } from '../src/domain/types.ts';
import { diffTransactions, type TransactionSplice } from '../src/utils/stateChanges.ts';

/** Who is behind a write: the user, an update from the bank, or the app classifying again. */
export type WriteOrigin = 'USER' | 'SYNC' | 'APP';

export interface UpdateInfo {
  id: string;
  label?: string;
  warnings: string[];
  /** History brought by a new connection: it is on record, but nothing in it is news. */
  isFirstLoad?: boolean;
}

export const HISTORY_SCHEMA = `
  -- Every code ever given. Rows are never deleted, so a code never means two transactions.
  CREATE TABLE IF NOT EXISTS transaction_codes (
    tx_id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS sync_updates (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    label TEXT,
    warnings TEXT NOT NULL,
    seen_at TEXT
  );

  CREATE TABLE IF NOT EXISTS transaction_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tx_id TEXT NOT NULL,
    code TEXT NOT NULL,
    kind TEXT NOT NULL,
    update_id TEXT,
    changes TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS transaction_events_code ON transaction_events (code);
  CREATE INDEX IF NOT EXISTS transaction_events_update ON transaction_events (update_id);
`;

/** Every code already on the list is the one its transaction shows. */
export function hasRightCodes(db: DatabaseSync, transactions: readonly Transaction[]): boolean {
  const codes = readAllCodes(db);
  return transactions.every((tx) => tx.code !== undefined && codes.get(tx.id) === tx.code);
}

function readAllCodes(db: DatabaseSync): Map<string, string> {
  const all = db.prepare('SELECT tx_id, code FROM transaction_codes');
  all.setReturnArrays(true);
  return new Map(all.all() as unknown as [string, string][]);
}

/** Only the codes that matter to these transactions: with many years, the whole list is long. */
function readCodesFor(db: DatabaseSync, transactions: readonly Transaction[]): Map<string, string> {
  const codes = new Map<string, string>();
  const byId = db.prepare('SELECT code FROM transaction_codes WHERE tx_id = ?');
  const read = (id: string) => {
    const row = byId.get(id) as { code: string } | undefined;
    if (row) codes.set(id, row.code);
    return row?.code;
  };
  const waiting = transactions.filter((tx) => !read(tx.id));
  if (waiting.length === 0) return codes;

  const parts = db.prepare('SELECT tx_id, code FROM transaction_codes WHERE code GLOB ?');
  for (const parentId of new Set(waiting.flatMap((tx) => tx.splitParentId ?? []))) {
    const root = read(parentId)?.split('.')[0];
    if (!root) continue;
    for (const row of parts.all(`${root}.*`) as { tx_id: string; code: string }[]) codes.set(row.tx_id, row.code);
  }
  // The next number comes after the highest ever given, whoever has it
  const { last } = db.prepare('SELECT MAX(CAST(SUBSTR(code, 2) AS INTEGER)) AS last FROM transaction_codes').get() as {
    last: number | null;
  };
  if (last !== null) codes.set('\0last', `T${last}`);
  return codes;
}

/** Writes the code on each transaction and stores the new ones. Returns the ids that already had one. */
function giveCodes(db: DatabaseSync, transactions: Transaction[], codes: Map<string, string>): Set<string> {
  const known = new Set(codes.keys());
  const insertCode = db.prepare('INSERT INTO transaction_codes (tx_id, code) VALUES (?, ?)');
  for (const [id, code] of assignTransactionCodes(transactions, codes)) insertCode.run(id, code);
  return known;
}

/**
 * Gives a code to each transaction that has none and writes down what changed. Runs inside the
 * transaction of every state write, so no path can change data without leaving a trace.
 * Returns what differs in the list of transactions, already with the codes.
 */
export function recordHistory(
  db: DatabaseSync,
  before: FinanceState,
  state: FinanceState,
  options: { origin: WriteOrigin; update?: UpdateInfo; now: string; hasRightCodes: boolean }
): TransactionSplice[] {
  const { origin, update, now } = options;
  // Checked before: then only what enters can have a wrong code, or none
  let hadCode: Set<string> | null = null;
  if (!options.hasRightCodes) {
    state.transactions = state.transactions.map((tx) => (Object.isFrozen(tx) ? { ...tx } : tx));
    hadCode = giveCodes(db, state.transactions, readAllCodes(db));
  }
  const splices = diffTransactions(before.transactions, state.transactions);
  const entered = splices.flatMap((splice) => splice[2]);
  if (!hadCode) {
    // Frozen is one that only changed place
    const changed = entered.filter((tx) => !Object.isFrozen(tx));
    hadCode = giveCodes(db, changed, readCodesFor(db, changed));
  }

  const insertEvent = db.prepare(
    'INSERT INTO transaction_events (tx_id, code, kind, update_id, changes, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  let news = 0;
  const say = (txId: string, code: string | undefined, kind: HistoryKind, changes: FieldChange[]) => {
    if (update && (kind === 'ARRIVED' || kind === 'BANK')) news += 1;
    insertEvent.run(txId, code ?? '', kind, update?.id ?? null, JSON.stringify(changes), now);
  };

  const old = new Map(
    splices.flatMap(([start, removed]) => before.transactions.slice(start, start + removed.length).map((tx) => [tx.id, tx]))
  );
  const divided = new Set<string>();
  const inOrder = [...entered].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const tx of inOrder) {
    const previous = old.get(tx.id);
    if (!previous) {
      if (tx.splitParentId) divided.add(tx.splitParentId);
      const kind = origin === 'SYNC' ? 'ARRIVED' : hadCode.has(tx.id) ? 'RESTORED' : tx.splitParentId ? 'SPLIT' : 'CREATED';
      say(tx.id, tx.code, kind, getSnapshot(tx, state));
      continue;
    }
    old.delete(tx.id);
    const changes = getFieldChanges(previous, tx, before, state);
    if (changes.length === 0) continue;
    if (origin !== 'SYNC') {
      say(tx.id, tx.code, origin, changes);
      continue;
    }
    const fromBank = changes.filter((c) => BANK_FIELDS.has(c.field));
    const byApp = changes.filter((c) => !BANK_FIELDS.has(c.field));
    if (fromBank.length > 0) say(tx.id, tx.code, 'BANK', fromBank);
    if (byApp.length > 0) say(tx.id, tx.code, 'APP', byApp);
  }
  for (const gone of old.values()) {
    if (!divided.has(gone.id)) say(gone.id, gone.code, 'DELETED', getSnapshot(gone, before));
  }

  if (update) recordUpdate(db, update, now, news);
  return splices;
}

function recordUpdate(db: DatabaseSync, update: UpdateInfo, now: string, news: number): void {
  const known = db.prepare('SELECT warnings FROM sync_updates WHERE id = ?').get(update.id) as
    | { warnings: string }
    | undefined;
  const warnings = [...new Set([...(known ? (JSON.parse(known.warnings) as string[]) : []), ...update.warnings])];
  db.prepare(
    `INSERT INTO sync_updates (id, created_at, label, warnings, seen_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       warnings = excluded.warnings,
       seen_at = CASE WHEN ? > 0 THEN NULL ELSE seen_at END`
  ).run(update.id, now, update.label ?? null, JSON.stringify(warnings), update.isFirstLoad ? now : null, news);
}

interface EventRow {
  id: number;
  tx_id: string;
  code: string;
  kind: string;
  update_id: string | null;
  changes: string;
  created_at: string;
}

const toEvent = (row: EventRow): HistoryEvent => ({
  id: row.id,
  txId: row.tx_id,
  code: row.code,
  kind: row.kind as HistoryKind,
  updateId: row.update_id,
  changes: JSON.parse(row.changes) as FieldChange[],
  createdAt: row.created_at,
});

/** What arrived goes only by id when `arrivedApart`: a first connection may bring years of it. */
type ListedUpdate = SyncUpdate & { arrived?: string[] };

/** Newest first. An update the user has not seen is never left out. */
export function listUpdates(db: DatabaseSync, limit = 30, arrivedApart = false): ListedUpdate[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, label, warnings, seen_at FROM sync_updates
       WHERE seen_at IS NULL OR id IN (SELECT id FROM sync_updates ORDER BY created_at DESC LIMIT ?)
       ORDER BY created_at DESC`
    )
    .all(limit) as { id: string; created_at: string; label: string | null; warnings: string; seen_at: string | null }[];
  const events = db.prepare(
    `SELECT * FROM transaction_events WHERE update_id = ? ${arrivedApart ? "AND kind <> 'ARRIVED'" : ''} ORDER BY id`
  );
  const arrived = db.prepare("SELECT tx_id FROM transaction_events WHERE update_id = ? AND kind = 'ARRIVED' ORDER BY id");
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    label: row.label,
    warnings: JSON.parse(row.warnings) as string[],
    seen: row.seen_at !== null,
    events: (events.all(row.id) as unknown as EventRow[]).map(toEvent),
    ...(arrivedApart ? { arrived: (arrived.all(row.id) as { tx_id: string }[]).map((event) => event.tx_id) } : {}),
  }));
}

export function markUpdatesSeen(db: DatabaseSync, ids: string[]): void {
  const mark = db.prepare('UPDATE sync_updates SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  const now = new Date().toISOString();
  for (const id of ids) mark.run(now, id);
}

/** Oldest first. A part of a divided transaction also has the past of the whole. */
export function listTransactionHistory(db: DatabaseSync, txId: string): HistoryEvent[] {
  const row = db.prepare('SELECT code FROM transaction_codes WHERE tx_id = ?').get(txId) as { code: string } | undefined;
  if (!row) return [];
  return (
    db
      .prepare('SELECT * FROM transaction_events WHERE code IN (?, ?) ORDER BY id')
      .all(row.code, row.code.split('.')[0]) as unknown as EventRow[]
  ).map(toEvent);
}

