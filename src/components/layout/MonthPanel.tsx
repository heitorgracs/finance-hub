import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { currentMonth } from '../../domain/localDate';
import { shiftMonth } from '../../domain/calculations';
import { getMonthName } from '../../domain/narrative';
import { getPutAside, type TimelineMonth } from '../../domain/timeline';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthLabel } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

const QUIET =
  'h-8 rounded-full px-3 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]';
const YEAR_ARROW =
  'inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-30';
const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);
const inOrder = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const monthAt = (e: React.PointerEvent) =>
  (e.target as Element).closest<HTMLElement>('[data-month]')?.dataset.month;

/** "Out a dez 2026", or "Nov 2026 a jan 2027". */
function formatShortPeriod(from: string, to: string): string {
  const name = (month: string) => getMonthName(month).slice(0, 3);
  const [a, b] = [from.slice(0, 4), to.slice(0, 4)];
  return capitalize(`${name(from)}${a === b ? '' : ` ${a}`} a ${name(to)} ${b}`);
}

/** "Dezembro 2026", or the first and last of several months. */
export const formatPeriod = (from: string, to: string) =>
  from === to ? capitalize(formatMonthLabel(to)) : formatShortPeriod(from, to);

/** The place of a month fits R$ 99.999,99; from there on it is rounded, and the hover has it whole. */
const formatPlace = (value: number, masked: boolean) => formatBRL(value, { masked, compact: Math.abs(value) >= 100_000 });

function MonthTip({ m, masked }: { m: TimelineMonth; masked: boolean }) {
  const name = `${getMonthName(m.month)} de ${m.month.slice(0, 4)}`;
  if (m.phase === 'future') {
    if (m.bills.length === 0) return <TipContent title={`${capitalize(name)} ainda não chegou.`} />;
    return (
      <TipContent
        masked={masked}
        amount={m.billsTotal}
        title={`Já comprado no cartão, para ${name}`}
        rows={[
          ...m.bills.map((bill) => ({
            label: bill.dueDate ? `Vence em ${formatDateBR(bill.dueDate)}` : 'Vencimento não informado',
            amount: bill.amount,
          })),
          ...(m.yieldForecast > 0 ? [{ label: 'Rendimento previsto', amount: m.yieldForecast }] : []),
        ]}
      />
    );
  }
  const aside = getPutAside(m);
  return (
    <TipContent
      masked={masked}
      amount={Math.abs(aside)}
      title={`${aside < 0 ? 'Resgatados a mais do que guardou e investiu' : 'Guardados e investidos'} em ${name}${m.phase === 'current' ? ', até hoje' : ''}`}
      rows={[
        { label: 'Entrou', amount: m.income },
        { label: 'Gasto', amount: m.spent },
        ...(m.saved !== 0 ? [{ label: 'Guardado', amount: m.saved }] : []),
        ...(m.invested !== 0 ? [{ label: 'Investido', amount: m.invested }] : []),
        ...(m.cardLater !== 0 ? [{ label: 'Ainda no cartão', amount: m.cardLater }] : []),
        ...(m.cardEarlier !== 0 ? [{ label: 'Compras de antes, pagas', amount: m.cardEarlier }] : []),
        { label: m.result < 0 ? 'Faltou' : 'Sobrou', amount: Math.abs(m.result) },
      ]}
    />
  );
}

const Key = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <span aria-hidden className={cn('h-2 w-2 rounded-full', className)} />
    {children}
  </span>
);

/**
 * One year of months. Each says how much was saved and invested; the months ahead, what is
 * already bought on the cards. With `ranges`, dragging or Shift picks several at once.
 */
