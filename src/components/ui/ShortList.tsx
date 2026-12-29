import React, { useState } from 'react';

/** The first items of a list that may be very long, and the button that shows the others. Two or three more are not worth a click. */
export function useShortList<T>(list: readonly T[], limit: number, noun: string): { shown: readonly T[]; more: React.ReactNode } {
  const [open, setOpen] = useState(false);
  if (list.length <= limit + 3) return { shown: list, more: null };
  return {
    shown: open ? list : list.slice(0, limit),
    more: (
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="mt-4 text-sm text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
      >
        {open ? 'Mostrar menos' : `Ver mais ${list.length - limit} ${noun}`}
      </button>
    ),
  };
}
