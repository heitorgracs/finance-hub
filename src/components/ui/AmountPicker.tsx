import React, { useEffect, useRef } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '../../utils/format';
import { AmountField } from './AmountField';

const CHIP =
  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] tabular-nums transition-[color,background-color,border-color,transform] duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-40';

export interface QuickPick {
  label: React.ReactNode;
  /** Read out loud in place of the label, when the label alone says little. */
  name?: string;
  value: number;
}

/** Ready answers: one click sets the value. The one in use is filled. */
export function QuickPicks({ label, picks, value, onChange, className }: { label: string; picks: readonly QuickPick[]; value: number; onChange: (value: number) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-1.5', className)}>
      {picks.map((p) => {
        const isOn = p.value === value;
        return (
          <button
            key={p.value}
            type="button"
            aria-label={p.name}
            aria-pressed={isOn}
            onClick={() => onChange(p.value)}
            className={cn(
              CHIP,
              isOn
                ? 'border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--accent-text)]'
                : 'border-[var(--border-default)] hover:border-[var(--text-primary)]'
            )}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

/** Small amounts round to the same value: the first answer stays. */
export const onlyOnce = (picks: readonly QuickPick[]): QuickPick[] => picks.filter((p, i) => picks.findIndex((x) => x.value === p.value) === i);

/** Three sums to add at once, in the size of what is being chosen. */
export function getQuickAdds(max: number): number[] {
  if (max <= 1500) return [10, 50, 100];
  if (max <= 5000) return [50, 100, 500];
  if (max <= 50_000) return [100, 500, 1000];
  if (max <= 500_000) return [1000, 5000, 10_000];
  return [5000, 10_000, 50_000];
}

export interface AmountPickerProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** How much each click on less or more is worth. */
  step: number;
  min?: number;
  max?: number;
  /** Sums added by one click, such as 100, 500 and 1000. */
  adds?: readonly number[];
  prefix?: string;
  suffix?: string;
  /** Shown in place of the field, for what is not a whole number, such as a month or a rate. */
  text?: string;
  /** Only the buttons, when the value is already typed somewhere above. */
  isBare?: boolean;
  masked?: boolean;
  className?: string;
  fieldClassName?: string;
  'data-testid'?: string;
}

/** An exact value: typed, or moved by less and more. Holding a button, or the up and down keys, keeps going. */
export function AmountPicker({
  label, value, onChange, step, min = 0, max = 99_999_999, adds, prefix, suffix, text, isBare = false, masked, className, fieldClassName, 'data-testid': testId,
}: AmountPickerProps) {
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const timer = useRef<number | undefined>(undefined);
  const wasHeld = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  const goTo = (value: number) => {
    const next = Math.min(max, Math.max(min, Number(value.toFixed(2))));
    if (next !== latest.current.value) latest.current.onChange(next);
  };
  const add = (amount: number) => goTo(latest.current.value + amount);
  /** Less and more stop at round values: from 1.234, 1.230 or 1.240. */
  const move = (steps: number) => {
    const at = Number((latest.current.value / step).toFixed(6));
    goTo((steps > 0 ? Math.floor(at) + steps : Math.ceil(at) + steps) * step);
  };
  const hold = (steps: number) => {
    wasHeld.current = false;
    stop();
    const again = () => {
      wasHeld.current = true;
      move(steps);
      timer.current = window.setTimeout(again, 90);
    };
    timer.current = window.setTimeout(again, 400);
  };
  const button = (steps: number, name: string, Icon: typeof Plus, isOff: boolean) => (
    <button
      type="button"
      aria-label={`${name} ${label}`}
      disabled={isOff}
      onPointerDown={(e) => e.button === 0 && hold(steps)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      // After a hold, the click that ends it is not one more
      onClick={() => {
        if (!wasHeld.current) move(steps);
        wasHeld.current = false;
      }}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-default)] transition-[border-color,background-color,transform] duration-150 hover:border-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-90 disabled:pointer-events-none disabled:opacity-30"
    >
      <Icon className="h-4 w-4" />
    </button>
  );

  return (
    <div
      role="group"
      aria-label={label}
      className={cn('flex flex-wrap items-center gap-x-5 gap-y-3', className)}
      onKeyDown={(e) => {
        const steps = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
        if (steps === undefined) return;
        e.preventDefault();
        move(steps);
      }}
    >
      <div className="flex items-center gap-3">
        {button(-1, 'Diminuir', Minus, value <= min)}
        {isBare ? null : text === undefined ? (
          <AmountField label={label} value={value} min={min} max={max} onChange={onChange} prefix={prefix} suffix={suffix} masked={masked} className={fieldClassName} data-testid={testId} />
        ) : (
          <b aria-live="polite" className={cn('font-semibold tabular-nums', fieldClassName)}>{text}</b>
        )}
        {button(1, 'Aumentar', Plus, value >= max)}
      </div>
      {adds && (
        <div className="flex flex-wrap gap-1.5">
          {adds.map((sum) => (
            <button
              key={sum}
              type="button"
              aria-label={`Somar ${sum.toLocaleString('pt-BR')} em ${label}`}
              disabled={value >= max}
              onClick={() => add(sum)}
              className={cn(CHIP, 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]')}
            >
              +{sum.toLocaleString('pt-BR')}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
