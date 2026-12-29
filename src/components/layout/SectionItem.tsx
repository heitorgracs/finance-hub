import { ChevronDown } from 'lucide-react';
import { motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { RouteId } from '../../domain/types';
import { cn } from '../../utils/format';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';

interface Page {
  id: RouteId;
  label: string;
}

/** Long enough to cross the menu without opening every section on the way. */
const INTENT_MS = 90;

/** One section of the main menu: opens its first page, holds the others, and says which one is open. */
export function SectionItem({ label, pages, activeRoute, isActive, isHighlighted, onHover, onOpen }: {
  label: string;
  pages: Page[];
  activeRoute: RouteId;
  isActive: boolean;
  isHighlighted: boolean;
  onHover: () => void;
  onOpen: (route: RouteId) => void;
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const hasMenu = pages.length > 1;
  const current = isActive && hasMenu ? pages.find((page) => page.id === activeRoute)?.label : undefined;
  // "Mês O mês" would only repeat itself
  const here = current?.toLowerCase().includes(label.toLowerCase()) ? undefined : current;

  const open = () => {
    if (!hasMenu || !button.current) return;
    const box = button.current.getBoundingClientRect();
    setAt({ left: box.left, top: box.bottom });
  };
  const close = () => {
    window.clearTimeout(timer.current);
    setAt(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The arrows, a shortcut and the back button change the page too
  useEffect(close, [activeRoute]);
  const isOpen = at !== null;
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (panel.current?.contains(document.activeElement)) button.current?.focus();
      close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [isOpen]);

  const items = () => [...(panel.current?.querySelectorAll('button') ?? [])];
  const go = (route: RouteId) => {
    close();
    onOpen(route);
  };

  return (
    // The panel is a child here, wherever it is drawn: going into it is not leaving
    <div
      className="shrink-0"
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        onHover();
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(open, INTENT_MS);
      }}
      onPointerLeave={close}
      onBlur={(e) => {
        const next = e.relatedTarget;
        if (next && next !== button.current && !panel.current?.contains(next)) close();
      }}
    >
      <button
        ref={button}
        type="button"
        data-testid={`nav-${pages[0].id}`}
        aria-current={isActive ? 'page' : undefined}
        aria-haspopup={hasMenu ? 'menu' : undefined}
        aria-expanded={hasMenu ? isOpen : undefined}
        onClick={() => go(pages[0].id)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' || !hasMenu) return;
          e.preventDefault();
          // At once, so that a second arrow right after this one already moves in the list
          flushSync(open);
          (items().find((item) => item.ariaCurrent === 'page') ?? items()[0])?.focus();
        }}
        className={cn(
          'relative h-10 rounded-full px-[7px] text-[14px] transition-colors sm:px-3.5 lg:text-base',
          isActive ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        )}
      >
        {isHighlighted && (
          <motion.span
            layoutId="nav-highlight"
            transition={SPRING_SNAPPY}
            className="absolute inset-0 rounded-full bg-[var(--bg-elevated)]"
          />
        )}
        <span className="relative inline-flex items-center gap-2 whitespace-nowrap">
          {label}
          {here && <span data-testid="nav-here" className="font-normal text-[var(--text-secondary)]">{here}</span>}
          {isActive && hasMenu && <ChevronDown aria-hidden className="-ml-1 h-3.5 w-3.5 text-[var(--text-tertiary)]" />}
        </span>
      </button>
      {at && createPortal(
        <div ref={panel} className="fixed z-40 pt-2" style={at}>
          <div
            role="menu"
            aria-label={`Páginas de ${label}`}
            data-ref="GER-03"
            className="min-w-[200px] rounded-[14px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-primary)] shadow-[var(--shadow-card)]"
            onKeyDown={(e) => {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (!step) return;
              e.preventDefault();
              const list = items();
              list[(list.indexOf(document.activeElement as HTMLButtonElement) + step + list.length) % list.length].focus();
            }}
          >
            {pages.map((page) => (
              <button
                key={page.id}
                type="button"
                role="menuitem"
                data-testid={`subnav-${page.id}`}
                aria-current={activeRoute === page.id ? 'page' : undefined}
                onClick={() => go(page.id)}
                className={cn(
                  'flex h-10 w-full items-center whitespace-nowrap rounded-[8px] px-3 text-left text-[15px] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
                  activeRoute === page.id ? 'font-medium' : 'text-[var(--text-secondary)]'
                )}
              >
                {page.label}
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
