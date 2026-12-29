import React from 'react';
import type { MonthBill, MonthDays } from '../../domain/habits';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { hatch } from '../ui/hatch';

const HEIGHT = 300;
const MIN_GAP = 15;

/** One bar for each day; the days left are hatched, and the bills have a line of their own. */
export function MonthDaysChart({ view, perDay, planned, open, onDay }: {
  view: MonthDays;
  perDay: number;
  /** Amounts chosen for days that are still to come. */
  planned: Record<number, number>;
  open: number | null;
  onDay: (day: number) => void;
}) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const { days, bills, left } = view;
  const last = days.length - left;
  const amountOf = (day: number) => (day > last ? (planned[day] ?? perDay) : Math.max(0, days[day - 1].spent));
  const sizes = days.map((d) => amountOf(d.day));
  const top = Math.max(1, ...sizes);
  // Only the days that stand out get a name, and never two side by side
  const named: number[] = [];
  const middle = [...sizes].sort((a, b) => a - b)[Math.floor(sizes.length / 2)];
  for (const d of [...days].sort((a, b) => b.spent - a.spent)) {
    if (named.length < 3 && d.top && d.day <= last && d.spent > middle * 2.2 && named.every((n) => Math.abs(n - d.day) > 4)) named.push(d.day);
  }

  const groups: { day: number; list: MonthBill[] }[] = [];
  for (const bill of bills) {
    const near = groups.at(-1);
    if (near && ((bill.day - near.day) / days.length) * 100 < MIN_GAP) near.list.push(bill);
    else groups.push({ day: bill.day, list: [bill] });
  }

  return (
    <div className="mt-6">
      <div data-ref="DIA-03" data-testid="month-days" className="relative flex border-b border-[var(--border-strong)]" style={{ height: HEIGHT }}>
        {left > 0 && (
          <div aria-hidden className="absolute inset-y-0 right-0 bg-[var(--bg-subtle)] px-4 pt-3 text-[13px] font-medium" style={{ width: `${(left / days.length) * 100}%` }}>
            {left > 2 && (left === 1 ? 'o dia que falta' : 'dias que faltam')}
          </div>
        )}
        {days.map((d) => {
          const isNext = d.day > last;
          const amount = amountOf(d.day);
          return (
            <button
              key={d.day}
              type="button"
              aria-label={`Dia ${d.day}: ${money(amount)}${isNext ? ', previsto' : ''}`}
              aria-pressed={isNext ? open === d.day : undefined}
              onClick={() => onDay(d.day)}
              className="group relative flex min-w-0 flex-1 items-end justify-center rounded-t-[4px] px-[3px] focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none"
              {...bind(
                <TipContent
                  masked={masked}
                  title={formatDateBR(d.date)}
                  amount={amount}
                  facts={[isNext ? (planned[d.day] === undefined ? 'cabe neste dia' : 'planejado por você') : `${d.ids.length} ${d.ids.length === 1 ? 'compra' : 'compras'}`]}
                  note={!isNext && d.top ? `A maior foi ${d.top}.` : undefined}
                  action={isNext ? 'Clique para planejar.' : d.ids.length > 0 ? 'Clique para ver os lançamentos.' : undefined}
                />
              )}
            >
              <span
                className={cn('fh-grow block w-full rounded-t-[3px] transition-[height,opacity] duration-300 group-hover:opacity-75', isNext && amount > 0 && 'border border-b-0 border-[var(--semantic-expense)]')}
                style={{
                  height: amount > 0 ? Math.max(3, (amount / top) * (HEIGHT - 44)) : 2,
                  background: amount <= 0 ? 'var(--border-default)' : isNext ? hatch('var(--semantic-expense)') : 'var(--semantic-expense)',
                }}
              />
              {(named.includes(d.day) || planned[d.day] !== undefined) && (
                <span className="pointer-events-none absolute whitespace-nowrap text-[13px] text-[var(--text-secondary)]" style={{ bottom: Math.max(3, (amount / top) * (HEIGHT - 44)) + 6 }}>
                  {isNext ? <b className="font-semibold text-[var(--text-primary)]">{money(amount)}</b> : (d.top!.length > 18 ? `${d.top!.slice(0, 17).trim()}…` : d.top)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div aria-hidden className="flex text-[13px] tabular-nums text-[var(--text-secondary)]">
        {days.map((d) => (
          <span key={d.day} className={cn('min-w-0 flex-1 pt-2 text-center', d.day === last && left > 0 && 'font-semibold text-[var(--text-primary)]')}>{d.day}</span>
        ))}
      </div>
      {groups.length > 0 && (
        <ul data-ref="DIA-04" aria-label="Contas fixas do mês" className="relative mt-3 h-14">
          {groups.map(({ day, list }) => {
            const total = list.reduce((sum, b) => sum + b.amount, 0);
            const isPaid = list.every((b) => b.isPaid);
            const at = ((day - 0.5) / days.length) * 100;
            return (
              <li
                key={day}
                tabIndex={0}
                className={cn('absolute top-0 max-w-[15%] pl-2.5 text-[13px]', at > 88 && '-translate-x-full pl-0 pr-2.5 text-right')}
                style={{ left: `${at}%`, [at > 88 ? 'borderRight' : 'borderLeft']: `3px ${isPaid ? 'solid' : 'dotted'} var(--text-tertiary)` }}
                {...bind(<TipContent masked={masked} title={isPaid ? 'Contas pagas' : 'Contas fixas'} rows={list.map((b) => ({ label: `${b.name}, ${b.isPaid ? 'paga no dia' : 'costuma vir no dia'} ${b.day}`, amount: b.amount }))} />)}
              >
                <span className="block truncate font-medium">{list.length === 1 ? list[0].name : `${list.length} contas`}</span>
                <span className="block tabular-nums text-[var(--text-secondary)]">{money(total)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
