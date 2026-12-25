import React from 'react';

const WIDTH = 264;
const PLOT = 54;
const PAD = 4;
/** Days between two names, so they do not touch. */
const APART = 3;

export interface GrowthLineProps {
  /** Amount at the end of each day, from the first of the month. */
  values: number[];
  /** Days when something was added or taken, the largest first. */
  days: number[];
  color: string;
}

/** How an amount got to where it is, in steps: money moves on a day, never between two. */
export function GrowthLine({ values, days, color }: GrowthLineProps) {
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const x = (day: number) => PAD + ((day - 1) / Math.max(1, values.length - 1)) * (WIDTH - PAD * 2);
  const y = (value: number) => PAD + ((high - value) / Math.max(high - low, 0.01)) * PLOT;
  const line = values.map((value, i) => `H${x(i + 1).toFixed(1)}V${y(value).toFixed(1)}`).join('');
  const named: number[] = [];
  for (const day of days) if (named.every((other) => Math.abs(other - day) >= APART)) named.push(day);

  return (
    <svg data-testid="growth-line" width={WIDTH} height={PLOT + 26} aria-hidden className="!mt-3 block max-w-full overflow-visible">
      <path d={`M0 ${y(0)}H${WIDTH}`} stroke="currentColor" opacity={0.25} />
      <path
        d={`M${PAD} ${y(0)}${line}`}
        pathLength={1}
        fill="none"
        strokeWidth={2.25}
        className="fh-draw"
        // The balloon has the ink of the page as its ground, so the colour leans the other way
        style={{ stroke: `color-mix(in srgb, ${color} 82%, var(--bg-canvas))` }}
      />
      {named.map((day) => (
        <text key={day} x={x(day)} y={PLOT + 23} textAnchor="middle" fontSize={12} fill="currentColor" className="tabular-nums">
          {day}
        </text>
      ))}
    </svg>
  );
}
