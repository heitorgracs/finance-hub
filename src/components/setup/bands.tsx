import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useTweened, type Pace } from '../../hooks/useTweened';
import { useWindowHeight } from '../../hooks/useWindowHeight';
import { cn } from '../../utils/format';
import { useMoney } from './parts';

/** The figures of the first steps: nothing is grouped, so rows shrink first, and only then the list scrolls. */
export const INCOME = 'var(--semantic-income)';
export const EXPENSE = 'var(--semantic-expense)';
export const QUIET = 'inline-flex h-10 items-center gap-2 text-[15px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]';
const ROW_MIN = 30;
/** Under this, the note goes beside the name. */
const ROW_TWO_LINES = 42;
/** Between the last row and what is left, so that it does not read as one more row. */
const GAP = 36;
const LEFT_MIN = 48;
const WIDTH = 600;
const EDGE = 6;

const Compact = createContext(false);

/** A band between the two sides of a figure of `WIDTH`. */
export const drawBand = (x1: number, y1: number, x2: number, y2: number, h: number) => {
  const mid = WIDTH / 2;
  return `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2} V${y2 + h} C${mid} ${y2 + h} ${mid} ${y1 + h} ${x1} ${y1 + h} Z`;
};

/** How tall each row is, and where it is while the list scrolls. */
export function useRows(count: number, room: number, max: number, view = '') {
  const [scroll, setScroll] = useState(0);
  useEffect(() => setScroll(0), [view]);
  const row = Math.max(ROW_MIN, Math.min(max, Math.floor(room / Math.max(1, count))));
  const height = Math.min(row * count, Math.max(room, ROW_MIN * 4));
  const isLong = row * count > height + 1;
  const at = isLong ? Math.min(scroll, row * count - height) : 0;
  const place = (i: number, h: number) => {
    const middle = row * (i + 0.5) - at;
    return { y: Math.max(0, Math.min(height - h, middle - h / 2)), isOut: middle < 0 || middle > height };
  };
  return { row, height, isLong, at, whole: row * count, place, setScroll };
}
export type Rows = ReturnType<typeof useRows>;

export function RowList({ rows, view, className, children }: { rows: Rows; view?: string; className?: string; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const { isLong, at, height, whole } = rows;
  const [above, below] = [isLong && at > 1, isLong && at + height < whole - 1];
  const mask = above || below ? `linear-gradient(transparent, #000 ${above ? 40 : 0}px, #000 calc(100% - ${below ? 40 : 0}px), transparent)` : undefined;
  return (
    <Compact.Provider value={rows.row < ROW_TWO_LINES}>
      <motion.ul
        key={view}
        data-testid="setup-rows"
        initial={reduced ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5 }}
        onScroll={(e) => rows.setScroll(e.currentTarget.scrollTop)}
        className={cn(isLong && 'overflow-y-auto overscroll-contain [scrollbar-width:thin]', className)}
        style={{ height, maskImage: mask }}
      >
        {children}
      </motion.ul>
    </Compact.Provider>
  );
}

export function Label({ name, note }: { name: string; note: string }) {
  if (useContext(Compact)) {
    return (
      <span className="flex min-w-0 flex-1 items-baseline gap-3">
        <span className="max-w-[70%] shrink-0 truncate text-[15px]" title={name}>{name}</span>
        <span className="min-w-0 truncate text-[13px] text-[var(--text-secondary)]" title={note}>{note}</span>
      </span>
    );
  }
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[16px] leading-tight" title={name}>{name}</span>
      <span className="block truncate text-[13px] text-[var(--text-secondary)]" title={note}>{note}</span>
    </span>
  );
}
export const Amount = ({ children }: { children: React.ReactNode }) => (
  <span className={cn('font-light tabular-nums tracking-[-0.02em]', useContext(Compact) ? 'text-[17px]' : 'text-[20px]')}>{children}</span>
);

export interface BandLine {
  id: string;
  value: number;
  color: string;
}

