/** The version of the app and its update, shared by the menu, the window and Configurações. */
import { useSyncExternalStore } from 'react';
import type { AppVersionInfo } from '../domain/appVersion';
import { IS_DEMO } from './demo';
import { isDemoSession } from './demoSession';

interface UpdateView {
  info: AppVersionInfo | null;
  isOpen: boolean;
  isChecking: boolean;
  /** Version being installed, from the click until the page reloads. */
  target: string | null;
  error: string | null;
}

/** Longer than the starter waits for a version that does not open, plus going back to the old one. */
const GIVE_UP_MS = 5 * 60_000;
const POLL_MS = 1000;
const ASKED = 'finance_hub_update_asked';
const FAILED = 'finance_hub_update_failed';
const UPDATED = 'finance_hub_updated_to';

let view: UpdateView = { info: null, isOpen: false, isChecking: false, target: null, error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<UpdateView>) => {
  view = { ...view, ...patch };
  for (const listener of listeners) listener();
};
export const useAppUpdate = (): UpdateView =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => view
  );

async function call(url: string, method: 'GET' | 'POST' = 'GET'): Promise<AppVersionInfo> {
  const res = await fetch(url, { method, cache: 'no-store' });
  const body = (await res.json().catch(() => ({}))) as AppVersionInfo & { error?: string };
  if (!res.ok || typeof body.version !== 'string') throw new Error(body.error ?? 'O servidor do app não respondeu.');
  return body;
}

/** The window opens by itself once for each version or failure; after that it waits for the user. */
function isFirstTime(key: string, value: string): boolean {
  try {
    if (window.localStorage.getItem(key) === value) return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function loadAppVersion(): Promise<void> {
  if (IS_DEMO || isDemoSession() || view.target) return;
  try {
    const info = await call('/api/app/version');
    set({ info });
    if (info.phase && info.latest) void follow(info.latest.version);
    else if (info.updateError) {
      if (isFirstTime(FAILED, info.updateError)) set({ error: info.updateError, isOpen: true });
    } else if (info.canUpdate && info.latest && isFirstTime(ASKED, info.latest.version)) set({ isOpen: true });
  } catch {
    // Knowing the version is not needed to use the app, and Configurações shows that it is unknown
  }
}

export async function checkAppVersion(): Promise<void> {
  set({ isChecking: true });
  try {
    set({ info: await call('/api/app/version/check', 'POST') });
  } catch (err) {
    if (view.info) set({ info: { ...view.info, checkError: (err as Error).message } });
  } finally {
    set({ isChecking: false });
  }
}

export async function startAppUpdate(): Promise<void> {
  const target = view.info?.latest?.version;
  if (!target || view.target) return;
  set({ target, error: null });
  try {
    set({ info: await call('/api/app/update', 'POST') });
    void follow(target);
  } catch (err) {
    set({ target: null, error: (err as Error).message });
  }
}

/** The app stops answering while it changes: that is part of the way, not a failure. */
async function follow(target: string): Promise<void> {
  set({ target, isOpen: true, error: null });
  const start = Date.now();
  while (Date.now() - start < GIVE_UP_MS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const info = await call('/api/app/version').catch(() => null);
    if (!info) continue;
    if (info.updateError) return set({ info, target: null, error: info.updateError });
    if (info.phase) {
      set({ info });
      continue;
    }
    // Another version answers: these screens are the old ones
    window.sessionStorage.setItem(UPDATED, info.version);
    window.location.reload();
    return;
  }
  set({ target: null, error: 'O app não voltou a abrir. No terminal, rode npm start.' });
}

/** The server closes and opens again meanwhile, and comes back asking for the password. */
export const isUpdating = () => view.target !== null;

export const openUpdateWindow = () => set({ isOpen: true });
/** Closing also puts away the message of a failure. */
export const closeUpdateWindow = () => {
  if (!view.target) set({ isOpen: false, error: null });
};

/** Version the app has just moved to, told only once. */
export function takeUpdatedVersion(): string | null {
  const version = window.sessionStorage.getItem(UPDATED);
  window.sessionStorage.removeItem(UPDATED);
  return version;
}
