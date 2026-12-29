import React from 'react';
import { cn } from '../../utils/format';

/** A whole number that is edited where it is read, inside a sentence or a row. */
export function AmountField({
  value,
  onChange,
  label,
  prefix = 'R$',
  suffix,
  masked = false,
  min = 0,
  max = 99_999_999,
  className,
  ...rest
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  prefix?: string;
  suffix?: string;
  masked?: boolean;
  min?: number;
  max?: number;
  className?: string;
  'data-testid'?: string;
}) {
  const text = Math.round(value).toLocaleString('pt-BR');
  return (
    <label
      className={cn(
        'inline-flex cursor-text items-baseline gap-[0.28em] whitespace-nowrap border-b-[1.5px] border-dashed border-[var(--border-strong)] font-semibold tabular-nums hover:border-[var(--text-primary)] focus-within:border-solid focus-within:border-[var(--text-primary)]',
        className
      )}
    >
      {prefix && <span>{prefix}</span>}
      <input
        {...rest}
        type={masked ? 'password' : 'text'}
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        value={text}
        onChange={(e) => onChange(Math.min(max, Number(e.target.value.replace(/\D/g, '')) || 0))}
        onBlur={() => value < min && onChange(min)}
        size={Math.max(1, text.length)}
        style={{ letterSpacing: 'inherit' }}
        className="min-w-[1ch] bg-transparent p-0 text-right font-[inherit] text-inherit !shadow-none outline-none [field-sizing:content]"
      />
      {suffix && <span>{suffix}</span>}
    </label>
  );
}
