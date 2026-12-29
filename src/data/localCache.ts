import type { FinanceState } from '../domain/types';
import { STATE_VERSION } from './defaults';

const STORAGE_KEY = 'finance_hub_state_v1';
const SAVED_AT_KEY = 'finance_hub_state_saved_at';

function asState(value: unknown): FinanceState | null {
  const state = value as Partial<FinanceState> | null | undefined;
  const isValid =
    state?.version === STATE_VERSION &&
    Array.isArray(state.transactions) &&
    Array.isArray(state.accounts) &&
    Array.isArray(state.buckets);
  return isValid ? (state as FinanceState) : null;
}

// ---------------------------------------------------------------- small states, of the demonstration

export function readCachedState(storage: Storage = window.localStorage, key = STORAGE_KEY): FinanceState | null {
  try {
    return asState(JSON.parse(storage.getItem(key) ?? 'null'));
  } catch {
    return null;
  }
}

export function writeCachedState(state: FinanceState): void {
  if (!isCacheAllowed) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.localStorage.setItem(SAVED_AT_KEY, new Date().toISOString());
  } catch {
    // No room: an older copy would pass for this one
    removeFromStorage();
  }
}

function removeFromStorage(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(SAVED_AT_KEY);
  } catch {
    // Nothing was kept, then
  }
}

// ---------------------------------------------------------------- copy of the real data

/**
 * What the server answered, as it came, in IndexedDB: localStorage holds 5 MB, and twenty years of
 * data have 40. The text is never parsed to be kept, so the screen does not stop meanwhile.
 */
interface SavedCopy {
  answer: Blob;
  revision: string;
}
export interface CachedCopy {
  state: FinanceState;
  /** Null for copies made before the date was kept. */
  savedAt: string | null;
}

const DATABASE = 'finance_hub';
const STORE = 'copy';
const KEY = 'state';
/** Apart, so that confirming the copy does not write it again. */
const DATE_KEY = 'savedAt';

const settle = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
  });

async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = window.indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const db = await settle(opening);
  try {
    const transaction = db.transaction(STORE, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB'));
    });
    const [result] = await Promise.all([settle(run(transaction.objectStore(STORE))), done]);
    return result;
  } finally {
    db.close();
  }
}

/** With a password the data is encrypted on disk, and a copy here would not be. */
let isCacheAllowed = true;
export const canKeepCopy = (): boolean => isCacheAllowed;
export function clearCachedState(): void {
  isCacheAllowed = false;
  removeFromStorage();
  void removeCopy();
}

const removeCopy = (): Promise<void> =>
  inStore('readwrite', (store) => store.clear()).then(
    () => undefined,
    () => undefined
  );

/** Replaces the copy, or leaves none: an old one would pass for this one. */
export async function saveCopy(answer: Blob, revision: string): Promise<void> {
  if (!isCacheAllowed) return;
  const copy: SavedCopy = { answer, revision };
  try {
    await inStore('readwrite', (store) => {
      store.put(new Date().toISOString(), DATE_KEY);
      return store.put(copy, KEY);
    });
  } catch {
    await removeCopy();
  }
  // Of the versions that kept the copy there
  removeFromStorage();
  // The password may have been created meanwhile
  if (!isCacheAllowed) await removeCopy();
}

const readSaved = (): Promise<SavedCopy | null> =>
  inStore('readonly', (store) => store.get(KEY) as IDBRequest<SavedCopy | undefined>).then(
    (saved) => saved ?? null,
    () => null
  );

/** True when this revision is already kept; its date becomes now, since it is still what the database has. */
export async function confirmCopy(revision: string): Promise<boolean> {
  const saved = await readSaved();
  if (saved?.revision !== revision || !isCacheAllowed) return false;
  await inStore('readwrite', (store) => store.put(new Date().toISOString(), DATE_KEY));
  return true;
}

/** The last data this browser saw, or null when there is none it can use. */
export async function readCopy(): Promise<CachedCopy | null> {
  const saved = await readSaved();
  try {
    const state = saved && asState((JSON.parse(await saved.answer.text()) as { state?: unknown }).state);
    if (state) return { state, savedAt: await inStore('readonly', (store) => store.get(DATE_KEY) as IDBRequest<string>) };
  } catch {
    // Damaged: the same as having none
  }
  const old = readCachedState();
  return old && { state: old, savedAt: window.localStorage.getItem(SAVED_AT_KEY) };
}
