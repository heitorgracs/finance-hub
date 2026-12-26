import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { getDbPath } from './db.ts';

const run = promisify(execFile);

/**
 * What the browser lets the screens do. `connect-src 'self'` is the promise made to the user, kept
 * by the browser: a page of the app can only send data to this computer. The one window from
 * outside is the Pluggy one, which asks for the bank.
 */
const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  'frame-src https://connect.pluggy.ai',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Content-Security-Policy', PAGE_POLICY);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  // Balances and transactions must not stay in the browser's cache on disk
  if (/^\/api(\/|$)/i.test(req.path)) res.setHeader('Cache-Control', 'no-store');
  next();
}

const CLOUD_FOLDERS: [RegExp, string][] = [
  [/^onedrive/i, 'OneDrive'],
  [/^dropbox/i, 'Dropbox'],
  [/^(google drive|googledrive|meu drive|my drive)/i, 'Google Drive'],
  [/^(icloud ?drive|com~apple~clouddocs)/i, 'iCloud'],
];

/** The service that would copy this folder to the internet, if the app was put inside one. */
export function getCloudFolder(dir: string): string | null {
  for (const part of dir.split(/[\\/]+/)) {
    const found = CLOUD_FOLDERS.find(([name]) => name.test(part));
    if (found) return found[1];
  }
  return null;
}

/** Leaves a file or folder, and what is inside it, open only to whoever runs the app. */
export async function restrictToOwner(target: string): Promise<void> {
  const isFolder = fs.statSync(target).isDirectory();
  if (process.platform !== 'win32') {
    fs.chmodSync(target, isFolder ? 0o700 : 0o600);
    return;
  }
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const { stdout } = await run(path.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { windowsHide: true });
  const owner = /S-1-[\d-]+/.exec(stdout)?.[0];
  if (!owner) throw new Error('Conta do Windows não reconhecida.');
  // The system and the administrators stay: Windows needs them for its own backups and repairs.
  // By number, because the names change with the language.
  const access = isFolder ? ':(OI)(CI)F' : ':F';
  const grants = [owner, 'S-1-5-18', 'S-1-5-32-544'].map((sid) => `*${sid}${access}`);
  await run(path.join(system, 'icacls.exe'), [target, '/inheritance:r', '/grant:r', ...grants, '/q'], { windowsHide: true });
}

let filesProtected: boolean | null = null;

/** Null before there is anything to protect. */
export const areFilesProtected = (): boolean | null => filesProtected;

/** Runs when the app opens and when the database is created. A failure never stops the app. */
export async function protectUserFiles(root = process.cwd()): Promise<void> {
  const db = getDbPath();
  if (db === ':memory:') return;
  const dataDir = path.join(root, 'data');
  // A database somewhere else may share its folder with files that are not from the app
  const targets = [path.join(root, '.env'), path.dirname(db) === dataDir ? dataDir : db].filter((f) => fs.existsSync(f));
  if (targets.length === 0) return;
  try {
    for (const target of targets) await restrictToOwner(target);
    filesProtected = true;
  } catch (err) {
    filesProtected = false;
    console.error('[segurança] Não foi possível restringir os arquivos:', err instanceof Error ? err.message : err);
  }
}
