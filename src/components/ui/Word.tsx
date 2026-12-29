import React from 'react';
import { cn } from '../../utils/format';

/** Part of a sentence that opens something. Not a `button`, which would not break between lines. */
export function Word({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={on}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onClick();
      }}
      className={cn(
        'cursor-pointer rounded-[4px] font-medium underline underline-offset-[7px]',
        on
          ? 'decoration-[var(--text-primary)] decoration-[3px]'
          : 'decoration-[var(--border-strong)] decoration-dashed decoration-[1.5px] hover:decoration-[var(--text-primary)]'
      )}
    >
      {children}
    </span>
  );
}