export function MonthPanel({
  months,
  ranges,
  onPicked,
}: {
  months: readonly TimelineMonth[];
  ranges: boolean;
  /** A choice made with the mouse. The arrow keys keep looking. */
  onPicked: () => void;
}) {
  const { selectedMonth, periodStart, setPeriod, privacyMode: masked } = useFinance();
  const { bind, hide } = useHoverTip();
  const now = currentMonth();
  const grid = useRef<HTMLDivElement>(null);
  const wantsFocus = useRef(false);
  const [drag, setDrag] = useState<{ from: string; to: string } | null>(null);
  const [year, setYear] = useState(selectedMonth.slice(0, 4));
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
  const atYear = years.indexOf(year);
  const start = ranges ? periodStart : null;
  const [first, last] = drag ? inOrder(drag.from, drag.to) : [start ?? selectedMonth, selectedMonth];
  const shown = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    return { month, data: months.find((m) => m.month === month) };
  });
  // One scale for every year, so months can be compared with each other
  const scale = Math.max(1, ...months.map((m) => (m.phase === 'future' ? m.billsTotal : Math.max(0, m.saved) + Math.max(0, m.invested))));
  const isLived = shown.some(({ data }) => data && data.phase !== 'future');
  const hasBills = shown.some(({ data }) => data?.phase === 'future' && data.billsTotal > 0);

  useEffect(() => setYear(selectedMonth.slice(0, 4)), [selectedMonth]);
  useEffect(() => {
    if (!wantsFocus.current) return;
    const cell = grid.current?.querySelector<HTMLElement>(`[data-month="${selectedMonth}"]`);
    if (!cell) return;
    wantsFocus.current = false;
    cell.focus({ preventScroll: true });
  }, [selectedMonth, year]);

  const pick = (month: string) => {
    hide();
    setPeriod(month, month);
  };
  /** Months still to come have nothing to add up. */
  const pickRange = (a: string, b: string) => {
    hide();
    const [from, to] = inOrder(a, b);
    setPeriod(from, to > now ? now : to);
  };
  const dataFrom = months[0]?.month ?? now;
  const later = (a: string, b: string) => (a > b ? a : b);
  const shortcuts = [
    { label: '3 meses', from: later(shiftMonth(now, -2), dataFrom) },
    { label: 'Ano', from: later(`${now.slice(0, 4)}-01`, dataFrom) },
  ].filter((s) => ranges && s.from < now);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const at = months.findIndex((m) => m.month === selectedMonth);
    const row = { ArrowUp: -4, ArrowDown: 4 }[e.key];
    const to = row
      ? months.findIndex((m) => m.month === shiftMonth(selectedMonth, row))
      : { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: months.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = months[to];
    if (!next || next.month === selectedMonth) return;
    if (ranges && e.shiftKey) {
      // Grows or shrinks from its first month
      const from = start ?? selectedMonth;
      if (next.month > now || next.month < from) return;
      wantsFocus.current = true;
      pickRange(from, next.month);
      return;
    }
    wantsFocus.current = true;
    pick(next.month);
  };

  return (
    <>
      <div className="flex h-8 items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-secondary)]">{isLived ? 'Quanto você guardou e investiu' : 'O que você já comprou no cartão'}</p>
        <div data-ref="GER-12.f" className="-mr-1.5 flex items-center">
          <button type="button" aria-label="Ano anterior" disabled={atYear <= 0} onClick={() => setYear(years[atYear - 1])} className={YEAR_ARROW}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span aria-live="polite" className="px-1 text-sm font-semibold tabular-nums">{year}</span>
          <button
            type="button"
            aria-label="Próximo ano"
            disabled={atYear < 0 || atYear >= years.length - 1}
            onClick={() => setYear(years[atYear + 1])}
            className={YEAR_ARROW}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div
        ref={grid}
        role="radiogroup"
        aria-label="Mês"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          const month = monthAt(e);
          if (ranges && e.button === 0 && !e.shiftKey && month && month <= now) setDrag({ from: month, to: month });
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          if (e.buttons === 0) return setDrag(null);
          const month = monthAt(e);
          if (month && month <= now && month !== drag.to) setDrag({ ...drag, to: month });
        }}
        onPointerUp={() => {
          if (drag && drag.from !== drag.to) pickRange(drag.from, drag.to);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        className="mt-2 grid select-none grid-cols-4 gap-1.5"
      >
        {shown.map(({ month, data }) => {
          const name = getMonthName(month);
          if (!data) {
            return (
              <span key={month} className="px-2.5 py-2 text-sm text-[var(--text-tertiary)] opacity-60">
                {name.slice(0, 3)}
              </span>
            );
          }
          const isIn = month >= first && month <= last;
          const isEnd = month === first || month === last;
          const isFuture = data.phase === 'future';
          const width = (value: number) => `${(Math.max(0, value) / scale) * 100}%`;
          return (
            <button
              key={month}
              type="button"
              role="radio"
              aria-checked={month === selectedMonth}
              aria-label={`${capitalize(name)} de ${year}`}
              tabIndex={month === selectedMonth || (year !== selectedMonth.slice(0, 4) && month === shown.find((s) => s.data)?.month) ? 0 : -1}
              data-month={month}
              data-ref="GER-12.e"
              onClick={(e) => {
                if (ranges && e.shiftKey) pickRange(month < selectedMonth ? selectedMonth : (start ?? selectedMonth), month);
                else pick(month);
                if (e.detail > 0) onPicked();
              }}
              className={cn(
                'rounded-[10px] px-2.5 py-2 text-left transition-colors',
                isIn && isEnd
                  ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                  : isIn
                    ? 'bg-[var(--bg-elevated)]'
                    : 'hover:bg-[var(--bg-elevated)]'
              )}
              {...bind(() => <MonthTip m={data} masked={masked} />)}
            >
              <span className="block text-sm font-medium">{name.slice(0, 3)}</span>
              <span className={cn('mt-0.5 block whitespace-nowrap text-[13px] tabular-nums', !(isIn && isEnd) && 'text-[var(--text-secondary)]')}>
                {isFuture && data.billsTotal === 0 ? '\u00a0' : formatPlace(isFuture ? data.billsTotal : getPutAside(data), masked)}
              </span>
              <span
                aria-hidden
                className={cn(
                  'mt-1.5 flex h-1 overflow-hidden rounded-full',
                  isIn && isEnd ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_22%,transparent)]' : 'bg-[var(--border-subtle)]'
                )}
              >
                {isFuture ? (
                  <span className="fh-aside bg-[var(--semantic-expense)]" style={{ width: width(data.billsTotal) }} />
                ) : (
                  <>
                    <span className="fh-aside bg-[var(--semantic-save)]" style={{ width: width(data.saved) }} />
                    <span className="fh-aside bg-[var(--semantic-invest)]" style={{ width: width(data.invested) }} />
                  </>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex min-h-8 items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2">
        <div className="flex gap-3.5 text-[13px] text-[var(--text-secondary)]">
          {isLived && <Key className="bg-[var(--semantic-save)]">guardado</Key>}
          {isLived && <Key className="bg-[var(--semantic-invest)]">investido</Key>}
          {isLived && hasBills && <Key className="bg-[var(--semantic-expense)]">já no cartão</Key>}
        </div>
        <div className="-mr-2 flex">
          {(selectedMonth !== now || start) && (
            <button
              type="button"
              data-ref="GER-12.g"
              onClick={(e) => {
                pick(now);
                if (e.detail > 0) onPicked();
              }}
              className={QUIET}
            >
              Hoje
            </button>
          )}
          {shortcuts.map((s) => {
            const isOn = start === s.from && selectedMonth === now;
            return (
              <button
                key={s.label}
                type="button"
                data-ref="GER-12.h"
                aria-pressed={isOn}
                onClick={(e) => {
                  if (isOn) pick(now);
                  else pickRange(s.from, now);
                  if (e.detail > 0) onPicked();
                }}
                className={cn(QUIET, isOn && 'bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]')}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
