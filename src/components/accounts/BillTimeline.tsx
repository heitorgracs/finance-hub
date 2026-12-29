import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getMonthName, getMonthTitle } from '../../domain/narrative';
import { getBillAmount, type BillMonth, type BillMonthKind } from '../../domain/stories/accounts';
import type { FinancialAccount } from '../../domain/types';
import { useTweened } from '../../hooks/useTweened';
import { cn, formatBRL, shiftMonth } from '../../utils/format';
import { TipContent } from '../ui/HoverTip';
import { useInfoTip } from './useInfoTip';

/** Solid grey, solid colour, hatched outline: the three states read without the colour. */
const KIND_STYLE: Record<BillMonthKind, React.CSSProperties> = {
  past: { backgroundColor: 'var(--flow-other)', opacity: 0.55 },
  due: { backgroundColor: 'var(--semantic-expense)' },
  future: {
    border: '1.5px solid var(--semantic-expense)',
    backgroundImage:
      'repeating-linear-gradient(135deg, var(--semantic-expense) 0 1.5px, transparent 1.5px 7px)',
  },
};
const KIND_LABEL: Record<BillMonthKind, string> = {
  past: 'Já passou',
  due: 'A pagar',
  future: 'Parcelas futuras',
};

export function getMonthState({ kind, bills }: BillMonth): string {
  if (kind === 'future') return 'Só parcelas já compradas';
  if (kind === 'due') return bills.some(({ bill }) => bill.status === 'OPEN') ? 'Ainda recebe compras' : 'Fechada, falta pagar';
  return bills.some(({ bill }) => bill.assumedPaidReason === 'NO_PAYMENT_DATA')
    ? 'O banco não informou o pagamento'
    : 'Paga';
}

export interface BillTimelineProps {
  months: BillMonth[];
  selected: string | null;
  onSelect: (month: string) => void;
  labelOf: (card: FinancialAccount) => string;
  masked: boolean;
  /** A purchase being tried: what each of the next months would also have. */
  trying?: { amount: number; from: string; count: number };
}