/** One amount that splits into rows. With `end`, what is left stays open below them, or what is missing. */
export function SplitFigure({
  lines,
  start = 0,
  end,
  aside,
  color = INCOME,
  renderRow,
  view = '',
  around,
  rowMax = 72,
  fill = 0.8,
  pace,
  className = 'mt-5',
  asideWidth = 190,
  isFull = false,
}: {
  lines: BandLine[];
  /** What there is to split. Zero when it is not known. */
  start?: number;
  /** With `words`, it stays in sight even when nothing is left. */
  end?: { left: string; short: string; testId: string; words?: [left: string, short: string]; color?: string };
  className?: string;
  asideWidth?: number;
  /** Takes the whole room, whatever the number of rows: the figure starts and ends at the same place. */
  isFull?: boolean;
  aside: React.ReactNode;
  color?: string;
  renderRow: (id: string) => React.ReactNode;
  /** Another set of rows, inside the same figure. */
  view?: string;
  /** Height of everything else in the window. */
  around: number;
  rowMax?: number;
  fill?: number;
  pace?: Pace;
}) {
  const money = useMoney();
  const room = useWindowHeight() - around;
  const total = lines.reduce((sum, l) => sum + l.value, 0);
  // Cents are only rounding: the month closes
  const rest = Math.abs(start - total) < 1 ? 0 : start - total;
  const left = end ? Math.max(0, rest) : 0;
  const short = end && start > 0 ? Math.max(0, -rest) : 0;
  const key = JSON.stringify([lines.map((l) => [l.id, l.value]), left]);
  const target = useMemo(() => new Map([...lines.map((l): [string, number] => [l.id, l.value]), ['left', left]]), [key]);
  const now = useTweened(target, pace);

  const hasEnd = left > 0 || short > 0 || Boolean(end?.words);
  const endMost = isFull
    ? hasEnd ? Math.max(LEFT_MIN, room * (lines.length > 0 ? 0.3 : 0.7)) : 0
    : left > 0 ? Math.max(LEFT_MIN, room * 0.24) : hasEnd ? LEFT_MIN : 0;
  const rows = useRows(lines.length, room - endMost - (hasEnd ? GAP : 0), isFull ? room : rowMax, view);
  const scale = Math.min(
    left > 0 ? endMost / left : Infinity,
    (rows.row - EDGE) / Math.max(1, ...lines.map((l) => l.value)),
    ((rows.height + endMost) * fill) / Math.max(start, total, 1)
  );
  const endHeight = isFull ? Math.max(endMost, room - rows.height - GAP) : left > 0 ? Math.max(LEFT_MIN, left * scale) : endMost;
  const height = rows.height + (hasEnd ? GAP + endHeight : 0);
  const shownLeft = now.get('left') ?? 0;
  const bar = (lines.reduce((sum, l) => sum + (now.get(l.id) ?? 0), 0) + shownLeft) * scale;
  const top = (height - bar) / 2;
  let from = top;

  return (
    <div className={cn('flex items-stretch', className)} style={{ height }}>
      <div className={cn('flex shrink-0 flex-col justify-center', asideWidth > 200 ? 'pr-10' : 'pr-6')} style={{ width: asideWidth }}>{aside}</div>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} preserveAspectRatio="none" className="h-full min-w-0 flex-1" aria-hidden>
        <defs>
          <linearGradient id="setup-left" x1="0" x2="1">
            <stop offset="0" stopColor={end?.color ?? INCOME} stopOpacity="0.5" />
            <stop offset="1" stopColor={end?.color ?? INCOME} stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="0" y={top} width={EDGE} height={bar} fill={color} />
        {/* The part that no income pays */}
        {short > 0 && <rect x="0" y={top + bar * (start / total)} width={EDGE} height={bar * (short / total)} fill={EXPENSE} />}
        {lines.map((line, i) => {
          const value = now.get(line.id) ?? 0;
          if (value <= 0) return null;
          const h = Math.max(1.5, value * scale);
          const { y, isOut } = rows.place(i, h);
          const at = from;
          from += value * scale;
          return (
            <g key={line.id} fill={line.color}>
              <path opacity={isOut ? 0.05 : 0.32} d={drawBand(EDGE, at, WIDTH - EDGE, y, h)} />
              {!isOut && <rect x={WIDTH - EDGE} y={y} width={EDGE} height={h} />}
            </g>
          );
        })}
        {/* What is left has no owner yet: it fades out, and never ends in a bar */}
        {left > 0 && shownLeft > 0 && (
          <path fill="url(#setup-left)" d={drawBand(EDGE, top + bar - shownLeft * scale, WIDTH, height - (endHeight + shownLeft * scale) / 2, shownLeft * scale)} />
        )}
      </svg>
      <div className="shrink-0 pl-6" style={{ width: asideWidth > 200 ? 480 : 520 }}>
        <RowList rows={rows} view={view}>
          {lines.map((line) => (
            <li key={line.id} className="flex items-center" style={{ height: rows.row }}>{renderRow(line.id)}</li>
          ))}
        </RowList>
        {end && hasEnd && (
          <div data-testid={end.testId} className="flex flex-col justify-center" style={{ height: endHeight, marginTop: GAP }}>
            <span className="text-[34px] font-light leading-tight tabular-nums tracking-[-0.02em]">
              <span className="text-[var(--text-secondary)]">{(end.words ?? ['Sobram', 'Faltam'])[short > 0 ? 1 : 0]} </span>{money(left > 0 ? left : short)}
            </span>
            <span className="mt-1 text-[15px] text-[var(--text-secondary)]">{short > 0 ? end.short : end.left}</span>
          </div>
        )}
      </div>
    </div>
  );
}
