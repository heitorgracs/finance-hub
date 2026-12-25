import React from 'react';
import { Check, Minus } from 'lucide-react';
import { cn } from '../../utils/format';

export interface CheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

export function Checkbox({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel,
  disabled = false,
  className,
  'data-testid': testId,
}: CheckboxProps) {
  const isActive = checked || indeterminate;

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) {
          onChange(!checked);
        }
      }}
      className={cn(
        'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150 select-none',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]',
        'disabled:pointer-events-none disabled:opacity-45',
        isActive
          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-text)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-transparent hover:border-[var(--accent)]/70 hover:bg-[var(--bg-elevated)]',
        className
      )}
    >
      {indeterminate ? (
        <Minus className="h-3 w-3 stroke-[3]" />
      ) : checked ? (
        <Check className="h-3 w-3 stroke-[3]" />
      ) : null}
    </button>
  );
}
