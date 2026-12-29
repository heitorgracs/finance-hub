import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronLeft,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { cn } from '../../utils/format';
import { EASE_OUT_EXPO, SPRING_SNAPPY } from './MotionPrimitives';

/* ============================================================================
 * Card (section under a hairline)
 * ========================================================================== */

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  hover?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  variant?: 'default' | 'subtle' | 'alert';
}

export function Card({
  className,
  hover = false,
  padding = 'md',
  variant = 'default',
  children,
  ...rest
}: CardProps) {
  const paddingClass =
    padding === 'none' ? '' : padding === 'sm' ? 'pt-3' : padding === 'lg' ? 'pt-6' : 'pt-5';

  // A section is set apart by a rule and by space, not by a box
  const variantClass =
    variant === 'subtle'
      ? 'rounded-[12px] bg-[var(--bg-subtle)] p-5'
      : variant === 'alert'
        ? cn('border-t-2 border-[var(--semantic-expense)]', paddingClass)
        : cn('border-t border-[var(--border-subtle)]', paddingClass);

  return (
    <div
      className={cn(
        variantClass,
        hover && 'transition-[border-color] duration-150 hover:border-[var(--text-primary)]',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

/* ============================================================================
 * Button
 * ========================================================================== */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-[var(--accent)] text-[var(--accent-text)] border border-transparent font-semibold hover:bg-[var(--accent-hover)] active:scale-[0.99]',
    secondary:
      'bg-transparent text-[var(--text-primary)] border border-[var(--border-default)] hover:border-[var(--text-primary)]',
    ghost:
      'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
    danger:
      'bg-[var(--semantic-expense-soft)] text-[var(--semantic-expense)] border border-[var(--semantic-expense)]/30 hover:bg-[var(--semantic-expense)] hover:text-white',
  };

  const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-8 px-3 text-xs gap-1.5 rounded-full',
    md: 'h-10 px-4 text-sm gap-2 rounded-full',
    lg: 'h-11 px-5 text-sm gap-2 rounded-full',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center font-medium transition-[background-color,border-color,color,transform] duration-150 select-none whitespace-nowrap disabled:pointer-events-none disabled:opacity-45',
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
      ) : (
        leftIcon && <span className="inline-flex shrink-0">{leftIcon}</span>
      )}
      {children && <span>{children}</span>}
      {!loading && rightIcon && <span className="inline-flex shrink-0">{rightIcon}</span>}
    </button>
  );
}

/* ============================================================================
 * Badge
 * ========================================================================== */

export interface BadgeProps {
  children: React.ReactNode;
  color?: string;
  variant?: 'subtle' | 'solid' | 'outline';
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
}

export function Badge({
  children,
  color,
  variant = 'subtle',
  size = 'sm',
  dot = false,
  className,
}: BadgeProps) {
  const customStyle: React.CSSProperties | undefined = color
    ? variant === 'solid'
      ? {
          backgroundColor: color,
          color: '#FFFFFF',
          borderColor: 'transparent',
        }
      : variant === 'outline'
        ? {
            backgroundColor: 'transparent',
            color,
            borderColor: `color-mix(in srgb, ${color} 42%, transparent)`,
          }
        : {
            backgroundColor: `color-mix(in srgb, ${color} 13%, transparent)`,
            color,
            borderColor: `color-mix(in srgb, ${color} 26%, transparent)`,
          }
    : undefined;

  const defaultVariantClass = !color
    ? variant === 'solid'
      ? 'bg-[var(--accent)] text-[var(--accent-text)] border-transparent'
      : variant === 'outline'
        ? 'bg-transparent text-[var(--text-secondary)] border-[var(--border-default)]'
        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
    : '';

  return (
    <span
      style={customStyle}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap leading-none',
        size === 'sm' ? 'px-2 py-1 text-xs' : 'px-2.5 py-1 text-xs',
        defaultVariantClass,
        className
      )}
    >
      {dot && (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: color ?? 'currentColor' }}
        />
      )}
      <span>{children}</span>
    </span>
  );
}

/* ============================================================================
 * DropdownMenu (Reusable Action Menu)
 * ========================================================================== */

export interface DropdownMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  /** Only says something: no hover, no click. */
  isNote?: boolean;
  isStrong?: boolean;
  end?: React.ReactNode;
  code?: string;
  testId?: string;
  /** Opens in place of the menu, with a way back. */
  submenu?: { title: string; items: DropdownMenuItem[]; /** Options, not a list to count. */ isChoice?: boolean };
}

