/**
 * The demonstration anyone can open before connecting a bank. It lives in one browser tab:
 * it never calls the server and never touches the copy of the real data.
 */
const FLAG = 'finance_hub_demo';

export function isDemoSession(): boolean {
  try {
    return window.sessionStorage.getItem(FLAG) !== null;
  } catch {
    return false;
  }
}

/** Reloads, so that no real data is left in memory on either side. */
export function openDemo(): void {
  window.sessionStorage.setItem(FLAG, '1');
  window.location.hash = '#/home';
  window.location.reload();
}

export function closeDemo(): void {
  window.sessionStorage.removeItem(FLAG);
  window.location.hash = '#/home';
  window.location.reload();
}
