import { useEffect, useRef, type RefObject } from 'react';

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Windows open now, the last on top: only that one answers the keyboard. */
const openWindows: symbol[] = [];

/** Keeps the keyboard inside an open window, closes it with Esc and gives the focus back at the end. */
export function useWindowFocus(open: boolean, onClose: () => void): RefObject<HTMLDivElement | null> {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  const before = useRef<Element | null>(null);
  // Read while rendering: a field with autoFocus takes the focus before any effect runs
  if (!open) before.current = null;
  else if (before.current === null && typeof document !== 'undefined') before.current = document.activeElement;

  useEffect(() => {
    if (!open) return;
    const id = Symbol();
    openWindows.push(id);
    const from = before.current;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      const box = panel.current;
      if (openWindows.at(-1) !== id || !box) return;
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
      const at = items.indexOf(document.activeElement as HTMLElement);
      const isInside = box.contains(document.activeElement);
      const isLeaving = e.shiftKey ? at === 0 || document.activeElement === box : at === items.length - 1;
      if (isInside && !isLeaving) return;
      e.preventDefault();
      (e.shiftKey ? items.at(-1) : items[0])?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      openWindows.splice(openWindows.indexOf(id), 1);
      const now = document.activeElement;
      const isFree = !now || now === document.body || panel.current?.contains(now) || !now.isConnected;
      if (isFree && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, [open]);

  return panel;
}
