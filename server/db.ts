import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FinanceState } from '../src/domain/types.ts';
import type { StateChanges } from '../src/utils/stateChanges.ts';
import { createEmptyState } from '../src/data/defaults.ts';
import { DEMO_RECURRENCE_IDS, DEMO_RULE_IDS } from '../src/data/demo.ts';
import { createSeedState } from '../src/data/seedData.ts';
import { updatePaths } from './updateFiles.ts';
import { packVault, unpackVault, type VaultHeader } from './vaultFile.ts';
import { HISTORY_SCHEMA, hasRightCodes, recordHistory, type UpdateInfo, type WriteOrigin } from './history.ts';
import { createBackup } from './backup.ts';
import {
  STATE_SCHEMA,
  convertOldFormat,
  shareState,
  forgetState,
  forgetUndone,
  hasOldFormat,
  keepState,
  readRest,
  readRevision,
  readStateInfo,
  readStateText,
  readStored,
  writeState,
  type StoredState,
} from './stateStore.ts';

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
/** Nothing to keep yet: the empty database lives in memory and there is no file. */
let isDraft = false;
let onCreated: (() => void) | null = null;

/** Called once, when the first data creates the file. */
export function setDatabaseCreatedHandler(handler: () => void): void {
  onCreated = handler;
}

/** With a password the whole database lives in memory, and only its encrypted form is written. */
interface OpenVault {
  header: VaultHeader;
  key: Buffer;
  /** The file as this program last saw it, to notice when another one changes it. */
  mark: string | null;
  /** How many rows had been written when it was last saved. */
  changes: number;
}
let vault: OpenVault | null = null;

export const getVault = (): Readonly<OpenVault> | null => vault;
export const getVaultPath = (): string => `${getDbPath().replace(/\.db$/i, '')}.cofre`;
export const hasVaultFile = (): boolean => getDbPath() !== ':memory:' && fs.existsSync(getVaultPath());
export const readVaultFile = (): Buffer => fs.readFileSync(getVaultPath());

/** False until something is saved: a bank, Binance, a B3 spreadsheet or an account typed in. */
export function hasDatabaseFile(): boolean {
  const file = getDbPath();
  return file !== ':memory:' && (fs.existsSync(file) || hasVaultFile());
}

/** Set only in development, to test with another database. Close the open one before. */
let chosenPath: string | null = null;
export const setDatabasePath = (file: string | null): void => {
  chosenPath = file;
};

const getUsualPath = () => path.resolve(process.cwd(), 'data', 'finance-hub.db');
export function getDbPath(): string {
  if (chosenPath) return chosenPath;
  const custom = process.env.FINANCE_HUB_DB_PATH?.trim();
  if (custom) {
    return custom === ':memory:' ? ':memory:' : path.resolve(custom);
  }
  return getUsualPath();
}
export const isUsualDatabase = (): boolean => getDbPath() === getUsualPath();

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
    -- The keys of Pluggy and Binance. Used only when the database is encrypted.
    CREATE TABLE IF NOT EXISTS app_secrets (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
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
  db.exec(STATE_SCHEMA);
  if (!readStateInfo(db)) inTransaction(db, () => storeInitialState(db));
}

/** Joins the transaction already open, if there is one. */
function inTransaction<T>(db: DatabaseSync, task: () => T): T {
  if (db.isTransaction) return task();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = task();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
      forgetUndone(db);
    } catch {
      // ignore rollback error
      forgetState(db);
    }
    throw err;
  }
}

function storeInitialState(db: DatabaseSync): StoredState {
  const { state, mode } = createInitialState();
  const { stored } = writeState(db, null, state, { mode, now: new Date().toISOString() });
  keepState(db, stored);
  return stored;
}

/**
 * True while an update of the app can still be undone. The version before does not read the new
 * format, so nothing is converted until `server/start.ts` keeps this one.
 */
