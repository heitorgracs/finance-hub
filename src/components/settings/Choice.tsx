import React from 'react';
import { cn } from '../../utils/format';

/** A few exclusive options side by side. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; testId?: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex rounded-full bg-[var(--bg-elevated)] p-1', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          data-testid={option.testId}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'h-9 flex-1 whitespace-nowrap rounded-full px-4 text-sm transition-colors',
            value === option.value
              ? 'bg-[var(--accent)] font-medium text-[var(--accent-text)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
