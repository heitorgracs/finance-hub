import React from 'react';
import { cn } from '../../utils/format';

export interface SectionProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  /** What the section shows, as a short sentence. */
  title: React.ReactNode;
  aside?: React.ReactNode;
}

/** An amount in a title never breaks in the middle. */
export function Amount({ children, ...rest }: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className="whitespace-nowrap tabular-nums" {...rest}>
      {children}
    </span>
  );
}

export function Section({ title, aside, className, children, ...rest }: SectionProps) {
  return (
    <section className={cn('min-w-0 border-t border-[var(--border-subtle)] pt-4', className)} {...rest}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <h2 className="min-w-0 max-w-[46ch] flex-[1_1_260px] text-balance text-[22px] font-normal leading-snug tracking-[-0.02em]">{title}</h2>
        {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children}
    </section>
  );
}
