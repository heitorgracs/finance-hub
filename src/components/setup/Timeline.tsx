import React from 'react';
import { cn } from '../../utils/format';
import type { StripItem } from './Strip';

const SAVE = 'var(--semantic-save)';

/** Time that goes by: a line with a dot at each month, filled up to the one in the figure. */
export function Timeline({ title, label, items, value, onChange, testId, hasJump }: { title: string; label: string; items: StripItem[]; value: string; onChange: (id: string) => void; testId: string; hasJump?: boolean }) {
  const at = items.findIndex((i) => i.id === value);
  return (
    <div role="group" aria-label={label} className="mt-5 [@media(min-height:840px)]:mt-7">
      <p className="text-[14px] text-[var(--text-secondary)]">{title}</p>
      <div className="mt-2 flex [@media(min-height:840px)]:mt-3">
        {items.map((item, i) => {
          const on = i === at;
          const isLast = i === items.length - 1;
          return (
            <button key={item.id} type="button" data-testid={testId} aria-pressed={on} title={item.name} onClick={() => onChange(item.id)} className={cn('group min-w-0 text-left transition-colors', isLast ? 'w-[150px] shrink-0' : 'flex-1', on ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}>
              <span className="relative flex h-4 items-center" aria-hidden>
                {!isLast && <span className={cn('absolute inset-x-0 border-t-2 transition-colors duration-500', hasJump && i === items.length - 2 && 'border-dashed')} style={{ borderColor: i < at ? SAVE : 'var(--border-strong)' }} />}
                <span className={cn('relative rounded-full transition-all duration-300', on ? 'h-4 w-4 border-[3px]' : 'h-2.5 w-2.5 group-hover:scale-125')} style={on ? { borderColor: SAVE, background: 'var(--bg-canvas)' } : { background: i < at ? SAVE : 'var(--text-tertiary)' }} />
              </span>
              <span className="mt-1 block truncate pr-2 text-[13px]">{item.name}</span>
              <span className={cn('block truncate text-[16px] tabular-nums', on ? 'font-medium' : 'font-light')}>{item.note}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
