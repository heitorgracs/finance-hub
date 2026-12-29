/** Finds out if there is a newer version and prepares it beside the app, which goes on working meanwhile. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getLatest, isNewer, parseNews, type AppVersionInfo, type CopyKind, type VersionNews } from '../src/domain/appVersion.ts';
import { createBackup } from './backup.ts';
import { getVault, hasDatabaseFile, hasVaultFile, loadStateWithMeta } from './db.ts';
import { getSourceKey, saveBuilt } from './buildStamp.ts';
import { clearUpdateError, readUpdateError, updatePaths, type ReadyUpdate } from './updateFiles.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const NEWS_FILE = 'novidades.json';
const REPOSITORY = 'heitorgracs/finance-hub';
const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
/** Without them the prepared folder is not the app. */
const REQUIRED = ['package.json', 'package-lock.json', 'index.html', 'server/index.ts', 'server/start.ts', 'src/main.tsx', NEWS_FILE];

const paths = updatePaths(ROOT);
const checkFile = path.join(paths.work, 'verificacao.json');
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Tests point it at this computer. Any other address is ignored: what comes from it will run. */
const testSource = /^http:\/\/127\.0\.0\.1:\d+$/.exec(process.env.FINANCE_HUB_UPDATE_URL ?? '')?.[0];
const NEWS_URL = testSource ? `${testSource}/${NEWS_FILE}` : `https://raw.githubusercontent.com/${REPOSITORY}/main/${NEWS_FILE}`;
const PACKAGE_URL = testSource ? `${testSource}/pacote.tar.gz` : `https://codeload.github.com/${REPOSITORY}/tar.gz/refs/heads/main`;

const readNews = (dir: string) => parseNews(fs.readFileSync(path.join(dir, NEWS_FILE), 'utf8'));
const VERSION = readNews(ROOT)[0].version;

/** `npm start` leaves its settings in the environment, and another npm would obey them. */
function cleanEnv(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_/i.test(name)));
  // Nobody is at the terminal to answer
  return { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
}

function run(command: string, args: string[], options: { cwd?: string; timeoutMs?: number; shell?: boolean } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? ROOT,
      env: cleanEnv(),
      shell: options.shell,
      timeout: options.timeoutMs ?? 60_000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const all: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => { out.push(chunk); all.push(chunk); });
    child.stderr.on('data', (chunk: Buffer) => all.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve(Buffer.concat(out).toString('utf8'));
      fs.mkdirSync(paths.work, { recursive: true });
      fs.writeFileSync(paths.log, Buffer.concat(all));
      reject(new Error(`${path.basename(command)} terminou com erro`));
    });
  });
}
const git = (...args: string[]) => run('git', args);

let kindPromise: Promise<CopyKind> | null = null;
/** Only a clone of the published repository updates itself: anywhere else it would destroy somebody's work. */
const getKind = (): Promise<CopyKind> =>
  (kindPromise ??= (async () => {
    if (!fs.existsSync(path.join(ROOT, '.git'))) return 'ZIP';
    const url = await git('config', '--get', 'remote.origin.url').catch(() => '');
    return new RegExp(`[/:]${REPOSITORY}(\\.git)?/?$`, 'i').test(url.trim()) ? 'GIT' : 'DEV';
  })());

async function download(url: string, timeoutMs: number): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Git also reads a private repository, with the access the user already has. */
async function fetchCommit(): Promise<string> {
  await git('fetch', '--quiet', 'origin', 'main');
  return (await git('rev-parse', 'FETCH_HEAD')).trim();
}

interface SavedCheck {
  news: VersionNews[];
  checkedAt: string;
}
const readCheck = (): SavedCheck | null => {
  try {
    return JSON.parse(fs.readFileSync(checkFile, 'utf8')) as SavedCheck;
  } catch {
    return null;
  }
};
let lastAttempt = 0;
let checkError: string | undefined;
let checking: Promise<void> | null = null;

async function check(): Promise<void> {
  lastAttempt = Date.now();
  try {
    const text =
      (await getKind()) === 'GIT'
        ? await git('show', `${await fetchCommit()}:${NEWS_FILE}`)
        : (await download(NEWS_URL, 15_000)).toString('utf8');
    const saved: SavedCheck = { news: parseNews(text), checkedAt: new Date().toISOString() };
    fs.mkdirSync(paths.work, { recursive: true });
    fs.writeFileSync(checkFile, JSON.stringify(saved));
    checkError = undefined;
  } catch (err) {
    console.error('[versão]', messageOf(err));
    checkError = 'Não foi possível falar com o GitHub.';
  }
}

let phase: AppVersionInfo['phase'];
/** Of this run. What happened while the app was closed is left in a file by server/start.ts. */
let failure: string | undefined;

