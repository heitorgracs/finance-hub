import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FinanceState } from '../src/domain/types.ts';
import { createEmptyState } from '../src/data/defaults.ts';
import { DEMO_RECURRENCE_IDS, DEMO_RULE_IDS } from '../src/data/demo.ts';
import { createSeedState } from '../src/data/seedData.ts';
import { HISTORY_SCHEMA, copyForHistory, recordHistory, type UpdateInfo, type WriteOrigin } from './history.ts';

export type DataMode = 'MOCK' | 'REAL';

export interface PluggyItemRecord {
  itemId: string;
  connectorId: number;
  institutionName: string;
  category: 'BANK' | 'BROKERAGE' | 'B3_DIRECT';
  status: string;
  lastSyncedAt: string | null;
  createdAt: string;
}

export interface B3ImportLog {
  id: string;
  filename: string;
  reportType: 'POSICAO' | 'MOVIMENTACAO' | 'NEGOCIACAO' | 'MISTO';
  positionsMerged: number;
  dividendsAdded: number;
  importedAt: string;
}

export interface AuditLogEntry {
  id: string;
  entityType: 'TRANSACTION' | 'TAG' | 'BUCKET' | 'RULE' | 'MEMORY' | 'STATE';
  entityId: string;
  action: 'CREATE' | 'UPDATE' | 'BULK_UPDATE' | 'DELETE' | 'SYNC';
  summary: string;
  createdAt: string;
}

export interface PersistedStateWithMeta {
  state: FinanceState;
  mode: DataMode;
  updatedAt: string;
}

let dbInstance: DatabaseSync | null = null;
let initializedPath: string | null = null;

