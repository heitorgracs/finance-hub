import type { FinanceState } from '../domain/types';
import { STATE_VERSION } from './defaults';

const STORAGE_KEY = 'finance_hub_state_v1';
const SAVED_AT_KEY = 'finance_hub_state_saved_at';

/** Copy of the last state this browser saw, or null when there is none it can use. */
export function readCachedState(storage: Storage = window.localStorage, key = STORAGE_KEY): FinanceState | null {
  try {
    const parsed = JSON.parse(storage.getItem(key) ?? 'null') as Partial<FinanceState> | null;
    const isValid =
      parsed?.version === STATE_VERSION &&
      Array.isArray(parsed.transactions) &&
      Array.isArray(parsed.accounts) &&
      Array.isArray(parsed.buckets);
    return isValid ? (parsed as FinanceState) : null;
  } catch {
    return null;
  }
}

export function writeCachedState(state: FinanceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.localStorage.setItem(SAVED_AT_KEY, new Date().toISOString());
  } catch {
    // No room or no permission: the database is what counts
  }
}

/** When the copy was made. Null for copies made before the date was kept. */
export function readCachedAt(): string | null {
  try {
    return window.localStorage.getItem(SAVED_AT_KEY);
  } catch {
    return null;
  }
}
