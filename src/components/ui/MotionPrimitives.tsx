import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { Info, X } from 'lucide-react';
import {
  cn,
  formatBRL,
  formatPercent,
  MASKED_CURRENCY,
  MASKED_PERCENT,
} from '../../utils/format';

/* ============================================================================
 * Motion Physics Constants
 * ========================================================================== */

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.8,
};

export const SPRING_SMOOTH = {
  type: 'spring' as const,
  stiffness: 280,
  damping: 30,
  mass: 1,
};

export const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

/* ============================================================================
 * PageTransition
 * ========================================================================== */

export interface PageTransitionProps {
  routeKey: string;
  children: React.ReactNode;
  className?: string;
}

export function PageTransition({ routeKey, children, className }: PageTransitionProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      key={routeKey}
      initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
      transition={{ duration: prefersReduced ? 0 : 0.22, ease: EASE_OUT_EXPO }}
      className={cn('w-full', className)}
    >
      {children}
    </motion.div>
  );
}

/* ============================================================================
 * StaggerGrid & StaggerItem
 * ========================================================================== */

export interface StaggerGridProps {
  children: React.ReactNode;
  className?: string;
  /** Delay between children in seconds. Capped at 0.03s (30ms) for instant feel. */
  staggerDelay?: number;
}