export function getDbPath(): string {
  const custom = process.env.FINANCE_HUB_DB_PATH?.trim();
  if (custom) {
    return custom === ':memory:' ? ':memory:' : path.resolve(custom);
  }
  return path.resolve(process.cwd(), 'data', 'finance-hub.db');
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mode TEXT NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pluggy_items (
      item_id TEXT PRIMARY KEY,
      connector_id INTEGER NOT NULL,
      institution_name TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      last_synced_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS b3_import_logs (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      report_type TEXT NOT NULL,
      positions_merged INTEGER NOT NULL,
      dividends_added INTEGER NOT NULL,
      imported_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Kept apart from app_state so restoring an old backup never brings an old revision back.
    CREATE TABLE IF NOT EXISTS state_revision (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO state_revision (id, revision)
    VALUES (1, CAST(strftime('%s', 'now') AS INTEGER) * 1000);

    -- Every state write inserts the row again. Following the clock keeps the number growing
    -- even if the database file itself is replaced by an older copy.
    CREATE TRIGGER IF NOT EXISTS app_state_revision AFTER INSERT ON app_state
    BEGIN
      UPDATE state_revision
      SET revision = MAX(revision + 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
    END;
    CREATE TRIGGER IF NOT EXISTS app_state_revision_update AFTER UPDATE ON app_state
    BEGIN
      UPDATE state_revision
      SET revision = MAX(revision + 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
    END;
  `);
  db.exec(HISTORY_SCHEMA);

  const existing = db.prepare('SELECT id FROM app_state WHERE id = 1').get();
  if (!existing) {
    const { state, mode } = createInitialState();
    db.prepare(
      'INSERT INTO app_state (id, mode, state_json, updated_at) VALUES (1, ?, ?, ?)'
    ).run(mode, JSON.stringify(state), new Date().toISOString());
  }
}

/** A new database is real and empty. Invented data only with FINANCE_HUB_DEMO=1, for tests. */
function createInitialState(): { state: FinanceState; mode: DataMode } {
  return process.env.FINANCE_HUB_DEMO === '1'
    ? { state: createSeedState(), mode: 'MOCK' }
    : { state: createEmptyState(), mode: 'REAL' };
}

export function getDb(): DatabaseSync {
  const dbPath = getDbPath();
  if (dbInstance && initializedPath === dbPath) {
    return dbInstance;
  }

  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  dbInstance = new DatabaseSync(dbPath);
  initializedPath = dbPath;
  initializeSchema(dbInstance);
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    initializedPath = null;
  }
}

/** Grows on every state write. A screen holding an older number is out of date. */
export function getStateRevision(): number {
  const row = getDb().prepare('SELECT revision FROM state_revision WHERE id = 1').get() as {
    revision: number;
  };
  return row.revision;
}

export function loadStateWithMeta(): PersistedStateWithMeta {
  const db = getDb();
  const row = db
    .prepare('SELECT mode, state_json, updated_at FROM app_state WHERE id = 1')
    .get() as { mode: string; state_json: string; updated_at: string } | undefined;

  if (!row) {
    const { state, mode } = createInitialState();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT OR REPLACE INTO app_state (id, mode, state_json, updated_at) VALUES (1, ?, ?, ?)'
    ).run(mode, JSON.stringify(state), now);
    return { state, mode, updatedAt: now };
  }

  const mode: DataMode = row.mode === 'REAL' ? 'REAL' : 'MOCK';
  const state = JSON.parse(row.state_json) as FinanceState;
  return { state, mode, updatedAt: row.updated_at };
}

export function saveState(state: FinanceState, mode?: DataMode): void {
  const db = getDb();
  const currentMode = mode ?? loadStateWithMeta().mode;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO app_state (id, mode, state_json, updated_at) VALUES (1, ?, ?, ?)'
  ).run(currentMode, JSON.stringify(state), now);
}

/** Replaces everything with demo data. Refuses to run over real data. */
export function resetToDemoState(): { state: FinanceState; mode: 'MOCK' } {
  const db = getDb();
  if (loadStateWithMeta().mode === 'REAL' || process.env.FINANCE_HUB_DEMO !== '1') {
    const err = new Error(
      'Os dados demo não podem substituir dados reais. Nada foi alterado.'
    ) as Error & { statusCode: number };
    err.statusCode = 409;
    throw err;
  }
  const seed = createSeedState();
  const now = new Date().toISOString();
  db.exec(
    `DELETE FROM pluggy_items; DELETE FROM b3_import_logs; DELETE FROM transaction_codes;
     DELETE FROM sync_updates; DELETE FROM transaction_events;`
  );
  db.prepare(
    'INSERT OR REPLACE INTO app_state (id, mode, state_json, updated_at) VALUES (1, ?, ?, ?)'
  ).run('MOCK', JSON.stringify(seed), now);
  return { state: seed, mode: 'MOCK' };
}

/**
 * Transitions from MOCK seed data to REAL mode when the first Pluggy item is connected.
 * Clears everything invented and keeps what the user set up: buckets, tags, preferences,
 * and the rules and recurrences that did not come with the demo.
 */
export function clearMockDataForRealTransition(currentState: FinanceState): FinanceState {
  return {
    version: currentState.version,
    connections: [],
    accounts: [],
    transactions: [],
    buckets: currentState.buckets,
    tags: currentState.tags,
    rules: currentState.rules.filter((r) => !DEMO_RULE_IDS.has(r.id)),
    recurrences: currentState.recurrences.filter((r) => !DEMO_RECURRENCE_IDS.has(r.id)),
    b3Positions: [],
    b3Dividends: [],
    debts: [],
    benchmarks: [],
    preferences: currentState.preferences,
  };
}

export function listPluggyItems(): PluggyItemRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT item_id, connector_id, institution_name, category, status, last_synced_at, created_at
       FROM pluggy_items
       ORDER BY created_at ASC`
    )
    .all() as Array<{
    item_id: string;
    connector_id: number;
    institution_name: string;
    category: string;
    status: string;
    last_synced_at: string | null;
    created_at: string;
  }>;

  return rows.map((row) => ({
    itemId: row.item_id,
    connectorId: row.connector_id,
    institutionName: row.institution_name,
    category: (row.category as PluggyItemRecord['category']) || 'BANK',
    status: row.status,
    lastSyncedAt: row.last_synced_at,
    createdAt: row.created_at,
  }));
}

export function upsertPluggyItem(record: PluggyItemRecord): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO pluggy_items (item_id, connector_id, institution_name, category, status, last_synced_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET
       connector_id = excluded.connector_id,
       institution_name = excluded.institution_name,
       category = excluded.category,
       status = excluded.status,
       last_synced_at = excluded.last_synced_at`
  ).run(
    record.itemId,
    record.connectorId,
    record.institutionName,
    record.category,
    record.status,
    record.lastSyncedAt,
    record.createdAt
  );
}

export function deletePluggyItemRecord(itemId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM pluggy_items WHERE item_id = ?').run(itemId);
}

export function listB3ImportLogs(): B3ImportLog[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, filename, report_type, positions_merged, dividends_added, imported_at
       FROM b3_import_logs
       ORDER BY imported_at DESC
       LIMIT 50`
    )
    .all() as Array<{
    id: string;
    filename: string;
    report_type: string;
    positions_merged: number;
    dividends_added: number;
    imported_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    filename: row.filename,
    reportType: row.report_type as B3ImportLog['reportType'],
    positionsMerged: row.positions_merged,
    dividendsAdded: row.dividends_added,
    importedAt: row.imported_at,
  }));
}

export function addB3ImportLog(log: B3ImportLog): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO b3_import_logs (id, filename, report_type, positions_merged, dividends_added, imported_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    log.id,
    log.filename,
    log.reportType,
    log.positionsMerged,
    log.dividendsAdded,
    log.importedAt
  );
}

