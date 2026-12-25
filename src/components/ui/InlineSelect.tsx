import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedMenuHeight = Math.min(264, options.length * 34 + 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow;

    const width = Math.max(rect.width, menuMinWidth);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);

    setPosition({
      top: openUpward ? undefined : Math.max(8, rect.bottom + 6),
      bottom: openUpward ? Math.max(8, window.innerHeight - rect.top + 6) : undefined,
      left,
      minWidth: width,
      openUpward,
    });
  }, [menuMinWidth, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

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
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          options.length === 0 ? -1 : (prev + 1) % options.length
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          options.length === 0
            ? -1
            : prev <= 0
              ? options.length - 1
              : prev - 1
        );
      } else if (event.key === 'Enter' || event.key === ' ') {
        if (highlightedIndex >= 0 && highlightedIndex < options.length) {
          event.preventDefault();
          onChange(options[highlightedIndex].value);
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
  }, [open, options, highlightedIndex, onChange, updatePosition]);

  const handleToggle = () => {
    if (disabled) return;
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
                role="listbox"
                aria-label={ariaLabel}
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
                }}
                className="z-[80] max-h-64 overflow-y-auto rounded-[11px] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-popover)]"
              >
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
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
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
