/**
 * Changes the files of the app from one version to another, and back.
 * Runs under plain Node, while the app is closed: import nothing from node_modules here.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The server ends with this code to ask `npm start` for the change. */
export const UPDATE_EXIT_CODE = 75;
export const WORK_DIR = '.atualizacao';

export interface ReadyUpdate {
  from: string;
  to: string;
  /** Commit of the new version, only in a copy made with Git. */
  commit?: string;
}

interface Journal {
  entries: { name: string; had: boolean }[];
}

export const updatePaths = (root: string) => {
  const work = path.join(root, WORK_DIR);
  return {
    work,
    staged: path.join(work, 'nova'),
    previous: path.join(work, 'anterior'),
    ready: path.join(work, 'pronta.json'),
    journal: path.join(work, 'troca.json'),
    error: path.join(work, 'erro.json'),
    log: path.join(work, 'registro.txt'),
  };
};

/** The user's data, keys and notes. An update never moves, replaces or deletes them. */
export const isUserFile = (name: string): boolean =>
  /^(data|\.git|\.atualizacao)$|^\.env(?!\.example$)|\.local(\.|$)/i.test(name);

const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
};
const remove = (target: string) => fs.rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/** On Windows an antivirus may hold a folder for a moment. */
function move(from: string, to: string): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const isBusy = ['EPERM', 'EBUSY', 'EACCES'].includes((err as NodeJS.ErrnoException).code ?? '');
      if (!isBusy || attempt >= 40) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}

export const readReady = (root: string): ReadyUpdate | null => readJson<ReadyUpdate>(updatePaths(root).ready);

/** Puts the prepared version in place. The old files wait in `anterior`. */
export function swapFiles(root: string): void {
  const { staged, previous, journal } = updatePaths(root);
  remove(previous);
  fs.mkdirSync(previous, { recursive: true });
  const entries = fs
    .readdirSync(staged)
    .filter((name) => !isUserFile(name))
    .map((name) => ({ name, had: fs.existsSync(path.join(root, name)) }));
  // Written first: if the computer turns off in the middle, the next start undoes it
  fs.writeFileSync(journal, JSON.stringify({ entries } satisfies Journal));
  for (const { name, had } of entries) {
    if (had) move(path.join(root, name), path.join(previous, name));
    move(path.join(staged, name), path.join(root, name));
  }
}

/** Puts the old files back. Does nothing when no change was left halfway. */
export function undoSwap(root: string): boolean {
  const { previous, journal, staged, ready } = updatePaths(root);
  const change = readJson<Journal>(journal);
  if (!change) return false;
  for (const { name, had } of change.entries) {
    const old = path.join(previous, name);
    if (fs.existsSync(old)) {
      remove(path.join(root, name));
      move(old, path.join(root, name));
    } else if (!had) {
      remove(path.join(root, name));
    }
  }
  for (const target of [journal, ready, staged]) remove(target);
  return true;
}

/** After the new version answered. The old sources stay until the next update, without what can be rebuilt. */
export function finishSwap(root: string, update: ReadyUpdate): void {
  const { previous, journal, staged, ready, error } = updatePaths(root);
  remove(journal);
  // The files are already the ones of this commit: only Git still has to know it
  if (update.commit) execFileSync('git', ['reset', '--quiet', update.commit], { cwd: root, stdio: 'ignore' });
  for (const target of [ready, staged, error, path.join(previous, 'node_modules'), path.join(previous, 'dist')]) {
    remove(target);
  }
}

export function saveUpdateError(root: string, message: string): void {
  fs.mkdirSync(updatePaths(root).work, { recursive: true });
  fs.writeFileSync(updatePaths(root).error, JSON.stringify({ message }));
}
export const readUpdateError = (root: string): string | undefined =>
  readJson<{ message: string }>(updatePaths(root).error)?.message;
export const clearUpdateError = (root: string): void => remove(updatePaths(root).error);
