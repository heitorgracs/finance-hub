import React, { useRef, useState } from 'react';
import type { Pace } from '../../hooks/useTweened';
import { cn } from '../../utils/format';

export interface DayStripProps {
  /** Spending of each day of the month, or of each month of a period. */
  spending: number[];
  /** Names of the months; absent when the bars are days. */
  months?: string[];
  /** The chosen day; null when the month is seen whole. */
  day: number | null;
  lastDay: number;
  /** Days that belong to what is under the pointer elsewhere. */
  litDays: ReadonlySet<number>;
  onDay: (day: number, pace: Pace) => void;
  /** Back to the whole month, when it is over. */
  onWhole?: () => void;
  onPointDay: (day: number, at: { x: number; y: number }) => void;
  onLeave: () => void;
}

/** One bar per day (or month, when several are seen together), and the control that takes the whole screen back to any of them. */
export function DayStrip({ spending, months, day, lastDay, litDays, onDay, onWhole, onPointDay, onLeave }: DayStripProps) {
  const [dragging, setDragging] = useState(false);
  /** Pressed on the chosen day and not moved yet: letting go gives the whole month back. */
  const isUndoing = useRef(false);
  const track = useRef<HTMLDivElement>(null);
  const max = Math.max(...spending, 1);

  const dayAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.max(1, Math.min(spending.length, Math.floor(((clientX - r.left) / r.width) * spending.length) + 1));
  };
  const goTo = (next: number, pace: Pace) => {
    const to = Math.max(1, Math.min(lastDay, next));
    if (to !== day) onDay(to, pace);
  };

  return (
    <div data-ref="INI-04" className="border-t border-[var(--border-subtle)] pb-1.5 pt-3">
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        data-testid="day-strip" data-ref="INI-04.a"
        aria-label={months ? 'Mês do período' : 'Dia do mês'}
        aria-valuemin={1}
        aria-valuemax={lastDay}
        aria-valuenow={day ?? lastDay}
        aria-valuetext={day === null ? 'Mês inteiro' : months ? months[day - 1] : `Dia ${day}`}
        className="flex h-[70px] cursor-ew-resize touch-pan-y select-none rounded-[6px] pb-6 focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          const at = dayAt(e.clientX);
          isUndoing.current = at === day;
          goTo(at, 'change');
        }}
        onPointerMove={(e) => {
          const at = dayAt(e.clientX);
          if (at !== day) isUndoing.current = false;
          if (dragging) goTo(at, 'drag');
          if (at <= lastDay && e.pointerType !== 'touch') onPointDay(at, { x: e.clientX, y: e.clientY - 118 });
          else onLeave();
        }}
        onPointerUp={() => {
          setDragging(false);
          if (isUndoing.current) onWhole?.();
          isUndoing.current = false;
        }}
        onPointerCancel={() => {
          setDragging(false);
          isUndoing.current = false;
        }}
        onPointerLeave={onLeave}
        onKeyDown={(e) => {
          const move = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
          // The whole month comes right after its last day
          if (onWhole && (e.key === 'Escape' || (move === 1 && day === lastDay))) {
            e.preventDefault();
            onWhole();
            return;
          }
          const next = move ? (day ?? lastDay + 1) + move : e.key === 'Home' ? 1 : e.key === 'End' ? lastDay : null;
          if (next === null || e.altKey) return;
          e.preventDefault();
          goTo(next, months || e.key === 'Home' || e.key === 'End' ? 'change' : 'drag');
        }}
      >
        {spending.map((amount, i) => {
          const n = i + 1;
          const isNow = n === day;
          const isMark = months ? true : (n === 1 || n % 5 === 0) && (day === null || Math.abs(n - day) > 2);
          const dim = litDays.size > 0 ? !litDays.has(n) : day !== null && n > day;
          return (
            <span key={n} className="relative flex flex-1 items-end justify-center">
              <span
                className={cn(
                  'w-[66%] rounded-t-[3px] fh-grow',
                  months ? 'max-w-[56px]' : 'max-w-[14px]',
                  amount >= 1 ? 'bg-[var(--semantic-expense)]' : 'bg-[var(--border-default)]'
                )}
                style={{ height: `${Math.sqrt(Math.max(0, amount) / max) * 100}%`, minHeight: 2, opacity: dim ? 0.22 : 1 }}
              />
              {(isNow || isMark) && (
                <span
                  className={cn(
                    'absolute -bottom-6 text-xs tabular-nums',
                    isNow
                      ? 'z-10 rounded-full bg-[var(--accent)] px-1.5 font-semibold text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)]'
                  )}
                >
                  {months ? months[i] : n}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