/** `force` is the user asking now; otherwise once a day, and never with the notice turned off. */
export async function getVersionInfo(force = false): Promise<AppVersionInfo> {
  const kind = await getKind();
  if (kind !== 'DEV' && !phase) {
    const last = Date.parse(readCheck()?.checkedAt ?? '') || 0;
    const isLocked = hasVaultFile() && !getVault();
    const isDue =
      !isLocked &&
      loadStateWithMeta().state.preferences.checkForUpdates !== false &&
      Date.now() - last > DAY_MS &&
      Date.now() - lastAttempt > RETRY_MS;
    if (force || isDue) await (checking ??= check().finally(() => { checking = null; }));
  }
  const saved = kind === 'DEV' ? null : readCheck();
  return {
    version: VERSION,
    kind,
    canUpdate: kind !== 'DEV' && process.env.FINANCE_HUB_STARTER === '1',
    latest: saved ? getLatest(saved.news, VERSION) : undefined,
    checkedAt: saved?.checkedAt,
    checkError,
    phase,
    updateError: failure ?? readUpdateError(ROOT),
  };
}

/** A copy made with Git may have changes of its own, and those are not thrown away. */
async function assertCleanClone(commit: string): Promise<void> {
  if ((await git('status', '--porcelain', '--untracked-files=no')).trim()) {
    throw new Error('Há arquivos do app modificados nesta pasta. Desfaça as mudanças com o Git e tente de novo.');
  }
  const branch = await git('symbolic-ref', '--short', 'HEAD').catch(() => '');
  const isBehind = await git('merge-base', '--is-ancestor', 'HEAD', commit).then(() => true, () => false);
  if (branch.trim() !== 'main' || !isBehind) {
    throw new Error('Esta pasta tem commits próprios. Atualize com o Git.');
  }
}

async function unpack(archive: string): Promise<void> {
  // The one from Windows, by its path: another `tar`, as the one from Git, reads "C:" as a computer
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await run(tar, ['-xzf', path.relative(paths.staged, archive), '--strip-components=1'], { cwd: paths.staged });
}

function assertUsable(target: string): void {
  const missing = REQUIRED.filter((file) => !fs.existsSync(path.join(paths.staged, file)));
  if (missing.length > 0) throw new Error('A versão baixada está incompleta.');
  if (isNewer(target, readNews(paths.staged)[0].version)) throw new Error('A versão baixada não é a esperada. Tente de novo em alguns minutos.');
  const { engines } = JSON.parse(fs.readFileSync(path.join(paths.staged, 'package.json'), 'utf8')) as { engines?: { node?: string } };
  const node = Number(/\d+/.exec(engines?.node ?? '')?.[0] ?? 0);
  if (Number(process.versions.node.split('.')[0]) < node) {
    throw new Error(`A versão nova precisa do Node.js ${node} ou mais novo. Instale-o em nodejs.org e tente de novo.`);
  }
}

async function prepare(target: string): Promise<void> {
  phase = 'BACKUP';
  if (hasDatabaseFile()) createBackup('antes-de-atualizar', { manual: true });

  phase = 'DOWNLOAD';
  fs.rmSync(paths.staged, { recursive: true, force: true, maxRetries: 5 });
  fs.mkdirSync(paths.staged, { recursive: true });
  const archive = path.join(paths.work, 'pacote.tar.gz');
  let commit: string | undefined;
  if ((await getKind()) === 'GIT') {
    commit = await fetchCommit();
    await assertCleanClone(commit);
    await git('archive', '--format=tar.gz', '--prefix=finance-hub/', '-o', archive, commit);
  } else {
    fs.writeFileSync(archive, await download(PACKAGE_URL, 5 * 60_000));
  }
  await unpack(archive);
  fs.rmSync(archive, { force: true });
  assertUsable(target);

  phase = 'PREPARE';
  // No package of the app needs a script to install, and a tampered one would run it with the user's access
  const install = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'];
  const inStaged = { cwd: paths.staged, timeoutMs: 10 * 60_000 };
  const npm = process.env.npm_execpath;
  try {
    if (npm && /npm-cli\.js$/.test(npm)) await run(process.execPath, [npm, ...install], inStaged);
    else await run(`npm ${install.join(' ')}`, [], { ...inStaged, shell: true });
    const key = getSourceKey(paths.staged);
    await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], inStaged);
    saveBuilt(paths.staged, key);
  } catch {
    throw new Error('Não foi possível preparar a versão nova. O motivo está em .atualizacao/registro.txt.');
  }
  const ready: ReadyUpdate = { from: VERSION, to: readNews(paths.staged)[0].version, commit };
  fs.writeFileSync(paths.ready, JSON.stringify(ready));
}

/** Answers at once; the screens follow the phases. `restart` closes the app with UPDATE_EXIT_CODE. */
export async function startUpdate(restart: () => void): Promise<AppVersionInfo> {
  const info = await getVersionInfo();
  // Read again: another click may have started it while the version was being read
  if (phase) return { ...info, phase };
  if (!info.canUpdate) throw new Error('Esta cópia não se atualiza sozinha. Abra o app com npm start.');
  if (!info.latest) throw new Error('Você já está na última versão.');
  clearUpdateError(ROOT);
  failure = undefined;
  phase = 'BACKUP';
  void prepare(info.latest.version)
    .then(() => {
      phase = 'RESTART';
      // Time for the screens to read the last phase
      setTimeout(restart, 1500);
    })
    .catch((err: unknown) => {
      phase = undefined;
      failure = `${messageOf(err)} Nada mudou no app.`;
      console.error('[versão]', failure);
      fs.rmSync(paths.staged, { recursive: true, force: true, maxRetries: 5 });
    });
  return { ...info, phase, updateError: undefined };
}
