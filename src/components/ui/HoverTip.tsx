import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn, formatBRL } from '../../utils/format';

/* One tooltip for the whole app. It follows the pointer, and answers "why?" for the thing under it. */

export interface Point {
  x: number;
  y: number;
  /** The focused element: the tip stays with it when the browser scrolls it into view. */
  anchor?: Element;
}
interface TipApi {
  show: (content: React.ReactNode, at: Point) => void;
  hide: () => void;
  /** The pointer left. Keeps, and returns false for, the tip of a focused element: scrolling to it moves other things under a resting pointer. */
  leave: () => boolean;
}

const TipContext = createContext<TipApi>({ show: () => undefined, hide: () => undefined, leave: () => true });

export function HoverTipProvider({ children }: { children: React.ReactNode }) {
  const [tip, setTip] = useState<{ content: React.ReactNode; at: Point } | null>(null);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const anchored = useRef<{ el: Element; dx: number; dy: number } | null>(null);

  const show = useCallback((content: React.ReactNode, at: Point) => {
    const box = at.anchor?.getBoundingClientRect();
    anchored.current = at.anchor && box ? { el: at.anchor, dx: at.x - box.left, dy: at.y - box.top } : null;
    setTip({ content, at });
    setVisible(true);
  }, []);
  const hide = useCallback(() => {
    anchored.current = null;
    setVisible(false);
  }, []);
  const leave = useCallback(() => {
    if (anchored.current) return false;
    hide();
    return true;
  }, [hide]);
  const api = useMemo(() => ({ show, hide, leave }), [show, hide, leave]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    const place = () => {
      const { width, height } = el.getBoundingClientRect();
      const { x, y } = tip.at;
      const below = y + 18;
      el.style.left = `${Math.max(12, Math.min(window.innerWidth - width - 12, x + 18))}px`;
      el.style.top = `${below + height + 12 > window.innerHeight ? Math.max(12, y - height - 16) : below}px`;
    };
    place();
    // Some tips read the rest of their content after they open
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tip]);

  React.useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    const onScroll = () => {
      const link = anchored.current;
      const box = link?.el.getBoundingClientRect();
      if (!link || !box || box.bottom < 0 || box.top > window.innerHeight) return hide();
      setTip((prev) => prev && { ...prev, at: { x: box.left + link.dx, y: box.top + link.dy } });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('hashchange', hide);
    window.addEventListener('popstate', hide);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('hashchange', hide);
      window.removeEventListener('popstate', hide);
    };
  }, [visible, hide]);

  return (
    <TipContext.Provider value={api}>
      {children}
      {createPortal(
        <div
          ref={ref}
          role="tooltip" data-ref="GER-09"
          aria-hidden={!visible}
          className={cn(
            'pointer-events-none fixed left-0 top-0 z-[90] w-max max-w-[min(330px,calc(100vw-24px))] rounded-[14px] bg-[var(--text-primary)] px-4 py-3.5 text-sm leading-snug text-[var(--bg-canvas)] transition-opacity duration-100',
            visible ? 'opacity-100' : 'opacity-0'
          )}
        >
          {tip?.content}
        </div>,
        document.body
      )}
    </TipContext.Provider>
  );
}

/** Pointer, keyboard and touch handlers for an element that explains itself. */
export function useHoverTip() {
  const { show, hide, leave } = useContext(TipContext);
  const bind = useCallback(
    (content: React.ReactNode | (() => React.ReactNode)) => {
      const render = () => (typeof content === 'function' ? content() : content);
      return {
        onPointerMove: (e: React.PointerEvent) => {
          if (e.pointerType !== 'touch') show(render(), { x: e.clientX, y: e.clientY });
        },
        onPointerLeave: leave,
        onFocus: (e: React.FocusEvent) => {
          if (!(e.target as Element).matches(':focus-visible')) return;
          const box = e.currentTarget.getBoundingClientRect();
          show(render(), { x: box.left + box.width / 2, y: box.bottom - 8, anchor: e.currentTarget });
        },
        onBlur: hide,
      };
    },
    [show, hide, leave]
  );
  return { bind, show, hide, leave };
}

export interface TipRow {
  label: string;
  /** dd/mm/yy, in its own column. */
  date?: string;
  amount?: number;
  /** Used instead of `amount` for anything that is not money. */
  text?: string;
  total?: boolean;
  /** Explains the row above it. */
  part?: boolean;
}

export interface TipContentProps {
  /** The figure under the pointer. */
  amount?: number;
  title?: string;
  /** Facts about it, joined in one line. */
  facts?: (string | false | null | undefined)[];
  note?: string;
  /** How it compares with something else, after the explanation. */
  compare?: string;
  /** A small figure between the text and the list. */
  chart?: React.ReactNode;
  rows?: TipRow[];
  /** What a click does. */
  action?: string;
  masked?: boolean;
}

const MAX_ROWS = 12;

/** A long list ends in one line with what is left, so that it still adds up and fits the screen. */
function foldRows(rows: TipRow[]): TipRow[] {
  if (rows.length <= MAX_ROWS) return rows;
  const end = rows.findIndex((row) => row.total);
  const list = end < 0 ? rows : rows.slice(0, end);
  let cut = MAX_ROWS - 3;
  while (list[cut]?.part) cut += 1;
  const rest = list.slice(cut).filter((row) => !row.part);
  if (rest.length < 2) return rows;
  const isMoney = rest.every((row) => row.text === undefined);
  return [
    ...list.slice(0, cut),
    { label: `e mais ${rest.length}`, ...(isMoney ? { amount: rest.reduce((sum, row) => sum + (row.amount ?? 0), 0) } : { text: '' }) },
    ...rows.slice(list.length),
  ];
}

export function TipContent({ amount, title, facts, note, compare, chart, rows, action, masked }: TipContentProps) {
  const line = (facts ?? []).filter(Boolean).join(' · ');
  return (
    <div className="space-y-1">
      {amount !== undefined && (
        <p className="text-2xl font-normal leading-tight tracking-tight tabular-nums">
          {formatBRL(amount, { decimals: 2, masked })}
        </p>
      )}
      {title && <p className={amount === undefined ? 'font-medium' : undefined}>{title}</p>}
      {line && <p className="opacity-75">{line}</p>}
      {note && <p className="whitespace-pre-line opacity-75">{note}</p>}
      {compare && <p className="opacity-75">{compare}</p>}
      {chart}
      {rows && rows.length > 0 && (
        <ul className="!mt-2.5 space-y-1 border-t border-current/25 pt-2.5">
          {foldRows(rows).map((row, i) => (
            <li
              key={i}
              className={cn('flex justify-between gap-4', row.total && 'border-t border-current/25 pt-1 font-medium', row.part && 'pl-4 opacity-75')}
            >
              <span className="min-w-0 truncate">
                {row.date && <span className="mr-2 tabular-nums opacity-75">{row.date}</span>}
                {row.label}
              </span>
              <span className="shrink-0 tabular-nums">
                {row.text ?? formatBRL(row.amount ?? 0, { decimals: 2, masked })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {action && <p className="!mt-2 opacity-75">{action}</p>}
    </div>
  );
}
