import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../utils/format';
import { EASE_OUT_EXPO } from './MotionPrimitives';

export interface InlineSelectOption {
  value: string;
  label: string;
  color?: string;
  muted?: boolean;
}

export interface InlineSelectProps {
  value: string;
  options: InlineSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  className?: string;
  menuMinWidth?: number;
  disabled?: boolean;
  'data-testid'?: string;
  'data-ref'?: string;
}

/** From here on, looking for a name in the list takes longer than typing part of it. */
const SEARCH_FROM = 12;
const MAX_WIDTH = 360;
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

interface PopoverPosition {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  openUpward: boolean;
}

export function InlineSelect({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Selecionar',
  size = 'sm',
  className,
  menuMinWidth = 176,
  disabled = false,
  'data-testid': testId,
  'data-ref': code,
}: InlineSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const selectedOption = options.find((opt) => opt.value === value) ?? null;
  const canSearch = options.length > SEARCH_FROM;
  const wanted = fold(query.trim());
  const shown = useMemo(() => (wanted ? options.filter((opt) => fold(opt.label).includes(wanted)) : options), [options, wanted]);
  const selectedIndex = shown.findIndex((opt) => opt.value === value);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedMenuHeight = canSearch ? 304 : Math.min(264, options.length * 34 + 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow;

    const minWidth = Math.max(rect.width, menuMinWidth);
    const width = Math.max(minWidth, menuRef.current?.offsetWidth ?? 0);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);

    setPosition({
      top: openUpward ? undefined : Math.max(8, rect.bottom + 6),
      bottom: openUpward ? Math.max(8, window.innerHeight - rect.top + 6) : undefined,
      left,
      minWidth,
      openUpward,
    });
  }, [menuMinWidth, options.length, canSearch]);

  // The first pass guesses the width of the menu, the second one measures it before paint
  const hasPosition = position !== null;
  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, hasPosition, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleScrollOrResize = () => {
      updatePosition();
    };

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'Tab') {
        // Goes on from the field, not from the menu at the end of the page
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          shown.length === 0 ? -1 : (prev + 1) % shown.length
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          shown.length === 0
            ? -1
            : prev <= 0
              ? shown.length - 1
              : prev - 1
        );
      } else if (event.key === 'Enter' || (event.key === ' ' && !canSearch)) {
        if (highlightedIndex >= 0 && highlightedIndex < shown.length) {
          event.preventDefault();
          onChange(shown[highlightedIndex].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('keydown', handleGlobalKeyDown, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [open, shown, canSearch, highlightedIndex, onChange, updatePosition]);

  // The arrows may leave the highlighted one out of sight
  useEffect(() => {
    if (open) menuRef.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightedIndex]);

  const handleToggle = () => {
    if (disabled) return;
    setQuery('');
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
      }
      return next;
    });
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setQuery('');
        setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
        setOpen(true);
      }
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        data-testid={testId}
        data-ref={code}
        onClick={handleToggle}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          'inline-flex items-center justify-between gap-1.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-subtle)] text-left transition-colors duration-150 select-none',
          'hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/70',
          'focus-visible:outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
          'disabled:pointer-events-none disabled:opacity-45',
          open && 'border-[var(--accent)] bg-[var(--bg-elevated)]',
          size === 'sm' ? 'h-7 px-2 text-xs' : 'h-9 px-2.5 text-sm',
          className
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {selectedOption?.color !== undefined && (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: selectedOption.color }}
            />
          )}
          <span
            className={cn(
              'truncate',
              selectedOption && !selectedOption.muted
                ? 'font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-tertiary)]'
            )}
          >
            {selectedOption?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)] transition-transform duration-150',
            open && 'rotate-180 text-[var(--accent)]'
          )}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && position && (
              <motion.div
                ref={menuRef}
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
                  minWidth: position.minWidth,
                  maxWidth: Math.min(Math.max(MAX_WIDTH, position.minWidth), window.innerWidth - 16),
                }}
                className="z-[80] flex flex-col rounded-[11px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-popover)]"
              >
                {canSearch && (
                  <input
                    autoFocus
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    placeholder="Buscar"
                    aria-label={ariaLabel ? `Buscar em ${ariaLabel}` : 'Buscar'}
                    className="mb-1 h-9 shrink-0 rounded-[7px] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)] !shadow-none !outline-none placeholder:text-[var(--text-tertiary)]"
                  />
                )}
                <div role="listbox" aria-label={ariaLabel} className="max-h-64 overflow-y-auto">
                {shown.length === 0 && <p className="px-2.5 py-2 text-xs text-[var(--text-tertiary)]">Nenhum com esse nome.</p>}
                {shown.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-on={isHighlighted || undefined}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange(opt.value);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-xs transition-colors',
                        isSelected
                          ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : isHighlighted
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                            : opt.muted
                              ? 'text-[var(--text-tertiary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                      )}
                    >
                      <span className="inline-flex min-w-0 items-center gap-2">
                        {opt.color !== undefined && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: opt.color }}
                          />
                        )}
                        <span className="truncate" title={opt.label.length > 40 ? opt.label : undefined}>{opt.label}</span>
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                  );
                })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
