/**
 * The password of the app. Without it there is no key, and without the key the database is noise:
 * the lock is the encryption itself, not a screen in front of the data.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { parse } from 'dotenv';
import { convertBackups, updateBackupHeaders } from './backup.ts';
import {
  closeVault,
  convertToVault,
  getDbPath,
  getSecret,
  getVault,
  hasDatabaseFile,
  hasVaultFile,
  loadStateWithMeta,
  openVault,
  readVaultFile,
  saveSecrets,
  setVaultHeader,
} from './db.ts';
import {
  cleanRecoveryCode,
  createRecoveryCode,
  getPasswordProblem,
  openKey,
  readVaultHeader,
  sealKey,
  type VaultHeader,
} from './vaultFile.ts';

/** OFF: the test suites. NONE: no password yet. */
export type LockState = 'OFF' | 'NONE' | 'LOCKED' | 'OPEN';

const DEFAULT_MINUTES = 15;
const SECRET_NAMES = ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'BINANCE_API_KEY', 'BINANCE_API_SECRET'];
/** A database somewhere else, as in the tests, never touches the .env of the app. */
const getEnvFile = () =>
  process.env.FINANCE_HUB_DB_PATH?.trim() ? path.join(path.dirname(getDbPath()), '.env') : path.resolve(process.cwd(), '.env');

const isOff = () => process.env.FINANCE_HUB_DEMO === '1' || getDbPath() === ':memory:';

export function getLockState(): LockState {
  if (getVault()) return 'OPEN';
  if (hasVaultFile()) return 'LOCKED';
  return isOff() ? 'OFF' : 'NONE';
}

const httpError = (statusCode: number, message: string, code?: string) =>
  Object.assign(new Error(message), { statusCode, body: code ? { code } : undefined });

// ---------------------------------------------------------------- sessions

/**
 * Who typed the password. Another user of this computer reaches the same address, so an open
 * database is not enough: each browser proves it with a cookie that scripts cannot read.
 */
const sessions = new Set<string>();
let lastUse = 0;
let running = 0;

const cookieName = () => `financehub_${process.env.PORT ?? '3001'}`;
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

function hasSession(req: Request): boolean {
  const name = `${cookieName()}=`;
  const token = (req.get('Cookie') ?? '').split(/;\s*/).find((part) => part.startsWith(name))?.slice(name.length);
  if (!token) return false;
  const mine = Buffer.from(fingerprint(token));
  return [...sessions].some((known) => timingSafeEqual(Buffer.from(known), mine));
}

function startSession(res: Response): void {
  const token = randomBytes(32).toString('base64url');
  sessions.add(fingerprint(token));
  lastUse = Date.now();
  res.cookie(cookieName(), token, { httpOnly: true, sameSite: 'strict', path: '/' });
}

export function lockNow(): void {
  sessions.clear();
  closeVault();
}

const getMinutes = (): number => loadStateWithMeta().state.preferences.autoLockMinutes ?? DEFAULT_MINUTES;

/** Forgets the key after a while without use. Never in the middle of a request, such as a sync. */
export function lockIfIdle(now = Date.now()): boolean {
  // Before the first data there is no file yet, and closing would lose the password
  if (getLockState() !== 'OPEN' || running > 0 || !hasVaultFile()) return false;
  const minutes = getMinutes();
  if (minutes === 0 || now - lastUse < minutes * 60_000) return false;
  lockNow();
  return true;
}
setInterval(() => lockIfIdle(), 15_000).unref();

/** Mounted on /api, so that Express itself decides what is under it: it also accepts /API. */
export function requirePassword(req: Request, res: Response, next: NextFunction): void {
  const state = getLockState();
  if (state === 'OFF') return next();
  // Says only that the app is there, and which version it is
  const isPublic = req.method === 'GET' && (req.path === '/health' || req.path === '/app/version');
  if (state === 'LOCKED' || (state === 'OPEN' && !hasSession(req))) {
    if (isPublic) return next();
    return next(httpError(401, 'O app está bloqueado. Digite a sua senha.', 'LOCKED'));
  }
  const isWrite = !['GET', 'HEAD'].includes(req.method) && !req.path.startsWith('/app/');
  if (state === 'NONE' && isWrite && !hasDatabaseFile()) {
    return next(httpError(428, 'Crie a senha do app antes de salvar os primeiros dados.', 'PASSWORD_NEEDED'));
  }
  running += 1;
  res.on('close', () => {
    running -= 1;
  });
  next();
}

/** False for whoever has not typed the password: they learn nothing about the data. */
export const canSee = (req: Request): boolean =>
  ['OFF', 'NONE'].includes(getLockState()) || (getLockState() === 'OPEN' && hasSession(req));

// ---------------------------------------------------------------- attempts

let queue: Promise<unknown> = Promise.resolve();
let failures = 0;
let waitUntil = 0;

/** One password at a time, and each mistake after the fourth costs more time. */
function attempt<T>(task: () => Promise<T | null>, message: string): Promise<T> {
  const turn = queue.then(async () => {
    const wait = waitUntil - Date.now();
    if (wait > 0) throw httpError(429, `Muitas tentativas. Espere ${Math.ceil(wait / 1000)} segundos.`, 'WAIT');
    const result = await task();
    if (result === null) {
      failures += 1;
      if (failures > 4) waitUntil = Date.now() + Math.min(300, 5 * 2 ** (failures - 5)) * 1000;
      throw httpError(403, message, 'WRONG');
    }
    failures = 0;
    waitUntil = 0;
    return result;
  });
  queue = turn.catch(() => undefined);
  return turn;
}
const inOrder = <T>(task: () => Promise<T>): Promise<T> => {
  const turn = queue.then(task);
  queue = turn.catch(() => undefined);
  return turn;
};

