import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDb, getDbPath, loadStateWithMeta, mutateStateAtomic } from './db.ts';

/** Only files created automatically are ever pruned; manual backups are kept forever. */
const AUTO_PREFIX = 'finance-hub-auto-';
const KEEP_NEWEST = 30;
const KEEP_DAILY = 30;
const DATA_TABLES = ['app_state', 'pluggy_items', 'b3_import_logs', 'audit_log'] as const;
/** Missing in backups made before there was a history. */
const HISTORY_TABLES = ['sync_updates', 'transaction_events'] as const;

export function getBackupDir(): string {
  const custom = process.env.FINANCE_HUB_BACKUP_DIR?.trim();
  return custom ? path.resolve(custom) : path.join(path.dirname(getDbPath()), 'backups');
}

function timestampForFile(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function assertHealthyBackup(file: string): void {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    const check = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (check.integrity_check !== 'ok') {
      throw new Error(`Backup corrompido: ${path.basename(file)}`);
    }
    const row = copy.prepare('SELECT state_json FROM app_state WHERE id = 1').get() as
      | { state_json: string }
      | undefined;
    const state = row ? (JSON.parse(row.state_json) as { transactions?: unknown }) : null;
    if (!state || !Array.isArray(state.transactions)) {
      throw new Error(`Backup sem dados do app: ${path.basename(file)}`);
    }
  } finally {
    copy.close();
  }
}

function pruneAutoBackups(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(AUTO_PREFIX) && f.endsWith('.db'))
    .sort()
    .reverse();

  const keep = new Set(files.slice(0, KEEP_NEWEST));
  const days = new Set<string>();
  for (const file of files) {
    const day = file.slice(AUTO_PREFIX.length, AUTO_PREFIX.length + 10);
    if (days.has(day) || days.size >= KEEP_DAILY) continue;
    days.add(day);
    keep.add(file);
  }

  for (const file of files) {
    if (keep.has(file)) continue;
    try {
      fs.rmSync(path.join(dir, file), { force: true });
    } catch {
      // A locked old backup is harmless; the next run retries.
    }
  }
}

/** Writes and verifies a consistent copy of the live database. Throws if it cannot. */
export function createBackup(reason: string, options?: { manual?: boolean }): string {
  const dir = getBackupDir();
  fs.mkdirSync(dir, { recursive: true });
  const slug = reason.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'backup';
  const prefix = options?.manual ? 'finance-hub-manual-' : AUTO_PREFIX;
  const file = path.join(
    dir,
    `${prefix}${timestampForFile()}-${process.hrtime.bigint() % 100000n}-${slug}.db`
  );

  getDb().prepare('VACUUM INTO ?').run(file);
  assertHealthyBackup(file);
  if (!options?.manual) pruneAutoBackups(dir);
  return file;
}

/** Backs up real data before a risky write. Demo and in-memory databases are skipped. */
export function backupRealData(reason: string): string | null {
  if (getDbPath() === ':memory:' || loadStateWithMeta().mode !== 'REAL') return null;
  return createBackup(reason);
}

/**
 * Replaces the data with the contents of a backup, in one transaction.
 * The current data is backed up first, so a restore can itself be undone.
 */
export function restoreBackup(file: string): { previous: string } {
  const source = path.resolve(file);
  if (!fs.existsSync(source)) throw new Error(`Backup não encontrado: ${source}`);
  assertHealthyBackup(source);

  const previous = createBackup('antes-de-restaurar', { manual: true });
  const db = getDb();
  db.prepare('ATTACH DATABASE ? AS restore_src').run(source);
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of DATA_TABLES) {
        db.exec(`DELETE FROM main.${table}; INSERT INTO main.${table} SELECT * FROM restore_src.${table};`);
      }
      const inBackup = new Set(
        (db.prepare("SELECT name FROM restore_src.sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
          (row) => row.name
        )
      );
      for (const table of HISTORY_TABLES) {
        db.exec(`DELETE FROM main.${table};`);
        if (inBackup.has(table)) db.exec(`INSERT INTO main.${table} SELECT * FROM restore_src.${table};`);
      }
      // Codes given after the backup stay taken, so none ever names another transaction
      if (inBackup.has('transaction_codes')) {
        db.exec('INSERT OR IGNORE INTO main.transaction_codes SELECT * FROM restore_src.transaction_codes;');
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } finally {
    db.exec('DETACH DATABASE restore_src');
  }
  // An older backup has transactions without a code
  mutateStateAtomic((state) => ({ state, result: null }));
  return { previous };
}
