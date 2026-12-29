/**
 * `npm start`: builds the screens when they changed, opens the app and, when it asks, changes its version.
 * It stays outside the app because a program cannot replace its own files and open itself again.
 * Runs under plain Node: import nothing from node_modules here.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { getSourceKey, isBuilt, saveBuilt } from './buildStamp.ts';
import { UPDATE_EXIT_CODE, finishSwap, readReady, saveUpdateError, swapFiles, undoSwap } from './updateFiles.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const READY_TIMEOUT_MS = 60_000;
/** The source also has the tools of development; the published app does not. */
const PROGRAM = existsSync(path.join(ROOT, 'server/dev.ts')) ? 'server/dev.ts' : 'server/index.ts';

let app = null as ChildProcess | null;

/** Resolves when the app answers or ends, whichever comes first. */
function openApp(): { ready: Promise<boolean>; ended: Promise<number> } {
  const child = spawn(process.execPath, ['--import', 'tsx', PROGRAM, '--app', ...process.argv.slice(2)], {
    cwd: ROOT,
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, FINANCE_HUB_STARTER: '1' },
  });
  app = child;
  const ended = new Promise<number>((resolve) => {
    child.on('exit', (code) => resolve(code ?? 0));
    child.on('error', () => resolve(1));
  });
  const ready = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), READY_TIMEOUT_MS);
    child.on('message', (message) => {
      if (message !== 'ready') return;
      clearTimeout(timer);
      resolve(true);
    });
    void ended.then(() => {
      clearTimeout(timer);
      resolve(false);
    });
  });
  return { ready, ended };
}

// Ctrl+C reaches the app too: it closes first, and this program ends with it
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => app?.kill(signal));

if (undoSwap(ROOT)) {
  saveUpdateError(ROOT, 'A atualização foi interrompida. O app voltou para a versão anterior.');
  console.log('Uma atualização foi interrompida: o app voltou para a versão anterior.');
}

const key = getSourceKey(ROOT);
if (!isBuilt(ROOT, key)) {
  const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd: ROOT, stdio: 'inherit' });
  if (build.status !== 0) process.exit(build.status ?? 1);
  saveBuilt(ROOT, key);
}

let current = openApp();
for (;;) {
  const code = await current.ended;
  const update = code === UPDATE_EXIT_CODE ? readReady(ROOT) : null;
  if (!update) process.exit(code);

  console.log(`\nAtualizando da versão ${update.from} para a ${update.to}...`);
  let failure: string | null = null;
  try {
    swapFiles(ROOT);
    current = openApp();
    if (!(await current.ready)) failure = 'A versão nova não abriu.';
  } catch (err) {
    failure = `Não foi possível trocar os arquivos (${err instanceof Error ? err.message : err}).`;
  }

  if (failure) {
    app?.kill('SIGKILL');
    await current.ended;
    undoSwap(ROOT);
    saveUpdateError(ROOT, `${failure} O app voltou para a versão ${update.from}, e os seus dados não mudaram.`);
    console.error(`${failure} Voltando para a versão ${update.from}.`);
    current = openApp();
    continue;
  }
  try {
    finishSwap(ROOT, update);
  } catch (err) {
    // The new version is open and working: this is only about what was left behind
    console.error(`A limpeza da atualização não terminou: ${err instanceof Error ? err.message : err}`);
  }
}