// ---------------------------------------------------------------- keys of Pluggy and Binance

/**
 * Takes the keys out of the .env, where anyone who opens the file reads them. They go to the
 * encrypted database first; only then are the values erased. A key typed there later replaces the old one.
 */
export function absorbKeys(file = getEnvFile()): void {
  if (!getVault() || !hasVaultFile() || !fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const typed = Object.entries(parse(text)).filter(([name, value]) => SECRET_NAMES.includes(name) && value.trim());
  if (typed.length === 0) return;
  saveSecrets(Object.fromEntries(typed.map(([name, value]) => [name, value.trim()])));
  if (typed.some(([name, value]) => getSecret(name, true) !== value.trim())) return;
  const names = typed.map(([name]) => name);
  const clean = text.replace(/^([ \t]*(?:export[ \t]+)?([A-Z_]+)[ \t]*=).*$/gm, (line, start: string, name: string) =>
    names.includes(name) ? start : line
  );
  fs.writeFileSync(file, clean);
  for (const name of names) delete process.env[name];
}

// ---------------------------------------------------------------- password

async function createHeader(key: Buffer, password: string, id = randomUUID() as string): Promise<{ header: VaultHeader; code: string }> {
  const code = createRecoveryCode();
  const header = {
    id,
    password: await sealKey(key, password, id),
    recovery: await sealKey(key, cleanRecoveryCode(code), id),
  };
  return { header, code };
}

const checkNew = (password: unknown): string => {
  const problem = getPasswordProblem(password);
  if (problem) throw httpError(400, problem);
  return password as string;
};
const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 256) : '');

/** Returns the recovery code, which is shown once and stored nowhere. */
export function createPassword(password: unknown): Promise<string> {
  const chosen = checkNew(password);
  return inOrder(async () => {
    if (getLockState() !== 'NONE') throw httpError(409, 'O app já tem uma senha.');
    const key = randomBytes(32);
    const { header, code } = await createHeader(key, chosen);
    convertToVault(header, key);
    lastUse = Date.now();
    convertBackups();
    absorbKeys();
    return code;
  });
}

const currentHeader = (): VaultHeader => getVault()?.header ?? readVaultHeader(readVaultFile());

export async function unlock(password: unknown): Promise<void> {
  if (getLockState() === 'NONE') throw httpError(409, 'O app ainda não tem senha.');
  const header = currentHeader();
  const key = await attempt(() => openKey(header.password, text(password), header.id), 'Senha errada.');
  if (getVault()) key.fill(0);
  else {
    openVault(header, key);
    lastUse = Date.now();
    convertBackups();
    absorbKeys();
  }
}

/** A new password under the same key. The code used, or the one there was, stops working. */
async function replacePassword(key: Buffer, password: string): Promise<string> {
  const { header, code } = await createHeader(key, password, currentHeader().id);
  setVaultHeader(header);
  updateBackupHeaders(header);
  return code;
}

export async function recover(code: unknown, password: unknown): Promise<string> {
  const chosen = checkNew(password);
  if (getLockState() === 'NONE') throw httpError(409, 'O app ainda não tem senha.');
  const header = currentHeader();
  const key = await attempt(
    () => openKey(header.recovery, cleanRecoveryCode(text(code)), header.id),
    'Código errado. Confira cada grupo de quatro letras e números.'
  );
  if (!getVault()) openVault(header, key);
  lastUse = Date.now();
  sessions.clear();
  return inOrder(() => replacePassword(getVault()!.key, chosen));
}

export async function changePassword(current: unknown, next: unknown): Promise<string> {
  const chosen = checkNew(next);
  const header = currentHeader();
  (await attempt(() => openKey(header.password, text(current), header.id), 'A senha atual está errada.')).fill(0);
  sessions.clear();
  return inOrder(() => replacePassword(getVault()!.key, chosen));
}

// ---------------------------------------------------------------- routes

export const lockRoutes = Router();

const route =
  (task: (req: Request, res: Response) => Promise<object> | object) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await task(req, res));
    } catch (err) {
      next(err);
    }
  };
const body = (req: Request) => (req.body ?? {}) as Record<string, unknown>;
const mustBeOpen = (req: Request) => {
  if (getLockState() !== 'OPEN' || !hasSession(req)) throw httpError(401, 'O app está bloqueado. Digite a sua senha.', 'LOCKED');
};
const describe = (req: Request) => {
  const state = getLockState();
  return { state: state === 'OPEN' && !hasSession(req) ? 'LOCKED' : state, hasData: hasDatabaseFile() };
};

lockRoutes.get('/', route((req) => describe(req)));
lockRoutes.post(
  '/create',
  route(async (req, res) => {
    const recoveryCode = await createPassword(body(req).password);
    startSession(res);
    return { recoveryCode };
  })
);
lockRoutes.post(
  '/open',
  route(async (req, res) => {
    await unlock(body(req).password);
    startSession(res);
    return { ok: true };
  })
);
lockRoutes.post(
  '/recover',
  route(async (req, res) => {
    const recoveryCode = await recover(body(req).code, body(req).password);
    startSession(res);
    return { recoveryCode };
  })
);
lockRoutes.post(
  '/change',
  route(async (req, res) => {
    mustBeOpen(req);
    const recoveryCode = await changePassword(body(req).current, body(req).password);
    startSession(res);
    return { recoveryCode };
  })
);
lockRoutes.post(
  '/alive',
  route((req) => {
    if (getLockState() === 'OPEN' && hasSession(req)) lastUse = Date.now();
    return describe(req);
  })
);
lockRoutes.post(
  '/close',
  route((req) => {
    mustBeOpen(req);
    if (hasVaultFile()) lockNow();
    return { ok: true };
  })
);
