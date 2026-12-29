import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  getDataMode,
  getDb,
  getDbPath,
  getVault,
  hasDatabaseFile,
  hasVaultFile,
  mutateStateAtomic,
  openImage,
  readVaultFile,
  toImage,
  writeWhole,
} from './db.ts';
import { convertOldFormat, forgetState } from './stateStore.ts';
import { isVault, packVault, readVaultHeader, unpackVault, withHeader, type VaultHeader } from './vaultFile.ts';

/** Only files created automatically are ever pruned; manual backups are kept forever. */
const AUTO_PREFIX = 'finance-hub-auto-';
const KEEP_NEWEST = 30;
const KEEP_DAILY = 30;
const DATA_TABLES = ['app_state', 'pluggy_items', 'b3_import_logs', 'audit_log'] as const;
/** Missing in backups made before each of them existed. */
const LATER_TABLES = ['state_transactions', 'sync_updates', 'transaction_events'] as const;

export function getBackupDir(): string {
  const custom = process.env.FINANCE_HUB_BACKUP_DIR?.trim();
  return custom ? path.resolve(custom) : path.join(path.dirname(getDbPath()), 'backups');
}

function timestampForFile(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/** Plain or encrypted. The one encrypted is never written to the disk in the open. */
function openBackup(file: string): DatabaseSync {
  const data = fs.readFileSync(file);
  if (!isVault(data)) return new DatabaseSync(file, { readOnly: true });
  const vault = getVault();
  if (!vault || readVaultHeader(data).id !== vault.header.id) {
    throw new Error(`Backup de outro banco, com outra senha: ${path.basename(file)}`);
  }
  return openImage(unpackVault(data, vault.key));
}

const hasTable = (db: DatabaseSync, name: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

/** Up to version 1.2 the transactions were inside the state; now each one is a row. */
function hasState(copy: DatabaseSync): boolean {
  if (!hasTable(copy, 'app_state')) return false;
  const row = copy
    .prepare(
      `SELECT json_type(state_json, '$.accounts') AS accounts, json_type(state_json, '$.transactions') AS inside
       FROM app_state WHERE id = 1`
    )
    .get() as { accounts: string | null; inside: string | null } | undefined;
  if (row?.inside) return row.inside === 'array';
  if (row?.accounts !== 'array' || !hasTable(copy, 'state_transactions')) return false;
  return copy.prepare('SELECT 1 FROM state_transactions WHERE NOT json_valid(tx_json) LIMIT 1').get() === undefined;
}

function assertHealthyBackup(file: string): void {
  const copy = openBackup(file);
  try {
    const check = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (check.integrity_check !== 'ok') {
      throw new Error(`Backup corrompido: ${path.basename(file)}`);
    }
    if (!hasState(copy)) throw new Error(`Backup sem dados do app: ${path.basename(file)}`);
  } finally {
    copy.close();
  }
}

function pruneAutoBackups(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(AUTO_PREFIX) && /\.(db|cofre)$/.test(f))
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
  const name = `${prefix}${timestampForFile()}-${process.hrtime.bigint() % 100000n}-${slug}`;
  if (hasVaultFile() && !getVault()) {
    // Without the password the file cannot be read, but it can be copied as it is
    const copy = path.join(dir, `${name}.cofre`);
    writeWhole(copy, readVaultFile());
    return copy;
  }

  const vault = getVault();
  const file = path.join(dir, `${name}.${vault ? 'cofre' : 'db'}`);
  if (vault) writeWhole(file, packVault(vault.header, vault.key, toImage(getDb())));
  else getDb().prepare('VACUUM INTO ?').run(file);
  assertHealthyBackup(file);
  if (!options?.manual) pruneAutoBackups(dir);
  return file;
}

/** Backs up real data before a risky write. Skipped in the demo and while there is no database. */
export function backupRealData(reason: string): string | null {
  if (!hasDatabaseFile() || getDataMode() !== 'REAL') return null;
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
  const from = openBackup(source);
  const copyRows = (table: string, verb = 'INSERT') => {
    const rows = from.prepare(`SELECT * FROM ${table}`).all() as Record<string, string | number | null>[];
    if (rows.length === 0) return;
    const columns = Object.keys(rows[0]);
    const insert = db.prepare(`${verb} INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
    for (const row of rows) insert.run(...columns.map((column) => row[column]));
  };
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of DATA_TABLES) {
        db.exec(`DELETE FROM ${table}`);
        copyRows(table);
      }
      for (const table of LATER_TABLES) {
        db.exec(`DELETE FROM ${table}`);
        if (hasTable(from, table)) copyRows(table);
      }
      convertOldFormat(db);
      // Codes given after the backup stay taken, so none ever names another transaction
      if (hasTable(from, 'transaction_codes')) {
        copyRows('transaction_codes', 'INSERT OR IGNORE');
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } finally {
    forgetState(db);
    from.close();
  }
  // An older backup has transactions without a code
  mutateStateAtomic((state) => ({ state, result: null }));
  return { previous };
}

/** Encrypts what was kept in the open: the old backups and a database left beside the encrypted one. */
export function convertBackups(): void {
  const vault = getVault();
  if (!vault) return;
  const dir = getBackupDir();
  const plain = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.db')).map((f) => [path.join(dir, f), path.join(dir, f.replace(/\.db$/, '.cofre'))])
    : [];
  const stray = getDbPath();
  if (hasVaultFile() && fs.existsSync(stray)) {
    plain.push([stray, path.join(dir, `finance-hub-manual-${timestampForFile()}-sem-senha.cofre`)]);
  }
  for (const [file, target] of plain) {
    let image: Buffer;
    try {
      const db = new DatabaseSync(file);
      try {
        image = toImage(db);
      } finally {
        db.close();
      }
    } catch {
      // Damaged: it is kept as it is, but not in the open
      image = fs.readFileSync(file);
    }
    const { atime, mtime } = fs.statSync(file);
    writeWhole(target, packVault(vault.header, vault.key, image));
    if (!unpackVault(fs.readFileSync(target), vault.key).equals(image)) throw new Error('Um backup criptografado saiu diferente.');
    fs.utimesSync(target, atime, mtime);
    for (const end of ['', '-wal', '-shm']) fs.rmSync(`${file}${end}`, { force: true, maxRetries: 10, retryDelay: 100 });
  }
}

/** The backups open with the password of today, not with the one of the day they were made. */
export function updateBackupHeaders(header: VaultHeader): void {
  const dir = getBackupDir();
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.cofre'))) {
    const file = path.join(dir, name);
    const data = fs.readFileSync(file);
    if (isVault(data) && readVaultHeader(data).id === header.id) writeWhole(file, withHeader(data, header));
  }
}
