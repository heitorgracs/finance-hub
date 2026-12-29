import React from 'react';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

/** What went out on each day of the month, besides the bills; the click shows only that day. */
export function DayBars({ days, chosen, onPick }: { days: { date: string; spent: number; count: number }[]; chosen: string; onPick: (date: string) => void }) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const top = Math.max(1, ...days.map((d) => d.spent));
  return (
    <div data-ref="TRA-20" data-testid="tx-days" role="group" aria-label="Gastos por dia" className="mb-4 flex">
      {days.map((d) => (
        <button
          key={d.date}
          type="button"
          disabled={d.count === 0}
          aria-pressed={chosen === d.date}
          aria-label={`${formatDateBR(d.date)}: ${formatBRL(d.spent, { masked })}`}
          onClick={() => onPick(chosen === d.date ? '' : d.date)}
          className={cn(
            'group flex min-w-0 flex-1 flex-col items-center rounded-[4px] px-[4px] text-[13px] tabular-nums focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none',
            chosen === d.date ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]',
            d.count === 0 && 'text-[var(--text-tertiary)]'
          )}
          {...(d.count > 0
            ? bind(<TipContent masked={masked} title={formatDateBR(d.date)} amount={d.spent} facts={[d.count === 1 ? '1 lançamento' : `${d.count} lançamentos`, 'sem as contas fixas']} action={chosen === d.date ? 'Clique para ver o mês inteiro.' : 'Clique para ver só este dia.'} />)
            : {})}
        >
          <span className="flex h-16 w-full items-end">
            <span
              className={cn('fh-grow w-full rounded-t-[3px] bg-[var(--semantic-expense)] transition-opacity group-hover:opacity-80', chosen && chosen !== d.date && 'opacity-30')}
              style={{ height: d.spent > 0 ? Math.max(3, (d.spent / top) * 64) : 0 }}
            />
          </span>
          <span className="pt-1.5">{Number(d.date.slice(8, 10))}</span>
        </button>
      ))}
    </div>
  );
}
