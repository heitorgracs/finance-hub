import { useSyncExternalStore } from 'react';

/**
 * Whether the month timeline of the page left the screen: null on pages without one.
 * The menu then takes over, so the month is always at hand and never shown twice.
 */
export interface TimelineView {
  away: boolean;
  ranges: boolean;
}

let view: TimelineView | null = null;
const listeners = new Set<() => void>();

export function setTimelineView(next: TimelineView | null): void {
  view = next;
  listeners.forEach((listener) => listener());
}

export function useTimelineView(): TimelineView | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => view
  );
}