let isOnTrial = (): boolean => fs.existsSync(updatePaths(path.resolve(import.meta.dirname, '..')).journal);
export const setTrialForTests = (check: () => boolean): void => {
  isOnTrial = check;
};

/**
 * Up to version 1.2 every transaction was inside one JSON, written whole at each edit. Whoever opens
 * such a database gets a backup first; then either everything is converted and checked, or nothing.
 */
function updateFormat(): void {
  const db = dbInstance!;
  if (!hasOldFormat(db)) return;
  if (isOnTrial()) {
    closeDb();
    throw Object.assign(new Error('O app está terminando de se atualizar. Tente de novo em alguns segundos.'), {
      statusCode: 503,
      body: { code: 'UPDATING' },
    });
  }
  try {
    if (hasDatabaseFile()) createBackup('antes-de-separar-os-lancamentos', { manual: true });
    inTransaction(db, () => convertOldFormat(db));
  } catch (err) {
    closeDb();
    throw err;
  }
  // Gives back the room of the old JSON. Without it the encrypted file would carry it in every write
  try {
    db.exec('VACUUM');
  } catch {
    // Only takes more room
  }
}

/** A new database is real and empty. Invented data only with FINANCE_HUB_DEMO=1, for tests. */
function createInitialState(): { state: FinanceState; mode: DataMode } {
  return process.env.FINANCE_HUB_DEMO === '1'
    ? { state: createSeedState(), mode: 'MOCK' }
    : { state: createEmptyState(), mode: 'REAL' };
}

export function getDb(): DatabaseSync {
  if (vault && dbInstance) return dbInstance;
  if (hasVaultFile()) {
    throw Object.assign(new Error('O app está bloqueado. Digite a sua senha.'), { statusCode: 401, body: { code: 'LOCKED' } });
  }
  const dbPath = getDbPath();
  // Another program, such as the restore of a backup, may have created the file meanwhile
  const isReplaced = isDraft && !dbInstance?.isTransaction && fs.existsSync(dbPath);
  if (dbInstance && initializedPath === dbPath && !isReplaced) {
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

  isDraft = dbPath !== ':memory:' && !fs.existsSync(dbPath);
  dbInstance = new DatabaseSync(isDraft ? ':memory:' : dbPath);
  initializedPath = dbPath;
  initializeSchema(dbInstance);
  updateFormat();
  return dbInstance;
}

/** The database as bytes, without passing through the disk. */
export function toImage(db: DatabaseSync): Buffer {
  const { buffer, byteOffset, byteLength } = db.serialize();
  const image = Buffer.from(buffer, byteOffset, byteLength);
  // Says "no WAL file": a database in memory cannot be opened as one that has it
  image[18] = 1;
  image[19] = 1;
  return image;
}
export function openImage(image: Uint8Array): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.deserialize(image);
  return db;
}

