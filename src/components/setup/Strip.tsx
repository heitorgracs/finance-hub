import React from 'react';
import { cn } from '../../utils/format';

export interface StripItem {
  id: string;
  name: string;
  note: string;
  isFaint?: boolean;
}

/** Moments of the same figure: another one reshapes the bands above. */
export function Strip({ label, items, value, onChange, testId }: { label: string; items: StripItem[]; value: string; onChange: (id: string) => void; testId: string }) {
  return (
    <div role="group" aria-label={label} className="mt-7 flex border-t border-[var(--border-subtle)] [@media(min-height:840px)]:mt-12">
      {items.map((item) => {
        const on = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            data-testid={testId}
            aria-pressed={on}
            title={item.name}
            onClick={() => onChange(item.id)}
            className={cn('min-w-0 flex-1 py-2.5 pr-3 text-left transition-colors', on ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]', item.isFaint && !on && 'opacity-60')}
          >
            <span className="block truncate text-[14px]">{item.name}</span>
            <span className="block truncate text-[17px] font-light tabular-nums">{item.note}</span>
          </button>
        );
      })}
    </div>
  );
}