/** Bills by the month they are due. A click brings the month's purchases below. */
export function BillTimeline({ months: known, trying, selected, onSelect, labelOf, masked }: BillTimelineProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [offset, setOffset] = useState<number | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const { action } = useInfoTip();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const extraOf = (month: string) => (trying && trying.amount > 0 && month >= trying.from && month < shiftMonth(trying.from, trying.count) ? trying.amount : 0);
  const months = useMemo(() => {
    const last = known.at(-1)?.month;
    if (!trying || trying.amount <= 0 || !last) return known;
    const list = [...known];
    for (let month = shiftMonth(last, 1); month < shiftMonth(trying.from, trying.count); month = shiftMonth(month, 1)) list.push({ month, kind: 'future', amount: 0, bills: [] });
    return list;
  }, [known, trying]);
  const target = useMemo(() => new Map(months.map((m) => [m.month, m.amount])), [months]);
  const values = useTweened(target);
  const max = Math.max(...months.map((m) => m.amount + extraOf(m.month)), 1);

  // As many months as fit, starting a little before the next bill
  const room = Math.max(4, Math.floor(width / (width < 700 ? 36 : 54)));
  const last = Math.max(0, months.length - room);
  const dueAt = months.findIndex((m) => m.kind !== 'past');
  const start = Math.min(last, Math.max(0, offset ?? (dueAt < 0 ? last : dueAt - Math.ceil(room / 2))));
  const visible = months.slice(start, start + room);
  const kinds = (['past', 'due', 'future'] as const).filter((kind) => months.some((m) => m.kind === kind));

  const pager = (label: string, to: number, disabled: boolean, Icon: typeof ChevronLeft) => (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={() => setOffset(to)}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-30"
    >
      <Icon className="h-4 w-4" />
    </button>
  );

  return (
    <figure aria-label="Faturas por mês de vencimento" data-testid="bill-timeline" data-ref="FAT-04">
      <figcaption className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)]">
        {kinds.map((kind) => (
          <span key={kind} className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-[3px]" style={KIND_STYLE[kind]} />
            {KIND_LABEL[kind]}
          </span>
        ))}
        {last > 0 && (
          <span className="ml-auto inline-flex">
            {pager('Meses anteriores', Math.max(0, start - Math.ceil(room / 2)), start === 0, ChevronLeft)}
            {pager('Meses seguintes', Math.min(last, start + Math.ceil(room / 2)), start === last, ChevronRight)}
          </span>
        )}
      </figcaption>

      <div ref={box} className="mt-3 flex" onPointerLeave={() => setHovered(null)}>
        {width > 0 &&
          visible.map((item, i) => {
            const isOn = item.month === selected;
            const lit = hovered === null || hovered === item.month;
            const newYear = i === 0 || item.month.endsWith('-01');
            const largest = item.bills
              .flatMap(({ bill }) => bill.transactions)
              .filter((tx) => tx.type === 'EXPENSE' && !tx.isHiddenFromReports && !tx.isInternalTransfer)
              .sort((a, b) => b.amount - a.amount)
              .slice(0, 3);
            const tip = action(
              <>
                <TipContent
                  masked={masked}
                  amount={item.amount}
                  title={`${getMonthName(item.month)} de ${item.month.slice(0, 4)}`}
                  note={
                    item.bills.length === 0
                      ? 'Nenhuma compra vence neste mês.'
                      : `${getMonthState(item)}.${item.kind === 'due' && item.bills.some(({ bill }) => bill.status === 'OPEN') ? ' O valor pode mudar até fechar.' : ''}`
                  }
                  rows={
                    item.bills.length > 1
                      ? item.bills.map(({ card, bill }) => ({ label: labelOf(card), amount: getBillAmount(bill) }))
                      : undefined
                  }
                />
                {largest.length > 0 && (
                  <div className="mt-3">
                    <TipContent
                      masked={masked}
                      title="Maiores compras"
                      rows={largest.map((tx) => ({ label: tx.description, amount: tx.amount }))}
                    />
                  </div>
                )}
              </>,
              () => onSelect(item.month)
            );
            return (
              <button
                key={item.month}
                type="button"
                disabled={item.bills.length === 0}
                aria-pressed={isOn}
                data-testid={`bill-month-${item.month}`} data-ref="FAT-04.a"
                aria-label={`${getMonthTitle(item.month, '')}: ${formatBRL(item.amount, { masked })}, ${getMonthState(item).toLowerCase()}`}
                {...tip}
                onPointerEnter={(e) => e.pointerType !== 'touch' && setHovered(item.month)}
                className="group min-w-0 flex-1 rounded-[8px] pb-1 transition-opacity duration-150"
                style={{ opacity: lit ? 1 : 0.35 }}
              >
                <span className="relative flex h-44 items-end justify-center sm:h-56">
                  {extraOf(item.month) > 0 && (
                    <span
                      data-testid="bill-trying"
                      className="absolute w-[62%] max-w-[38px] rounded-t-[4px] bg-[var(--text-primary)]"
                      style={{ bottom: `${((values.get(item.month) ?? 0) / max) * 86}%`, height: `${(extraOf(item.month) / max) * 86}%`, minHeight: 3 }}
                    />
                  )}
                  <span
                    className="relative w-[62%] max-w-[38px] rounded-t-[4px]"
                    style={{
                      height: `${((values.get(item.month) ?? 0) / max) * 86}%`,
                      minHeight: item.amount > 0 ? 3 : 0,
                      ...KIND_STYLE[item.kind],
                      ...(isOn && item.kind === 'past' ? { opacity: 1 } : {}),
                    }}
                  />
                  {isOn && item.amount > 0 && (
                    <span
                      className={cn(
                        'pointer-events-none absolute whitespace-nowrap text-xs font-semibold tabular-nums',
                        i === 0 ? 'left-0' : i === visible.length - 1 ? 'right-0' : ''
                      )}
                      style={{ bottom: `calc(${((values.get(item.month) ?? 0) / max) * 86}% + 6px)` }}
                    >
                      {formatBRL(item.amount, { masked, decimals: 0 })}
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    'mx-auto mt-2 block border-t-2 pt-1.5 text-xs transition-colors',
                    isOn
                      ? 'border-[var(--text-primary)] font-semibold text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] group-enabled:group-hover:border-[var(--text-secondary)]'
                  )}
                >
                  {getMonthName(item.month).slice(0, 3)}
                  <span className="block h-[18px] font-normal text-[var(--text-tertiary)]">
                    {newYear ? item.month.slice(0, 4) : ''}
                  </span>
                </span>
              </button>
            );
          })}
      </div>
    </figure>
  );
}