/** A submenu shows these first; the others open on request and scroll. */
const SUBMENU_ROWS = 5;

export interface DropdownMenuProps {
  trigger: React.ReactNode;
  items: DropdownMenuItem[];
  align?: 'left' | 'right';
  className?: string;
  menuClassName?: string;
}

export function DropdownMenu({
  trigger,
  items: rootItems,
  align = 'right',
  className,
  menuClassName,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  /** Label of the row whose submenu is open. */
  const [subOf, setSubOf] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const submenu = subOf === null ? undefined : rootItems.find((i) => i.label === subOf)?.submenu;
  const hiddenCount = submenu && !showAll ? Math.max(0, submenu.items.length - SUBMENU_ROWS) : 0;
  // Kept between renders: the position is measured again whenever the rows change
  const items = useMemo<DropdownMenuItem[]>(() => submenu
    ? [
        {
          label: submenu.title,
          icon: <ChevronLeft className="h-4 w-4" />,
          isStrong: true,
          end: submenu.isChoice ? undefined : submenu.items.length,
          testId: 'submenu-back',
          onClick: () => setSubOf(null),
        },
        ...submenu.items.slice(0, submenu.items.length - hiddenCount),
        ...(hiddenCount > 0
          ? [{ label: hiddenCount === 1 ? 'Ver mais 1' : `Ver as outras ${hiddenCount}`, testId: 'submenu-more', onClick: () => setShowAll(true) }]
          : []),
      ]
    : rootItems, [submenu, hiddenCount, rootItems]);
  const [position, setPosition] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    openUpward: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const restoreTriggerFocus = useCallback(() => {
    const focusable = triggerRef.current?.querySelector<HTMLElement>(
      'button, [href], [tabindex]:not([tabindex="-1"])'
    );
    focusable?.focus();
  }, []);

  /** Rows that only change what the menu shows keep it open. */
  const choose = (item: DropdownMenuItem, idx: number) => {
    const isMore = item.testId === 'submenu-more';
    if (item.submenu || (submenu && (idx === 0 || isMore))) {
      if (item.submenu) {
        setShowAll(false);
        setSubOf(item.label);
      } else item.onClick();
      // Into the list: its first item. Back: the row it came from. More: the first one revealed
      setHighlightedIndex(item.submenu ? 1 : isMore ? idx : rootItems.findIndex((i) => i.label === subOf));
      return;
    }
    setOpen(false);
    restoreTriggerFocus();
    item.onClick();
  };

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;

    const rect = triggerEl.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth || 212;
    const dividerCount = items.filter((item) => item.dividerBefore).length;
    const estimatedHeight =
      menuRef.current?.offsetHeight || items.length * 36 + dividerCount * 9 + 12;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < estimatedHeight + 12 && spaceAbove > spaceBelow;

    const preferredLeft = align === 'right' ? rect.right - menuWidth : rect.left;
    const left = Math.min(
      Math.max(8, preferredLeft),
      Math.max(8, window.innerWidth - menuWidth - 8)
    );

    setPosition({
      top: openUpward ? undefined : Math.max(8, rect.bottom + 6),
      bottom: openUpward ? Math.max(8, window.innerHeight - rect.top + 6) : undefined,
      left,
      openUpward,
    });
  }, [align, items]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const findNextEnabled = (start: number, delta: 1 | -1): number => {
      if (items.length === 0) return -1;
      for (let step = 0; step < items.length; step += 1) {
        const idx = (start + delta * (step + 1) + items.length) % items.length;
        if (!items[idx]?.disabled && !items[idx]?.isNote) return idx;
      }
      return -1;
    };

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        restoreTriggerFocus();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) => findNextEnabled(prev, 1));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) => findNextEnabled(prev < 0 ? 0 : prev, -1));
      } else if (event.key === 'Enter' || event.key === ' ') {
        if (highlightedIndex >= 0 && highlightedIndex < items.length) {
          const item = items[highlightedIndex];
          if (item && !item.disabled && !item.isNote) {
            event.preventDefault();
            choose(item, highlightedIndex);
          }
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, items, highlightedIndex, updatePosition, restoreTriggerFocus]);

  return (
    <div ref={triggerRef} className={cn('relative inline-flex', className)}>
      <div
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              setSubOf(null);
              setHighlightedIndex(rootItems.findIndex((i) => !i.disabled && !i.isNote));
            }
            return next;
          });
        }}
        className="inline-flex"
      >
        {trigger}
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && position && (
              <motion.div
                ref={menuRef}
                role="menu"
                initial={
                  prefersReduced
                    ? { opacity: 1 }
                    : { opacity: 0, y: position.openUpward ? 4 : -4, scale: 0.98 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  prefersReduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: position.openUpward ? 2 : -2, scale: 0.98 }
                }
                transition={{ duration: prefersReduced ? 0 : 0.14, ease: EASE_OUT_EXPO }}
                style={{
                  position: 'fixed',
                  top: position.top,
                  bottom: position.bottom,
                  left: position.left,
                }}
                className={cn(
                  'z-[85] min-w-[204px] max-w-[calc(100vw-16px)] rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-popover)]',
                  menuClassName
                )}
              >
                <motion.div
                  key={submenu ? 'submenu' : 'menu'}
                  initial={prefersReduced || !submenu ? false : { opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  className={cn(submenu && showAll && 'max-h-[min(340px,70vh)] overflow-y-auto')}
                >
                {items.map((item, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  const hasDivider = submenu ? idx === 1 || item.testId === 'submenu-more' : item.dividerBefore;
                  if (item.isNote) {
                    return (
                      <div
                        key={`${item.label}-${idx}`}
                        role="note"
                        data-ref={item.code}
                        data-testid={item.testId}
                        className="flex items-center gap-2 px-2.5 py-2 text-sm text-[var(--text-secondary)]"
                      >
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">{item.icon}</span>
                        {item.label}
                      </div>
                    );
                  }
                  return (
                    <React.Fragment key={`${item.label}-${idx}`}>
                      {hasDivider && (
                        <div className="my-1 border-t border-[var(--border-subtle)]" />
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        data-ref={item.code}
                        data-testid={item.testId}
                        aria-haspopup={item.submenu ? 'menu' : undefined}
                        disabled={item.disabled}
                        ref={isHighlighted && showAll ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={(e) => {
                          e.stopPropagation();
                          choose(item, idx);
                        }}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-sm transition-colors disabled:pointer-events-none disabled:opacity-40',
                          item.isStrong && 'font-semibold',
                          submenu && idx === 0 && showAll && 'sticky top-0 z-[1] bg-[var(--bg-surface)]',
                          item.danger
                            ? isHighlighted
                              ? 'bg-[var(--semantic-expense-soft)] text-[var(--semantic-expense)]'
                              : 'text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-soft)]'
                            : isHighlighted
                              ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                        )}
                      >
                        {item.icon && (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center opacity-80">
                            {item.icon}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.end !== undefined && (
                          <span className="shrink-0 font-normal tabular-nums text-[var(--text-secondary)]">{item.end}</span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

/* ============================================================================
 * EmptyState
 * ========================================================================== */

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center border-t border-[var(--border-subtle)] text-center',
        compact ? 'px-5 py-7' : 'px-6 py-12',
        className
      )}
    >
      <h3 className="text-xl font-normal text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ============================================================================
 * ToastStack (`AnimatePresence` Stacked Notifications)
 * ========================================================================== */

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  className?: string;
}

const TOAST_STYLES: Record<
  ToastVariant,
  { icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  success: { icon: CheckCircle2, color: 'var(--semantic-income)' },
  error: { icon: AlertCircle, color: 'var(--semantic-expense)' },
  warning: { icon: AlertTriangle, color: 'var(--semantic-warning)' },
  info: { icon: Info, color: 'var(--accent)' },
};

export function ToastStack({ toasts, onDismiss, className }: ToastStackProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div
      data-ref="GER-08"
      aria-live="polite"
      aria-atomic="false"
      className={cn(
        'pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0',
        className
      )}
    >
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => {
          const variant = toast.variant ?? 'info';
          const { icon: IconComp, color } = TOAST_STYLES[variant];

          return (
            <motion.div
              key={toast.id}
              layout
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.96 }}
              transition={prefersReduced ? { duration: 0 } : SPRING_SNAPPY}
              role="status"
              className="pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3 shadow-[var(--shadow-elevated)]"
            >
              <span
                aria-hidden="true"
                style={{ backgroundColor: color }}
                className="absolute bottom-0 left-0 top-0 w-[3px]"
              />
              <span style={{ color }} className="mt-0.5 inline-flex shrink-0">
                <IconComp className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug text-[var(--text-primary)]">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Fechar notificação"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
