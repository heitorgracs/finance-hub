import React, { useState } from 'react';
import { cn } from '../../utils/format';
import { AmountField } from '../ui/AmountField';

export interface GoalField {
  label: string;
  value: number;
  set: (value: number) => void;
  prefix?: string;
  suffix?: string;
  max?: number;
  /** Typed with a comma, such as a rate or a number of months. */
  isDecimal?: boolean;
}
/** Every value sits in a box of the same size, so that it reads as something to fill in. The one in use has its outline lit. */
const BOX = 'h-[30px] w-[124px] shrink-0 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 text-[16px] font-normal tabular-nums transition-colors selection:bg-[var(--text-primary)] selection:text-[var(--bg-canvas)] group-hover:border-[var(--text-secondary)] [@media(min-height:840px)]:h-[34px]';
const VALUE = cn(BOX, 'inline-flex cursor-text items-center justify-end focus-within:!border-[var(--text-primary)]');
const ROW = 'group flex min-h-[34px] cursor-text items-center justify-between gap-3 [@media(min-height:840px)]:min-h-[42px]';
const NAME = 'min-w-0 truncate text-[14px] text-[var(--text-secondary)] group-focus-within:text-[var(--text-primary)]';

function Decimal({ label, value, set, suffix = '', max = 999 }: GoalField) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className={VALUE}>
      <input
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        value={text ?? value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}
        onChange={(e) => {
          setText(e.target.value);
          const next = Number(e.target.value.replace(',', '.'));
          if (Number.isFinite(next)) set(Math.min(max, Math.max(0, next)));
        }}
        onBlur={() => setText(null)}
        className="min-w-[1ch] bg-transparent p-0 text-right !shadow-none outline-none [field-sizing:content]"
      />
      {suffix}
    </label>
  );
}

/** What the user says, one line each: a click selects the value, and typing replaces it. */
export function GoalFields({ fields, masked, children }: { fields: GoalField[]; masked: boolean; children?: React.ReactNode }) {
  return (
    <div
      // Anywhere in the line selects the whole value, where the browser would only place the cursor
      onMouseDown={(e) => {
        const input = (e.target as HTMLElement).closest('[data-field]')?.querySelector('input');
        if (!input) return;
        e.preventDefault();
        input.focus();
        input.select();
      }}
    >
      {children}
      {fields.map((f) => (
        <div key={f.label} data-field className={ROW}>
          <span className={NAME} title={f.label}>{f.label}</span>
          {f.isDecimal ? <Decimal {...f} /> : (
            <AmountField label={f.label} value={f.value} onChange={f.set} max={f.max} prefix={f.prefix} suffix={f.suffix} masked={masked && f.prefix === undefined} className={cn(VALUE, 'border-solid', f.suffix && 'gap-0')} />
          )}
        </div>
      ))}
    </div>
  );
}

export function GoalName({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (name: string) => void }) {
  return (
    <label className={ROW}>
      <span className={NAME}>Nome</span>
      <input aria-label="Nome do destino" data-testid="setup-goal-name" maxLength={60} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className={cn(BOX, 'w-[190px] !shadow-none outline-none placeholder:text-[var(--text-secondary)] focus:!border-[var(--text-primary)]')} />
    </label>
  );
}
