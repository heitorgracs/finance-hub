import { useEffect } from 'react';
import type { RouteId } from '../domain/types';

export const SIDEBAR_ROUTES: readonly RouteId[] = [
  'home',
  'habits',
  'transactions',
  'accounts',
  'invoices',
  'investments',
  'yields',
  'path',
  'budget',
  'settings',
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return target.closest('[contenteditable="true"]') !== null;
}

function hasOpenModal(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

function getRouteForDigit(event: KeyboardEvent): RouteId | null {
  if (event.key === '0' || event.code === 'Digit0') {
    return 'settings';
  }
  if (/^[1-9]$/.test(event.key)) {
    return SIDEBAR_ROUTES[Number(event.key) - 1] ?? null;
  }
  if (/^Digit[1-9]$/.test(event.code)) {
    return SIDEBAR_ROUTES[Number(event.code.slice(5)) - 1] ?? null;
  }
  return null;
}

export interface UseKeyboardNavigationOptions {
  onNavigate: (route: RouteId) => void;
  onBack: () => void;
  onForward: () => void;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  shortcutsModalOpen: boolean;
  onToggleShortcutsModal: () => void;
  onCloseShortcutsModal: () => void;
  onToggleReference: () => void;
}

export function useKeyboardNavigation({
  onNavigate,
  onBack,
  onForward,
  onPreviousMonth,
  onNextMonth,
  shortcutsModalOpen,
  onToggleShortcutsModal,
  onCloseShortcutsModal,
  onToggleReference,
}: UseKeyboardNavigationOptions): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleMouseDown = (event: MouseEvent) => {
      // Prevent default browser handling on MB4 (3) and MB5 (4) to avoid double-navigation
      if (event.button === 3 || event.button === 4) {
        event.preventDefault();
      }
    };

    const handleMouseUp = (event: MouseEvent) => {
      if (event.button === 3) {
        event.preventDefault();
        if (!hasOpenModal()) onBack();
      } else if (event.button === 4) {
        event.preventDefault();
        if (!hasOpenModal()) onForward();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey) return;

      if (event.key === 'Escape') {
        if (shortcutsModalOpen) {
          event.preventDefault();
          onCloseShortcutsModal();
        }
        return;
      }

      // Alt + M -> codes of the elements, also inside a window with a focused field
      if (event.altKey && !event.shiftKey && event.code === 'KeyM') {
        event.preventDefault();
        onToggleReference();
        return;
      }

      // With a window open the screen stays: not even the browser goes back, which would lose what was typed
      if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && hasOpenModal()) {
        event.preventDefault();
        return;
      }

      if (isEditableTarget(event.target)) return;

      // Alt + ArrowLeft / ArrowRight -> Browser history Back / Forward
      if (event.altKey && !event.shiftKey) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          onBack();
          return;
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          onForward();
          return;
        }
      }

      // Alt + 1..9 / 0 -> Jump to sidebar route
      const targetRoute = getRouteForDigit(event);
      if (targetRoute) {
        if (event.altKey && !event.shiftKey && !hasOpenModal()) {
          event.preventDefault();
          onNavigate(targetRoute);
          return;
        }
        // Bare 1..9 / 0 when not in a modal
        if (!event.altKey && !event.shiftKey && !hasOpenModal()) {
          event.preventDefault();
          onNavigate(targetRoute);
          return;
        }
      }

      // ? (or Shift + /) -> Toggle Keyboard Shortcuts modal
      if (event.key === '?' || (event.shiftKey && event.key === '/')) {
        if (!hasOpenModal() || shortcutsModalOpen) {
          event.preventDefault();
          onToggleShortcutsModal();
        }
        return;
      }

      // [ and ] -> Previous / Next month (when not in a modal)
      if (!event.altKey && !hasOpenModal()) {
        if (event.key === '[') {
          event.preventDefault();
          onPreviousMonth();
          return;
        }
        if (event.key === ']') {
          event.preventDefault();
          onNextMonth();
        }
      }
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    onNavigate,
    onBack,
    onForward,
    onPreviousMonth,
    onNextMonth,
    shortcutsModalOpen,
    onToggleShortcutsModal,
    onCloseShortcutsModal,
    onToggleReference,
  ]);
}
