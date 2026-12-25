import React from 'react';
import { cn } from '../../utils/format';

export interface PageHeaderProps {
  /** Name of the screen. */
  title: string;
  /** Prefix of the screen in docs/MAPA_DE_ELEMENTOS.md: names the headline (-01) and the detail (-02). */
  code: string;
  /** The answer the screen gives, as one sentence computed from the data. */
  headline?: React.ReactNode;
  /** At most two short sentences completing it. */
  detail?: React.ReactNode;
  /** Period selector and the main action. */
  aside?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, code, headline, detail, aside, className }: PageHeaderProps) {
  return (
    <header
      className={cn('grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start', className)}
    >
      <div className="min-w-0">
        <h1 className="text-base font-medium tracking-normal text-[var(--text-secondary)]">{title}</h1>
        {headline && <Headline data-ref={`${code}-01`} className="mt-1.5">{headline}</Headline>}
        {detail && <Lead data-ref={`${code}-02`} className="mt-3">{detail}</Lead>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-2 lg:justify-end lg:has-[[data-testid=month-timeline]]:max-w-[360px]">{aside}</div>}
    </header>
  );
}

const HEADLINE =
  'max-w-[22ch] text-balance text-[clamp(28px,3.4vw,46px)] font-light leading-[1.08] tracking-[-0.03em] text-[var(--text-primary)]';

export function Headline({
  as: Tag = 'p',
  className,
  children,
  ...rest
}: {
  as?: 'p' | 'h1';
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={cn(HEADLINE, className)} {...rest}>
      {children}
    </Tag>
  );
}

export function Lead({ className, children, ...rest }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn('max-w-[66ch] text-[17px] leading-relaxed text-[var(--text-secondary)]', className)} {...rest}>
      {children}
    </p>
  );
}

/** A figure inside a sentence: underlined in the colour of its kind of money. */
export const InlineFigure = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { color: string; active?: boolean }
>(function InlineFigure({ color, active, className, style, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      style={{
        borderColor: color,
        backgroundColor: active ? `color-mix(in srgb, ${color} 18%, transparent)` : undefined,
        ...style,
      }}
      className={cn(
        'whitespace-nowrap border-b-2 font-semibold leading-tight text-[var(--text-primary)] tabular-nums transition-colors duration-100',
        className
      )}
      {...rest}
    />
  );
});

/** Up to four facts side by side, parted by hairlines. Each one can explain itself on hover. */
export function FactRow({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  const count = React.Children.toArray(children).length;
  return (
    <div
      className={cn(
        'grid divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] md:divide-x md:divide-y-0',
        count === 2 && 'md:grid-cols-2',
        count === 3 && 'md:grid-cols-3',
        count >= 4 && 'md:grid-cols-2 xl:grid-cols-4',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export const Fact = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'value'> & {
    value: React.ReactNode;
    label: React.ReactNode;
    /** How it changed, in the same words for every fact of a row. */
    compare?: string | null;
  }
>(function Fact({ value, label, compare, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'block w-full py-5 text-left transition-colors duration-150 hover:bg-[var(--bg-subtle)] md:px-6 md:first:pl-0',
        className
      )}
      {...rest}
    >
      <span className="block text-[clamp(22px,2.1vw,30px)] font-normal leading-tight tracking-[-0.025em] text-[var(--text-primary)] tabular-nums">
        {value}
      </span>
      <span className="mt-1 block text-sm text-[var(--text-secondary)]">{label}</span>
      {compare && <span className="mt-0.5 block text-sm text-[var(--text-tertiary)] tabular-nums">{compare}</span>}
    </button>
  );
});
