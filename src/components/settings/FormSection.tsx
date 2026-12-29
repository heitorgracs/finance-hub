import React from 'react';
import { cn } from '../../utils/format';

/** A group of settings under a hairline: its name on the left, the controls on the right. */
export function FormSection({
  title,
  note,
  children,
  ...rest
}: { title: string; note?: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...rest}
      className="grid gap-x-12 gap-y-4 border-t border-[var(--border-subtle)] py-5 lg:grid-cols-[250px_minmax(0,1fr)]"
    >
      <div>
        <h2 className="text-lg font-medium leading-snug text-[var(--text-primary)]">{title}</h2>
        {note && <div className="mt-1 text-sm text-[var(--text-secondary)]">{note}</div>}
      </div>
      <div className="min-w-0 divide-y divide-[var(--border-subtle)] [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
        {children}
      </div>
    </section>
  );
}

export function FormRow({
  label,
  note,
  htmlFor,
  children,
  className,
}: {
  label: React.ReactNode;
  note?: React.ReactNode;
  htmlFor?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const Label = htmlFor ? 'label' : 'p';
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-3', className)}>
      <div className="min-w-0 max-w-[56ch] flex-1 basis-64">
        <Label {...(htmlFor ? { htmlFor } : {})} className="block text-base text-[var(--text-primary)]">
          {label}
        </Label>
        {note && <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{note}</p>}
      </div>
      {children}
    </div>
  );
}

export function Switch({
  checked,
  label,
  onChange,
  ...rest
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
  'data-testid'?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={cn(
        'inline-flex h-7 w-12 shrink-0 items-center rounded-full px-1 transition-colors',
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      )}
      {...rest}
    >
      <span
        className={cn(
          'h-5 w-5 rounded-full bg-[var(--bg-canvas)] transition-transform',
          checked && 'translate-x-5'
        )}
      />
    </button>
  );
}
