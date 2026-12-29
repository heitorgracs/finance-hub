import { useSyncExternalStore } from 'react';
import { isUpdating } from './appUpdate';
import { clearCachedState } from './localCache';
import { IS_DEMO } from './demo';
import { isDemoSession } from './demoSession';

/** OFF: nothing to lock, as in the tests or with the server away. NONE: the app has no password, which is optional. */
export type LockState = 'OFF' | 'NONE' | 'LOCKED' | 'OPEN';
interface LockInfo {
  state: LockState;
  /** Something was already saved in this computer. */
  hasData: boolean;
  /** The user asked to create the password now. */
  isAsking?: boolean;
}

export const MIN_PASSWORD = 10;
const CHECK_MS = 20_000;
const ALIVE_MS = 30_000;
const RETRY_MS = 4_000;

let info: LockInfo | null = null;
const listeners = new Set<() => void>();
function set(next: LockInfo): void {
  info = next;
  // The copy in the browser is not encrypted: with a password, there must be none
  if (next.state === 'LOCKED' || next.state === 'OPEN') clearCachedState();
  listeners.forEach((tell) => tell());
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
/** Null until the server answers. */
export const useLock = (): LockInfo | null => useSyncExternalStore(subscribe, () => info);
export const isEncrypted = (): boolean => info?.state === 'LOCKED' || info?.state === 'OPEN';

/** Tabs of the same browser share the session, and must hear about the password at once. */
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('finance_hub_lock');
channel?.addEventListener('message', () => {
  void loadLock().then(() => {
    if (info?.state === 'LOCKED' && !isUpdating()) window.location.reload();
  });
});

const STATES: LockState[] = ['OFF', 'NONE', 'LOCKED', 'OPEN'];
async function call<T>(action = '', body?: object): Promise<T> {
  const res = await fetch(`/api/lock${action}`, {
    method: body ? 'POST' : 'GET',
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'O servidor do app não respondeu.');
  if (body && action !== '/alive') channel?.postMessage(action);
  return data;
}

export async function loadLock(): Promise<void> {
  if (IS_DEMO || isDemoSession()) return set({ state: 'OFF', hasData: false });
  try {
    const next = await call<LockInfo>();
    set(STATES.includes(next.state) ? next : { state: 'OFF', hasData: false });
  } catch {
    // The app has its own notice for when the server is away. The page often opens first
    if (!isEncrypted()) set({ state: 'OFF', hasData: false });
    window.setTimeout(() => void loadLock(), RETRY_MS);
  }
}

/** Opens the screen that creates the password. */
export const askForPassword = () => info && set({ ...info, isAsking: true });
export const stopAsking = () => info && set({ ...info, isAsking: false });

/** Reads again after the password changed something. */
const refresh = async <T>(result: T): Promise<T> => {
  await loadLock();
  return result;
};
export const createPassword = (password: string) => call<{ recoveryCode: string }>('/create', { password });
export const openWithPassword = (password: string) => call<{ ok: true }>('/open', { password }).then(refresh);
export const recoverPassword = (code: string, password: string) => call<{ recoveryCode: string }>('/recover', { code, password });
export const changePassword = (current: string, password: string) =>
  call<{ recoveryCode: string }>('/change', { current, password });

/** What was on screen goes away with the page. */
export async function lockApp(): Promise<void> {
  await call('/close', {}).catch(() => undefined);
  window.location.reload();
}

/** Tells the server the app is in use, and leaves the data as soon as the server forgets the key. */
export function watchLock(): () => void {
  let used = false;
  let lastAlive = Date.now();
  const onUse = () => {
    used = true;
    if (Date.now() - lastAlive >= ALIVE_MS) void check();
  };
  const check = async () => {
    // The Pluggy window is another page: what happens in it is not heard here
    const wasUsed = used || document.activeElement?.tagName === 'IFRAME';
    used = false;
    if (wasUsed) lastAlive = Date.now();
    const next = await call<LockInfo>(wasUsed ? '/alive' : '', wasUsed ? {} : undefined).catch(() => null);
    if (next?.state === 'LOCKED' && !isUpdating()) window.location.reload();
  };
  const timer = window.setInterval(() => void check(), CHECK_MS);
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
  events.forEach((name) => window.addEventListener(name, onUse, { passive: true }));
  window.addEventListener('focus', check);
  return () => {
    window.clearInterval(timer);
    events.forEach((name) => window.removeEventListener(name, onUse));
    window.removeEventListener('focus', check);
  };
}
