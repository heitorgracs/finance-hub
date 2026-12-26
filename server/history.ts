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
import type { FinanceState } from '../src/domain/types.ts';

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

type Before = Pick<FinanceState, 'accounts' | 'buckets' | 'tags' | 'transactions'>;

/** Kept apart from the state, which the write may change in place. */
export function copyForHistory(state: FinanceState): Before {
  return {
    accounts: state.accounts.map((a) => ({ ...a })),
    buckets: state.buckets.map((b) => ({ ...b })),
    tags: state.tags.map((t) => ({ ...t })),
    transactions: state.transactions.map((tx) => ({ ...tx })),
  };
}

/**
 * Gives a code to each transaction that has none and writes down what changed. Runs inside the
 * transaction of every state write, so no path can change data without leaving a trace.
 */
export function recordHistory(
  db: DatabaseSync,
  before: Before,
  state: FinanceState,
  options: { origin: WriteOrigin; update?: UpdateInfo; now: string }
): void {
  const { origin, update, now } = options;
  const codes = new Map(
    (db.prepare('SELECT tx_id, code FROM transaction_codes').all() as { tx_id: string; code: string }[]).map(
      (row) => [row.tx_id, row.code]
    )
  );
  const insertCode = db.prepare('INSERT INTO transaction_codes (tx_id, code) VALUES (?, ?)');
  const hadCode = new Set(codes.keys());
  for (const [id, code] of assignTransactionCodes(state.transactions, codes)) {
    codes.set(id, code);
    insertCode.run(id, code);
  }

  const insertEvent = db.prepare(
    'INSERT INTO transaction_events (tx_id, code, kind, update_id, changes, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  let news = 0;
  const say = (txId: string, kind: HistoryKind, changes: FieldChange[]) => {
    if (update && (kind === 'ARRIVED' || kind === 'BANK')) news += 1;
    insertEvent.run(txId, codes.get(txId) ?? '', kind, update?.id ?? null, JSON.stringify(changes), now);
  };

  const old = new Map(before.transactions.map((tx) => [tx.id, tx]));
  const divided = new Set<string>();
  const inOrder = [...state.transactions].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const tx of inOrder) {
    const previous = old.get(tx.id);
    if (!previous) {
      if (tx.splitParentId) divided.add(tx.splitParentId);
      const kind = origin === 'SYNC' ? 'ARRIVED' : hadCode.has(tx.id) ? 'RESTORED' : tx.splitParentId ? 'SPLIT' : 'CREATED';
      say(tx.id, kind, getSnapshot(tx, state));
      continue;
    }
    old.delete(tx.id);
    const changes = getFieldChanges(previous, tx, before, state);
    if (changes.length === 0) continue;
    if (origin !== 'SYNC') {
      say(tx.id, origin, changes);
      continue;
    }
    const fromBank = changes.filter((c) => BANK_FIELDS.has(c.field));
    const byApp = changes.filter((c) => !BANK_FIELDS.has(c.field));
    if (fromBank.length > 0) say(tx.id, 'BANK', fromBank);
    if (byApp.length > 0) say(tx.id, 'APP', byApp);
  }
  for (const gone of old.values()) {
    if (!divided.has(gone.id)) say(gone.id, 'DELETED', getSnapshot(gone, before));
  }

  if (!update) return;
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

/** Newest first. An update the user has not seen is never left out. */
export function listUpdates(db: DatabaseSync, limit = 30): SyncUpdate[] {
  const rows = db
    .prepare(
      `SELECT id, created_at, label, warnings, seen_at FROM sync_updates
       WHERE seen_at IS NULL OR id IN (SELECT id FROM sync_updates ORDER BY created_at DESC LIMIT ?)
       ORDER BY created_at DESC`
    )
    .all(limit) as { id: string; created_at: string; label: string | null; warnings: string; seen_at: string | null }[];
  const events = db.prepare('SELECT * FROM transaction_events WHERE update_id = ? ORDER BY id');
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    label: row.label,
    warnings: JSON.parse(row.warnings) as string[],
    seen: row.seen_at !== null,
    events: (events.all(row.id) as unknown as EventRow[]).map(toEvent),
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