export function StaggerGrid({
  children,
  className,
  staggerDelay = 0.025,
}: StaggerGridProps) {
  const prefersReduced = useReducedMotion();
  const clampedStagger = prefersReduced ? 0 : Math.min(Math.max(staggerDelay, 0), 0.03);

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: clampedStagger,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface StaggerItemProps {
  children: React.ReactNode;
  className?: string;
}

export function StaggerItem({ children, className }: StaggerItemProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      variants={{
        hidden: prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 },
        visible: {
          opacity: 1,
          y: 0,
          transition: {
            duration: prefersReduced ? 0 : 0.22,
            ease: EASE_OUT_EXPO,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* ============================================================================
 * AnimatedCurrency
 * ========================================================================== */

export interface AnimatedCurrencyProps {
  value: number;
  masked?: boolean;
  showSign?: boolean;
  compact?: boolean;
  decimals?: number;
  className?: string;
}

export function AnimatedCurrency({
  value,
  masked = false,
  showSign = false,
  compact = false,
  decimals = 2,
  className,
}: AnimatedCurrencyProps) {
  const prefersReduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;

  const spring = useSpring(safeValue, {
    stiffness: 45,
    damping: 12,
    mass: 0.7,
  });

  useEffect(() => {
    if (prefersReduced) {
      spring.jump(safeValue);
    } else {
      spring.set(safeValue);
    }
  }, [safeValue, prefersReduced, spring]);

  const formatted = useTransform(spring, (latest) =>
    formatBRL(latest, { compact, showSign, decimals })
  );

  if (masked) {
    return (
      <span
        className={cn('font-mono-num tabular-nums select-none', className)}
        data-masked="true"
      >
        {MASKED_CURRENCY}
      </span>
    );
  }

  return (
    <motion.span className={cn('font-mono-num tabular-nums', className)}>
      {formatted}
    </motion.span>
  );
}

/* ============================================================================
 * AnimatedPercent
 * ========================================================================== */

export interface AnimatedPercentProps {
  value: number;
  masked?: boolean;
  showSign?: boolean;
  decimals?: number;
  className?: string;
}

export function AnimatedPercent({
  value,
  masked = false,
  showSign = false,
  decimals = 1,
  className,
}: AnimatedPercentProps) {
  const prefersReduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;

  const spring = useSpring(safeValue, {
    stiffness: 45,
    damping: 12,
    mass: 0.7,
  });

  useEffect(() => {
    if (prefersReduced) {
      spring.jump(safeValue);
    } else {
      spring.set(safeValue);
    }
  }, [safeValue, prefersReduced, spring]);

  const formatted = useTransform(spring, (latest) =>
    formatPercent(latest, { showSign, decimals })
  );

  if (masked) {
    return (
      <span
        className={cn('font-mono-num tabular-nums select-none', className)}
        data-masked="true"
      >
        {MASKED_PERCENT}
      </span>
    );
  }

  return (
    <motion.span className={cn('font-mono-num tabular-nums', className)}>
      {formatted}
    </motion.span>
  );
}

/* ============================================================================
 * SegmentedControl (Shared-Element Pill via layoutId)
 * ========================================================================== */

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  'data-ref'?: string;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  layoutId,
  size = 'md',
  fullWidth = false,
  className,
  'data-ref': code,
}: SegmentedControlProps<T>) {
  return (
    <div
      data-ref={code}
      role="tablist"
      className={cn(
        'inline-flex items-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-[3px]',
        fullWidth && 'flex w-full',
        className
      )}
    >
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative inline-flex items-center justify-center gap-1.5 rounded-[7px] font-medium transition-colors duration-150 select-none whitespace-nowrap',
              fullWidth && 'flex-1',
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
              isActive
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-[7px] bg-[var(--bg-elevated)] border border-[var(--border-default)] shadow-[var(--shadow-card)]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {option.icon}
              <span>{option.label}</span>
              {option.badge !== undefined && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-xs font-mono-num leading-none',
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-tertiary)]'
                  )}
                >
                  {option.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * SpringProgressBar
 * ========================================================================== */

export interface SpringProgressBarProps {
  value: number;
  max?: number;
  color?: string;
  exceeded?: boolean;
  height?: number;
  className?: string;
  trackClassName?: string;
}

export function SpringProgressBar({
  value,
  max = 100,
  color = 'var(--accent)',
  exceeded = false,
  height = 6,
  className,
  trackClassName,
}: SpringProgressBarProps) {
  const prefersReduced = useReducedMotion();
  const safeMax = max > 0 ? max : 100;
  const percent = Math.min(Math.max((value / safeMax) * 100, 0), 100);
  const fillColor = exceeded ? 'var(--semantic-expense)' : color;

  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      style={{ height }}
      className={cn(
        'w-full overflow-hidden rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)]/60',
        trackClassName,
        className
      )}
    >
      <motion.div
        initial={false}
        animate={{ width: `${percent}%` }}
        transition={prefersReduced ? { duration: 0 } : SPRING_SMOOTH}
        style={{ backgroundColor: fillColor }}
        className="h-full rounded-full"
      />
    </div>
  );
}

/* ============================================================================
 * Modal (Portal + AnimatePresence + Escape + Backdrop Click)
 * ========================================================================== */

export interface ModalProps {
  /** Name of the window in docs/MAPA_DE_ELEMENTOS.md. */
  code: string;
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Modal({
  code,
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-lg',
  children,
  footer,
  className,
}: ModalProps) {
  const titleId = useId();
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-[2px]"
          />

          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: EASE_OUT_EXPO }}
            data-ref={code}
            className={cn(
              'relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-[16px] border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]',
              maxWidth,
              className
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="text-base font-semibold tracking-tight text-[var(--text-primary)]"
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="flex items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-5 py-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/* ============================================================================
 * Drawer (Right-Side Slide-Over + AnimatePresence)
 * ========================================================================== */

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  width = 'max-w-md',
  children,
  footer,
  className,
}: DrawerProps) {
  const titleId = useId();
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-[2px]"
          />

          <motion.aside
            initial={prefersReduced ? { opacity: 1 } : { x: '100%' }}
            animate={{ x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { x: '100%' }}
            transition={prefersReduced ? { duration: 0 } : SPRING_SMOOTH}
            className={cn(
              'relative z-10 flex h-full w-full flex-col border-l border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)]',
              width,
              className
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="text-base font-semibold tracking-tight text-[var(--text-primary)]"
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="flex items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-5 py-3.5">
                {footer}
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/* ============================================================================
 * InfoTooltip (Accessible Hover / Click Tooltip with (i) icon)
 * ========================================================================== */

export interface InfoTooltipProps {
  content: React.ReactNode;
  /** Shown before the icon; hovering it opens the tooltip too. */
  children?: React.ReactNode;
  label?: string;
  side?: 'top' | 'bottom';
  className?: string;
}

export function InfoTooltip({
  content,
  children,
  label = 'Mais informações',
  side = 'top',
  className,
}: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    resolvedSide: 'top' | 'bottom';
  } | null>(null);

  const containerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();
  const prefersReduced = useReducedMotion();

  const isVisible = open || pinned;

  const updatePos = useCallback(() => {
    const trigger = containerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const tooltipWidth = 240;
    const estimatedHeight = tooltipRef.current?.offsetHeight || 76;

    let resolvedSide: 'top' | 'bottom' = side;
    if (side === 'top' && rect.top < estimatedHeight + 16) {
      resolvedSide = 'bottom';
    } else if (
      side === 'bottom' &&
      window.innerHeight - rect.bottom < estimatedHeight + 16
    ) {
      resolvedSide = 'top';
    }

    const centeredLeft = rect.left + rect.width / 2 - tooltipWidth / 2;
    const left = Math.min(
      Math.max(8, centeredLeft),
      Math.max(8, window.innerWidth - tooltipWidth - 8)
    );
    const top =
      resolvedSide === 'bottom' ? Math.max(8, rect.bottom + 8) : undefined;
    const bottom =
      resolvedSide === 'top'
        ? Math.max(8, window.innerHeight - rect.top + 8)
        : undefined;

    setPos({ top, bottom, left, resolvedSide });
  }, [side]);

  // The tooltip only renders once it has a position, so the first pass guesses its height
  // and the second one (hasPos) measures it before paint.
  const hasPos = pos !== null;
  useLayoutEffect(() => {
    if (!isVisible) return;
    updatePos();
  }, [isVisible, hasPos, updatePos]);

  useEffect(() => {
    if (!isVisible) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current?.contains(target) ||
        tooltipRef.current?.contains(target)
      ) {
        return;
      }
      setPinned(false);
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinned(false);
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [isVisible, updatePos]);

  return (
    <span
      ref={containerRef}
      className={cn('relative inline-flex items-center', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!pinned) setOpen(false);
      }}
    >
      {children}
      <button
        type="button"
        aria-label={label}
        aria-describedby={isVisible ? tooltipId : undefined}
        aria-expanded={isVisible}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((prev) => {
            const next = !prev;
            setOpen(next);
            return next;
          });
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (!pinned) setOpen(false);
        }}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
      >
        <Info className="h-3.5 w-3.5" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isVisible && pos && (
              <motion.span
                ref={tooltipRef}
                id={tooltipId}
                role="tooltip"
                initial={
                  prefersReduced
                    ? { opacity: 1 }
                    : { opacity: 0, y: pos.resolvedSide === 'top' ? 4 : -4 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: pos.resolvedSide === 'top' ? 2 : -2 }
                }
                transition={{ duration: prefersReduced ? 0 : 0.14, ease: EASE_OUT_EXPO }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                }}
                className="pointer-events-auto z-[90] w-60 max-w-[calc(100vw-16px)] rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-left text-xs font-normal leading-relaxed text-[var(--text-primary)] shadow-[var(--shadow-popover)]"
              >
                {content}
              </motion.span>
            )}
          </AnimatePresence>,
          document.body
        )}
    </span>
  );
}
