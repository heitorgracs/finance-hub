import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { currentMonth } from '../../domain/localDate';
import { shiftMonth } from '../../domain/calculations';
import { getMonthName } from '../../domain/narrative';
import { getColumnValue, getMonthTimeline, getTimelineCap, type TimelineMonth } from '../../domain/timeline';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatDateBR, formatMonthLabel } from '../../utils/format';
import { TipContent, useHoverTip } from './HoverTip';
import { setTimelineView } from './timelineView';

const PLOT = 72;
const QUIET =
  'h-8 rounded-full px-3 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]';
const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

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

/** Height of the menu that stays over the top of the page. */
const MENU = 68;

/**
 * The period of the whole app. Each month is a column: above the line what was left, below it
 * what was missing. Months ahead only show, in outline, the card bills already known.
 * With `ranges`, dragging across months (or Shift) picks several of them at once.
 */
export function MonthTimeline({ ranges = false, inMenu = false }: { ranges?: boolean; inMenu?: boolean }) {
  const { state, selectedMonth, periodStart, setPeriod, privacyMode: masked } = useFinance();
  const { bind, hide } = useHoverTip();
  const now = currentMonth();
  const months = useMemo(() => getMonthTimeline(state, selectedMonth), [state, selectedMonth]);
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const [drag, setDrag] = useState<{ from: string; to: string } | null>(null);
  const start = ranges ? periodStart : null;
  const inOrder = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
  const [first, last] = drag ? inOrder(drag.from, drag.to) : [start ?? selectedMonth, selectedMonth];

  // One scale for both sides, so columns can be compared with each other
  const cap = getTimelineCap(months);
  const up = Math.min(cap, Math.max(0, ...months.map(getColumnValue)));
  const down = Math.min(cap, Math.max(0, ...months.map((m) => -getColumnValue(m))));
  const unit = PLOT / Math.max(up + down, 1);
  const line = Math.round(Math.min(PLOT - 4, Math.max(4, up * unit)));

  useLayoutEffect(() => {
    const el = track.current;
    const column = el?.querySelector<HTMLElement>(`[data-month="${selectedMonth}"]`);
    if (!el || !column) return;
    const left = column.offsetLeft - (el.clientWidth - column.offsetWidth) / 2;
    const isVisible =
      column.offsetLeft >= el.scrollLeft + 20 &&
      column.offsetLeft + column.offsetWidth <= el.scrollLeft + el.clientWidth - 20;
    if (placed.current && isVisible) return;
    el.scrollTo({ left, behavior: placed.current ? 'smooth' : 'auto' });
    placed.current = true;
  }, [selectedMonth, months.length]);

  // The one on the page says when it leaves the screen, so the menu can show the month
  useEffect(() => {
    if (inMenu || !root.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setTimelineView({ away: !entry.isIntersecting, ranges }),
      { rootMargin: `-${MENU}px 0px 0px 0px` }
    );
    observer.observe(root.current);
    return () => {
      observer.disconnect();
      setTimelineView(null);
    };
  }, [inMenu, ranges]);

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
  ].filter((s) => s.from < now);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const at = months.findIndex((m) => m.month === selectedMonth);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: months.length - 1 }[e.key];
    const next = to === undefined ? undefined : months[to];
    if (to === undefined) return;
    e.preventDefault();
    if (!next) return;
    if (ranges && e.shiftKey) {
      // Grows or shrinks from its first month; the focus stays on the last
      const from = start ?? selectedMonth;
      if (next.month <= now) pickRange(from, next.month);
      if (next.month < from) return;
    } else pick(next.month);
    track.current?.querySelector<HTMLElement>(`[data-month="${next.month}"]`)?.focus({ preventScroll: true });
  };

  const tipOf = (m: TimelineMonth) => {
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
    return (
      <TipContent
        masked={masked}
        amount={Math.abs(m.result)}
        title={`${m.result < 0 ? 'Faltaram' : 'Sobraram'} em ${name}${m.phase === 'current' ? ', até hoje' : ''}`}
        rows={[
          { label: 'Entrou', amount: m.income },
          { label: 'Gasto', amount: m.spent },
          ...(m.saved !== 0 ? [{ label: 'Guardado', amount: m.saved }] : []),
          ...(m.invested !== 0 ? [{ label: 'Investido', amount: m.invested }] : []),
          ...(m.cardLater !== 0 ? [{ label: 'Ainda no cartão', amount: m.cardLater }] : []),
          ...(m.cardEarlier !== 0 ? [{ label: 'Compras de antes, pagas', amount: m.cardEarlier }] : []),
        ]}
      />
    );
  };

  return (
    <div
      ref={root}
      data-ref="GER-05"
      data-testid={inMenu ? undefined : 'month-timeline'}
      className={cn('w-full min-w-0', !inMenu && 'lg:w-[360px]')}
    >
      <div className="flex h-9 items-center justify-between gap-3">
        <p data-testid={inMenu ? undefined : 'period-title'} aria-live="polite" className="text-base font-medium text-[var(--text-primary)]">
          {formatPeriod(first, last)}
        </p>
        <div className="flex">
          {(selectedMonth !== now || start) && (
            <button type="button" data-ref="GER-05.c" onClick={() => pick(now)} className={QUIET}>
              Hoje
            </button>
          )}
          {ranges &&
            shortcuts.map((s) => {
              const isOn = start === s.from && selectedMonth === now;
              return (
                <button
                  key={s.label}
                  type="button"
                  data-ref="GER-05.d"
                  aria-pressed={isOn}
                  onClick={() => (isOn ? pick(now) : pickRange(s.from, now))}
                  className={cn(QUIET, isOn && 'bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]')}
                >
                  {s.label}
                </button>
              );
            })}
        </div>
      </div>
      <div
        ref={track}
        role="radiogroup"
        aria-label="Mês"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          const month = monthAt(e);
          if (ranges && e.button === 0 && !e.shiftKey && month && month <= now) {
            setDrag({ from: month, to: month });
          }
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
        className="fh-timeline relative flex select-none overflow-x-auto"
      >
        {months.map((m) => {
          const isOn = m.month === last;
          const isIn = m.month >= first && m.month <= last;
          const isFuture = m.phase === 'future';
          const value = getColumnValue(m);
          const isCut = Math.abs(value) > cap;
          const size = value === 0 ? 0 : Math.max(3, Math.min(cap, Math.abs(value)) * unit);
          return (
            <button
              key={m.month}
              type="button"
              role="radio"
              aria-checked={m.month === selectedMonth}
              aria-label={`${capitalize(getMonthName(m.month))} de ${m.month.slice(0, 4)}`}
              tabIndex={m.month === selectedMonth ? 0 : -1}
              data-month={m.month}
              data-ref="GER-05.b"
              onClick={(e) => {
                if (ranges && e.shiftKey) pickRange(m.month < selectedMonth ? selectedMonth : (start ?? selectedMonth), m.month);
                else pick(m.month);
              }}
              className="group w-11 min-w-11 flex-1 rounded-[8px] pb-1 pt-2 outline-offset-[-2px]"
              {...bind(() => tipOf(m))}
            >
              <span className="relative block" style={{ height: PLOT }}>
                <span
                  aria-hidden
                  className="absolute inset-x-0 h-px bg-[var(--border-default)]"
                  style={{ top: line }}
                />
                <span
                  aria-hidden
                  className={cn(
                    'fh-column absolute left-1/2 w-3.5 -translate-x-1/2',
                    value < 0 ? 'rounded-b-[4px]' : 'rounded-t-[4px]',
                    isFuture
                      ? 'border border-t-0 border-[var(--text-tertiary)] group-hover:border-[var(--text-primary)]'
                      : isIn
                        ? 'bg-[var(--text-primary)]'
                        : 'bg-[var(--border-strong)] group-hover:bg-[var(--text-secondary)]'
                  )}
                  style={{ height: size, top: value < 0 ? line + 1 : line - size }}
                />
                {isCut && (
                  <span
                    aria-hidden
                    className="absolute left-1/2 h-[3px] w-6 -translate-x-1/2 -rotate-12 bg-[var(--bg-canvas)]"
                    style={{ top: value < 0 ? line + size - 10 : line - size + 8 }}
                  />
                )}
              </span>
              <span
                className={cn(
                  'mx-auto mt-1.5 block w-fit rounded-full px-1.5 text-xs leading-5 transition-colors',
                  isOn || (isIn && m.month === first)
                    ? 'bg-[var(--text-primary)] font-medium text-[var(--bg-canvas)]'
                    : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                )}
              >
                {getMonthName(m.month).slice(0, 3)}
                {m.month.endsWith('-01') && `/${m.month.slice(2, 4)}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
