import React, { useState } from 'react';
import { getMonthName } from '../../domain/narrative';
import { cn, formatBRL } from '../../utils/format';
import { useGrown, usePressTip } from './hooks';

export interface MonthBar {
  month: string;
  amount: number;
  /** Announced and not paid yet: drawn hollow on top. */
  expected?: number;
}

/** One bar per month. Only the tallest carries its amount; the others tell theirs on hover. */
export function MonthBars({
  bars,
  color = 'var(--semantic-income)',
  masked,
  tip,
  label,
  className,
}: {
  bars: MonthBar[];
  color?: string;
  masked: boolean;
  tip: (bar: MonthBar) => React.ReactNode;
  label: string;
  className?: string;
}) {
  const { press } = usePressTip();
  const grown = useGrown();
  const [on, setOn] = useState<string | null>(null);
  const total = (b: MonthBar) => b.amount + (b.expected ?? 0);
  const max = Math.max(...bars.map(total), 0);
  const top = bars.findIndex((b) => total(b) === max);

  return (
    <div role="group" aria-label={label} className={cn('flex h-[230px]', className)} onPointerLeave={() => setOn(null)}>
      {bars.map((bar, i) => {
        const amount = total(bar);
        const handlers = press(() => tip(bar));
        const isTop = i === top && max > 0;
        return (
          <button
            key={bar.month}
            type="button"
            aria-label={`${getMonthName(bar.month)} de ${bar.month.slice(0, 4)}: ${formatBRL(amount, { masked })}`}
            {...handlers}
            onPointerEnter={() => setOn(bar.month)}
            onFocus={(e) => {
              setOn(bar.month);
              handlers.onFocus(e);
            }}
            onBlur={() => {
              setOn(null);
              handlers.onBlur();
            }}
            className="flex min-w-0 flex-1 flex-col rounded-[6px] text-xs text-[var(--text-secondary)]"
          >
            <span className="relative mt-7 flex w-full flex-1 items-end justify-center">
              <span
                className="relative flex w-[62%] max-w-[34px] flex-col justify-end fh-grow"
                style={{
                  height: grown && max > 0 ? `${(amount / max) * 100}%` : 0,
                  minHeight: 2,
                  opacity: on && on !== bar.month ? 0.25 : 1,
                }}
              >
                {isTop && (
                  <span
                    className={cn(
                      'absolute bottom-full mb-1 whitespace-nowrap tabular-nums text-[var(--text-primary)]',
                      i < 2 ? 'left-0' : i > bars.length - 3 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                    )}
                  >
                    {formatBRL(amount, { masked })}
                  </span>
                )}
                {(bar.expected ?? 0) > 0 && (
                  <span
                    className="block w-full rounded-t-[4px] border border-b-0 border-dashed"
                    style={{ flexGrow: (bar.expected ?? 0) / amount, borderColor: color }}
                  />
                )}
                <span
                  className={cn('block w-full', !bar.expected && 'rounded-t-[4px]')}
                  style={{
                    // Shares of the whole: grow factors that add up to less than 1 would leave a gap
                    flexGrow: amount > 0 ? bar.amount / amount : 1,
                    background: amount > 0 ? color : 'var(--border-default)',
                  }}
                />
              </span>
            </span>
            <span
              className={cn(
                'border-t border-[var(--border-subtle)] pt-1.5 text-center',
                i === bars.length - 1 && 'font-semibold text-[var(--text-primary)]'
              )}
            >
              <span className="sm:hidden">{getMonthName(bar.month)[0]}</span>
              <span className="hidden sm:inline">{getMonthName(bar.month).slice(0, 3)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