/** Either the old file or the new one is there, never half of one. */
export function writeWhole(file: string, data: Uint8Array | Uint8Array[]): void {
  const temporary = `${file}.novo`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const handle = fs.openSync(temporary, 'w', 0o600);
  try {
    for (const part of Array.isArray(data) ? data : [data]) fs.writeFileSync(handle, part);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  // On Windows an antivirus may hold the file for a moment
  for (let tries = 0; ; tries += 1) {
    try {
      fs.renameSync(temporary, file);
      return;
    } catch (err) {
      if (tries >= 20) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

const countChanges = (db: DatabaseSync): number =>
  Number((db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
function readMark(): string | null {
  const stat = fs.statSync(getVaultPath(), { throwIfNoEntry: false });
  return stat ? `${stat.size}-${stat.mtimeMs}` : null;
}

function writeVault(force = false): void {
  if (!vault || !dbInstance) return;
  const changes = countChanges(dbInstance);
  if (changes === vault.changes && !force) return;
  if (readMark() !== vault.mark) {
    throw Object.assign(new Error('Outro programa trocou o banco de dados. Nada foi gravado: feche o app e abra de novo.'), {
      statusCode: 409,
    });
  }
  const isFirst = vault.mark === null;
  writeWhole(getVaultPath(), packVault(vault.header, vault.key, toImage(dbInstance)));
  vault.mark = readMark();
  vault.changes = changes;
  if (isFirst) onCreated?.();
}

function startVault(db: DatabaseSync, header: VaultHeader, key: Buffer): void {
  // What SQLite needs to put aside, as in a VACUUM, must not go to the disk in the open
  db.exec('PRAGMA temp_store = MEMORY');
  dbInstance = db;
  initializedPath = getDbPath();
  isDraft = false;
  vault = { header, key, mark: readMark(), changes: countChanges(db) };
}

/** Throws, and changes nothing, if the file does not match the key. */
export function openVault(header: VaultHeader, key: Buffer): void {
  const db = openImage(unpackVault(readVaultFile(), key));
  startVault(db, header, key);
  initializeSchema(db);
  updateFormat();
  keep();
}

export const closeVault = (): void => {
  if (vault) closeDb();
};

export function setVaultHeader(header: VaultHeader): void {
  if (!vault) return;
  vault.header = header;
  if (vault.mark !== null) writeVault(true);
}

const summarize = (db: DatabaseSync): string => {
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
    ({ name }) => [name, (db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n]
  );
  return JSON.stringify([db.prepare('PRAGMA integrity_check').get(), tables, db.prepare('SELECT * FROM app_state').get(), readStateText(db)]);
};

/** From here on only the encrypted file exists. The plain one goes away after the new one was read back. */
export function convertToVault(header: VaultHeader, key: Buffer): void {
  const plain = getDb();
  if (isDraft) return startVault(plain, header, key);

  const target = getVaultPath();
  const before = summarize(plain);
  writeWhole(target, packVault(header, key, toImage(plain)));
  let copy: DatabaseSync;
  try {
    copy = openImage(unpackVault(fs.readFileSync(target), key));
    if (summarize(copy) !== before) throw new Error('A cópia criptografada saiu diferente.');
  } catch (err) {
    fs.rmSync(target, { force: true });
    throw err;
  }
  closeDb();
  startVault(copy, header, key);
  for (const end of ['', '-wal', '-shm']) fs.rmSync(`${getDbPath()}${end}`, { force: true, maxRetries: 10, retryDelay: 100 });
}

/** `.env` first: it is where a new key is typed. */
export function getSecret(name: string, onlyStored = false): string {
  const typed = onlyStored ? '' : (process.env[name]?.trim() ?? '');
  if (typed || !vault || !dbInstance) return typed;
  const row = dbInstance.prepare('SELECT value FROM app_secrets WHERE name = ?').get(name) as { value: string } | undefined;
  return row?.value ?? '';
}
export function saveSecrets(secrets: Record<string, string>): void {
  if (!vault || !dbInstance) throw new Error('As chaves só entram em um banco criptografado.');
  const save = dbInstance.prepare('INSERT OR REPLACE INTO app_secrets (name, value) VALUES (?, ?)');
  for (const [name, value] of Object.entries(secrets)) save.run(name, value);
  keep();
}

/** Every write ends here: the first one creates the file, and with a password each one encrypts it again. */
export function keep(): void {
  if (!dbInstance || dbInstance.isTransaction) return;
  if (vault) return writeVault();
  if (!isDraft) return;
  const file = getDbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  dbInstance.prepare('VACUUM INTO ?').run(file);
  closeDb();
  getDb();
  onCreated?.();
}

export function closeDb(): void {
  if (dbInstance) {
    forgetState(dbInstance);
    dbInstance.close();
    dbInstance = null;
    initializedPath = null;
    isDraft = false;
  }
  vault?.key.fill(0);
  vault = null;
}

/** Grows on every state write. A screen holding an older number is out of date. */
export const getStateRevision = (): number => readRevision(getDb());

const readOrCreate = (db: DatabaseSync): StoredState => readStored(db) ?? inTransaction(db, () => storeInitialState(db));

export function loadStateWithMeta(): PersistedStateWithMeta {
  const stored = readOrCreate(getDb());
  return { state: shareState(stored), mode: stored.mode, updatedAt: stored.updatedAt };
}

/** These two do not read the transactions, which take long with many years of them. */
export const getDataMode = (): DataMode => (readStateInfo(getDb()) ?? readOrCreate(getDb())).mode;
export function loadPreferences(): FinanceState['preferences'] {
  const db = getDb();
  return (readStateInfo(db) ? readRest(db) : readOrCreate(db).state).preferences;
}

/** The state as JSON, to be sent as it is. */
export function loadStateText(): string {
  const db = getDb();
  if (!readStateInfo(db)) readOrCreate(db);
  return readStateText(db);
}

/** Reads the state before it is needed, so that the first edit is as quick as the others. */
export function warmState(): void {
  if (!dbInstance?.isOpen || dbInstance.isTransaction) return;
  const stored = readStored(dbInstance);
  if (stored) stored.hasRightCodes ??= hasRightCodes(dbInstance, stored.state.transactions);
}

export function saveState(state: FinanceState, mode?: DataMode): void {
  const db = getDb();
  inTransaction(db, () => {
    const now = new Date().toISOString();
    const { stored } = writeState(db, readStored(db), state, { mode: mode ?? getDataMode(), now });
    keepState(db, stored);
  });
  keep();
}

/** Replaces everything with demo data. Refuses to run over real data. */
export function resetToDemoState(): { state: FinanceState; mode: 'MOCK' } {
  const db = getDb();
  if (getDataMode() === 'REAL' || process.env.FINANCE_HUB_DEMO !== '1') {
    const err = new Error(
      'Os dados demo não podem substituir dados reais. Nada foi alterado.'
    ) as Error & { statusCode: number };
    err.statusCode = 409;
    throw err;
  }
  const seed = createSeedState();
  db.exec(
    `DELETE FROM pluggy_items; DELETE FROM b3_import_logs; DELETE FROM transaction_codes;
     DELETE FROM sync_updates; DELETE FROM transaction_events;`
  );
  saveState(seed, 'MOCK');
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
    // The cofrinhos of before are gone, and the goals stay without them
    ...(currentState.path
      ? { path: { ...currentState.path, goals: currentState.path.goals.map((goal) => ({ ...goal, cofrinhos: [] })) } }
      : {}),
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
  keep();
}

export function deletePluggyItemRecord(itemId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM pluggy_items WHERE item_id = ?').run(itemId);
  keep();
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
  keep();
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
  },
  /** Receives what the write changed, after it is stored. */
  onSaved?: (changes: StateChanges) => void
): T {
  const db = getDb();
  let result: T;
  let changes: StateChanges;
  db.exec('BEGIN IMMEDIATE');
  try {
    const before = readStored(db) ?? storeInitialState(db);
    const outcome = mutator(shareState(before), before.mode);
    const now = new Date().toISOString();
    before.hasRightCodes ??= hasRightCodes(db, before.state.transactions);
    // Also writes the codes on the transactions, before they are stored and sent back
    const splices = recordHistory(db, before.state, outcome.state, {
      origin: outcome.origin ?? (outcome.update ? 'SYNC' : 'USER'),
      update: outcome.update,
      now,
      hasRightCodes: before.hasRightCodes,
    });
    const written = writeState(db, before, outcome.state, { mode: outcome.mode ?? before.mode, now, splices });
    changes = written.changes;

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
    keepState(db, { ...written.stored, hasRightCodes: true });
    result = outcome.result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
      forgetUndone(db);
    } catch {
      // ignore rollback error
      forgetState(db);
    }
    throw err;
  }
  keep();
  onSaved?.(changes);
  return result;
}
