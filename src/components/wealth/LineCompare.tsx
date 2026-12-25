import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getMonthName } from '../../domain/narrative';
import { useTweened } from '../../hooks/useTweened';
import { usePressTip, percent } from './hooks';

export interface CompareLine {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  strong?: boolean;
  /** One percentage per month. */
  values: number[];
}

const HEIGHT = 300;
const TOP = 16;
const BOTTOM = 30;
const LABEL_GAP = 20;

/** Round steps that cover the range, always including zero. */
function getTicks(low: number, high: number): number[] {
  const range = Math.max(high - low, 0.01);
  const rough = range / 4;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * base).find((n) => n >= rough) ?? rough;
  const ticks: number[] = [];
  for (let n = Math.floor(low / step + 1e-9); n <= Math.ceil(high / step - 1e-9); n += 1) ticks.push(n * step);
  return ticks;
}

/** Lines named at their own end, with one vertical guide for the month under the pointer. */
export function LineCompare({
  months,
  lines,
  tip,
  label,
}: {
  months: string[];
  lines: CompareLine[];
  tip: (index: number) => React.ReactNode;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const { show, hide } = usePressTip();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const target = useMemo(
    () => new Map(lines.flatMap((l) => l.values.map((v, i) => [`${l.key}:${months[i]}`, v] as const))),
    [lines, months]
  );
  const drawn = useTweened(target);

  const last = months.length - 1;
  const all = lines.flatMap((l) => l.values);
  const ticks = getTicks(Math.min(0, ...all), Math.max(0, ...all));
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const endText = (l: CompareLine) => `${l.label} ${percent(l.values[last] ?? 0)}`;
  const right = Math.max(...lines.map((l) => endText(l).length)) * 7.4 + 14;
  const left = 38;
  const x = (i: number) => left + (last > 0 ? (i / last) * (width - left - right) : 0);
  const y = (v: number) => TOP + ((high - v) / (high - low || 1)) * (HEIGHT - TOP - BOTTOM);
  const value = (l: CompareLine, i: number) => drawn.get(`${l.key}:${months[i]}`) ?? 0;

  // End labels keep a line of distance from each other
  const ends = lines
    .map((l) => ({ line: l, y: y(l.values[last] ?? 0) }))
    .sort((a, b) => a.y - b.y);
  ends.forEach((end, i) => {
    if (i > 0) end.y = Math.max(end.y, ends[i - 1].y + LABEL_GAP);
  });
  const overflow = ends.length > 0 ? ends[ends.length - 1].y - (HEIGHT - BOTTOM) : 0;
  if (overflow > 0) {
    for (let i = ends.length - 1; i >= 0; i -= 1) {
      const limit = i === ends.length - 1 ? HEIGHT - BOTTOM : ends[i + 1].y - LABEL_GAP;
      ends[i].y = Math.min(ends[i].y, limit);
    }
  }

  const indexAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const share = (clientX - r.left - left) / Math.max(1, width - left - right);
    return Math.max(0, Math.min(last, Math.round(share * last)));
  };
  const point = (i: number, pos: { x: number; y: number }) => {
    setAt(i);
    show(tip(i), pos);
  };
  const leave = () => {
    setAt(null);
    hide();
  };
  const pointByKey = (i: number) => {
    const r = box.current!.getBoundingClientRect();
    point(i, { x: r.left + x(i), y: r.top + TOP });
  };
  const every = width < 520 && months.length > 6 ? 3 : 1;

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={months.length}
      aria-valuenow={(at ?? last) + 1}
      aria-valuetext={`${getMonthName(months[at ?? last] ?? '')}: ${lines
        .map((l) => `${l.label} ${percent(l.values[at ?? last] ?? 0)}`)
        .join(', ')}`}
      className="w-full cursor-crosshair touch-pan-y rounded-[6px] focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none"
      style={{ height: HEIGHT }}
      onPointerMove={(e) => point(indexAt(e.clientX), { x: e.clientX, y: e.clientY })}
      onPointerDown={(e) => point(indexAt(e.clientX), { x: e.clientX, y: e.clientY })}
      onPointerLeave={(e) => e.pointerType !== 'touch' && leave()}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && pointByKey(at ?? last)}
      onBlur={leave}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
        const next = step ? (at ?? last) + step : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
        if (next === null || e.altKey) return;
        e.preventDefault();
        pointByKey(Math.max(0, Math.min(last, next)));
      }}
    >
      {width > 0 && last >= 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true" fontSize={13} className="block tabular-nums">
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={width - right}
                y1={y(t)}
                y2={y(t)}
                stroke={Math.abs(t) < 1e-9 ? 'var(--border-strong)' : 'var(--border-subtle)'}
              />
              <text x={left - 8} y={y(t) + 4} textAnchor="end" className="fill-[var(--text-tertiary)]">
                {`${Number(t.toFixed(2)).toLocaleString('pt-BR')}%`}
              </text>
            </g>
          ))}
          {months.map((month, i) =>
            (last - i) % every === 0 ? (
              <text
                key={month}
                x={x(i)}
                y={HEIGHT - 6}
                textAnchor="middle"
                className={i === at ? 'fill-[var(--text-primary)] font-semibold' : 'fill-[var(--text-tertiary)]'}
              >
                {getMonthName(month).slice(0, 3)}
              </text>
            ) : null
          )}
          {at !== null && at <= last && (
            <line x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="var(--text-primary)" />
          )}
          {lines.map((l) => (
            <path
              key={l.key}
              d={l.values.map((_, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(value(l, i))}`).join('')}
              fill="none"
              stroke={l.color}
              strokeWidth={l.strong ? 3 : 1.75}
              strokeDasharray={l.dashed ? '5 5' : undefined}
              strokeLinejoin="round"
              strokeLinecap={l.dashed ? 'butt' : 'round'}
            />
          ))}
          {lines.map((l) => {
            const i = at !== null && at <= last ? at : last;
            return (
              <circle
                key={l.key}
                cx={x(i)}
                cy={y(value(l, i))}
                r={l.strong ? 5 : 3.5}
                fill={l.color}
                stroke="var(--bg-canvas)"
                strokeWidth={2}
              />
            );
          })}
          {ends.map(({ line, y: top }) => (
            <text key={line.key} x={width - right + 12} y={top + 4.5} className="fill-[var(--text-secondary)]">
              {line.label}{' '}
              <tspan className="fill-[var(--text-primary)] font-semibold">{percent(line.values[last] ?? 0)}</tspan>
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
