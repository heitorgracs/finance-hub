import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { getMonthTimeline } from '../../domain/timeline';
import { useLater } from '../../hooks/useLater';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { useHoverTip } from '../ui/HoverTip';
import { EASE_OUT_EXPO } from '../ui/MotionPrimitives';
import type { RouteId } from '../../domain/types';
import { MonthPanel, formatPeriod } from './MonthPanel';

const ARROW =
  'inline-flex h-10 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-30';
const PANEL_WIDTH = 440;
/** The screens that tell the story of a month. */
const WITH_MONTH: readonly RouteId[] = ['home', 'days', 'budget', 'bills', 'transactions', 'investments', 'yields', 'tags'];

/** The month of the whole app, always at hand in the top menu. */
export function MonthSwitch() {
  const { state, selectedMonth, availableMonths, periodStart, setPeriod, activeRoute } = useFinance();
  const { hide } = useHoverTip();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const shown = WITH_MONTH.includes(activeRoute);
  const ranges = activeRoute === 'home';
  const ready = useLater(state, () => getMonthTimeline(state, selectedMonth), [selectedMonth]);
  /** The amounts are only needed by the panel; until they arrive, the arrows go by the months alone. */
  const months = useMemo(() => ready ?? (open ? getMonthTimeline(state, selectedMonth) : null), [open, ready, state, selectedMonth]);
  const names = useMemo(() => {
    const list = months?.map((m) => m.month);
    return list?.includes(selectedMonth) ? list : availableMonths;
  }, [months, availableMonths, selectedMonth]);
  const at = names.indexOf(selectedMonth);

  useEffect(() => setOpen(false), [activeRoute]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = box.current?.getBoundingClientRect();
      if (r) setPlace({ top: r.bottom + 10, left: Math.max(12, r.right - PANEL_WIDTH) });
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !box.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const go = (step: number) => {
    const month = names[at + step];
    if (month) setPeriod(month, month);
  };
  const label = formatPeriod(ranges ? (periodStart ?? selectedMonth) : selectedMonth, selectedMonth);

  return (
    <>
      <AnimatePresence>
        {shown && (
          <motion.div
            ref={box}
            data-ref="GER-12"
            data-testid="month-switch"
            role="group"
            aria-label="Mês"
            initial={reduced ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT_EXPO }}
            className="flex h-10 shrink-0 items-center rounded-full bg-[var(--bg-elevated)]"
          >
            <button type="button" data-ref="GER-12.a" aria-label="Mês anterior" disabled={at <= 0} onClick={() => go(-1)} className={ARROW}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              ref={trigger}
              type="button"
              data-ref="GER-12.b"
              data-testid="month-switch-open"
              aria-expanded={open}
              onClick={() => setOpen((prev) => !prev)}
              className={cn(
                'inline-flex h-10 min-w-[9.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-sm font-semibold tabular-nums'
              )}
            >
              <span data-testid="period-title" aria-live="polite">{label}</span>
              <ChevronDown
                aria-hidden
                className={cn('h-3.5 w-3.5 text-[var(--text-secondary)] transition-transform', open && 'rotate-180')}
              />
            </button>
            <button
              type="button"
              data-ref="GER-12.c"
              aria-label="Próximo mês"
              disabled={at >= names.length - 1}
              onClick={() => go(1)}
              className={ARROW}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {createPortal(
        <AnimatePresence>
          {open && shown && months && (
            <motion.div
              ref={panel}
              data-ref="GER-12.d"
              data-testid="month-switch-panel"
              role="dialog"
              aria-label="Escolher o mês"
              initial={reduced ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT_EXPO }}
              style={{ position: 'fixed', width: PANEL_WIDTH, ...place }}
              className="z-40 rounded-[18px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 pb-3 pt-3 shadow-[var(--shadow-popover)]"
            >
              <MonthPanel
                months={months}
                ranges={ranges}
                onPicked={() => {
                  hide();
                  setOpen(false);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