export function listAuditLogs(limit = 50): AuditLogEntry[] {
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 50));
  const rows = db
    .prepare(
      `SELECT id, entity_type, entity_id, action, summary, created_at
       FROM audit_log
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
    .all(safeLimit) as Array<{
    id: string;
    entity_type: string;
    entity_id: string;
    action: string;
    summary: string;
    created_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    entityType: row.entity_type as AuditLogEntry['entityType'],
    entityId: row.entity_id,
    action: row.action as AuditLogEntry['action'],
    summary: row.summary,
    createdAt: row.created_at,
  }));
}

export function mutateStateAtomic<T>(
  mutator: (
    state: FinanceState,
    mode: DataMode
  ) => {
    state: FinanceState;
    mode?: DataMode;
    result: T;
    audit?: Omit<AuditLogEntry, 'id' | 'createdAt'>;
    /** Who is behind the change, for the history. An update from the bank says so in `update`. */
    origin?: WriteOrigin;
    update?: UpdateInfo;
  }
): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare('SELECT mode, state_json FROM app_state WHERE id = 1')
      .get() as { mode: string; state_json: string } | undefined;

    const initial = row ? null : createInitialState();
    const currentMode: DataMode = initial?.mode ?? (row?.mode === 'REAL' ? 'REAL' : 'MOCK');
    const currentState = initial?.state ?? (JSON.parse(row!.state_json) as FinanceState);

    const before = copyForHistory(currentState);
    const outcome = mutator(currentState, currentMode);
    const nextMode: DataMode = outcome.mode ?? currentMode;
    const now = new Date().toISOString();
    // Also writes the codes on the transactions, before they are stored and sent back
    recordHistory(db, before, outcome.state, {
      origin: outcome.origin ?? (outcome.update ? 'SYNC' : 'USER'),
      update: outcome.update,
      now,
    });

    db.prepare(
      'INSERT OR REPLACE INTO app_state (id, mode, state_json, updated_at) VALUES (1, ?, ?, ?)'
    ).run(nextMode, JSON.stringify(outcome.state), now);

    if (outcome.audit) {
      const auditId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      db.prepare(
        `INSERT INTO audit_log (id, entity_type, entity_id, action, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        auditId,
        outcome.audit.entityType,
        outcome.audit.entityId,
        outcome.audit.action,
        outcome.audit.summary,
        now
      );
    }

    db.exec('COMMIT');
    return outcome.result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}
