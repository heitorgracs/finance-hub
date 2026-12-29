import React, { useMemo } from 'react';
import type { GoalPlan, RoomEvent } from '../../domain/goals';
import { countMonths } from '../../domain/goals';
import { useTweened } from '../../hooks/useTweened';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatMonthShort, shiftMonth } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

const W = 1296;
const TOP = 74;
const H = 300;
const BASE = TOP + H;
const FAR = 120;

interface PathChartProps {
  plan: GoalPlan;
  past: number[];
  range?: { early: string | null; late: string | null };
  events: RoomEvent[];
  /** Months of the usual cost of living that the value covers. Null when that says nothing. */
  monthCost: number | null;
  /** The months until the goal before the change being tried. */
  before: number | null;
  /** The date it had before, shown faintly on the line of the goal. */
  old?: string | null;
  now: string;
}

/** What exists until today in a solid line; what is still a plan, dotted, with the range of dates it may take. */
export function PathChart({ plan, past, range, events, monthCost, before, old, now }: PathChartProps) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const isDebt = plan.goal.kind === 'DEBT';
  const color = isDebt ? 'var(--semantic-expense)' : 'var(--semantic-save)';
  const goal = isDebt ? 0 : plan.target;
  const start = isDebt ? plan.need : plan.have;
  const top = Math.max(goal, start, ...past, 1);

  const reach = plan.months;
  const lateAt = range?.late ? countMonths(now, range.late) : reach;
  // The scale follows the longer of the two dates, so that a change is seen as movement
  const ahead = Math.min(FAR, Math.max(6, (reach ?? 24) + 2, (before ?? 0) + 2, Math.min(lateAt ?? 0, (reach ?? 24) * 1.6)));
  const values = useTweened(useMemo(() => new Map([['reach', reach ?? ahead], ['ahead', ahead]]), [reach, ahead]));
  const span = past.length + (values.get('ahead') ?? ahead);
  const x = (month: number) => ((month + past.length) / span) * (W - 24) + 12;
  const y = (value: number) => BASE - (value / top) * H;
  const at = values.get('reach') ?? 0;

  const behind = [...past, start].map((v, i) => `${x(i - past.length).toFixed(1)},${y(v).toFixed(1)}`);
  const steps = plan.steps.slice(0, Math.ceil(ahead) + 1);
  const scale = reach ? at / reach : 1;
  const next = steps.map((v, i) => `${x(i * scale).toFixed(1)},${y(v).toFixed(1)}`);
  const early = range?.early ? countMonths(now, range.early) : null;
  const late = lateAt === null ? null : Math.min(lateAt, ahead);
  const lines = monthCost && !isDebt ? Array.from({ length: Math.floor(goal / monthCost - 0.001) }, (_, i) => i + 1) : [];
  const every = Math.ceil(lines.length / 6);

  // Only the ones that fit side by side; the largest first
  const shown: (RoomEvent & { at: number })[] = [];
  for (const e of [...events].sort((a, b) => b.amount - a.amount)) {
    const place = x(countMonths(now, e.month));
    if (place > W - 60 || shown.length >= 5 || shown.some((s) => Math.abs(s.at - place) < 160)) continue;
    shown.push({ ...e, at: place });
  }
  const endX = Math.min(W - 12, x(at));
  const ends = endX > W - 260;
  const isSameDate = !range?.early || !range.late || range.early === range.late;
  const summary = `${isDebt ? `Faltam ${money(start)}` : `Hoje, ${money(start)} de ${money(goal)}`}. ${plan.end ? `Previsto para ${formatMonthShort(plan.end)}` : 'Ainda sem data'}.`;

  return (
    <svg viewBox={`0 0 ${W} ${BASE + 74}`} className="w-full" role="img" aria-label={summary} data-ref="CAM-03" data-testid="path-chart">
      <defs>
        <pattern id="path-band" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke={color} strokeWidth="1.6" opacity="0.45" />
        </pattern>
      </defs>
      {lines.filter((n) => n % every === 0).map((n) => (
        <g key={n}>
          <line x1="0" x2={W} y1={y(n * monthCost!)} y2={y(n * monthCost!)} stroke="var(--border-subtle)" />
          {y(n * monthCost!) - y(goal) > 26 && (
            <text x={W} y={y(n * monthCost!) - 7} textAnchor="end" fontSize="13" fill="var(--text-secondary)">{n === 1 ? '1 mês' : `${n} meses`}</text>
          )}
        </g>
      ))}
      {!isDebt && <line x1="0" x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--text-tertiary)" strokeDasharray="2 6" />}
      {past.length > 0 && (
        <>
          <polygon points={`${x(-past.length)},${BASE} ${behind.join(' ')} ${x(0)},${BASE}`} fill={color} opacity="0.2" />
          <polyline className="fh-draw" pathLength={1} points={behind.join(' ')} fill="none" stroke={color} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
        </>
      )}
      {!isDebt && reach !== null && reach > 0 && early !== null && late !== null && !isSameDate && (
        <polygon points={`${x(0)},${y(start)} ${x(early)},${y(goal)} ${x(late)},${y(goal)}`} fill="url(#path-band)" />
      )}
      <polyline points={next.join(' ')} fill="none" stroke={color} strokeWidth="4.5" strokeLinecap="round" strokeDasharray="0.1 10.5" />
      <line x1="0" x2={W} y1={BASE} y2={BASE} stroke="var(--border-strong)" />
      {past.map((v, i) => (
        <rect key={i} x={x(i - past.length) - W / span / 2} y={TOP} width={W / span} height={H} fill="transparent" {...bind(<TipContent title={formatMonthShort(shiftMonth(now, i - past.length))} amount={v} masked={masked} />)} />
      ))}
      {steps.slice(1).map((v, i) => (
        <rect key={`n${i}`} x={x((i + 1) * scale) - W / span / 2} y={TOP} width={W / span} height={H} fill="transparent" {...bind(<TipContent title={formatMonthShort(shiftMonth(now, i + 1))} amount={v} facts={['previsto']} masked={masked} />)} />
      ))}
      <circle cx={x(0)} cy={y(start)} r="7.5" fill="var(--text-primary)" />
      <text x={x(0) + (past.length > 1 ? -12 : 14)} y={y(start) - 16} textAnchor={past.length > 1 ? 'end' : 'start'} fontSize="15" fontWeight="600" fill="var(--text-primary)">
        {isDebt ? 'faltam' : 'hoje'}, {money(start)}
      </text>
      {reach !== null && reach > 0 && (
        <g>
          <rect x={endX - 3} y={y(goal) - 15} width="6" height="30" rx="3" fill={color} />
          <text x={endX + (ends ? 4 : 0)} y={y(goal) - 34} textAnchor={ends ? 'end' : 'middle'} fontSize="24" fontWeight="600" fill="var(--text-primary)" data-testid="path-end">
            {formatMonthShort(plan.end!)}
          </text>
          {!isSameDate && (
            <text x={ends ? endX - 92 : endX + 56} y={y(goal) - 34} textAnchor={ends ? 'end' : 'start'} fontSize="14" fill="var(--text-secondary)">
              entre {formatMonthShort(range!.early!)} e {formatMonthShort(range!.late!)}
            </text>
          )}
        </g>
      )}
      {!isDebt && before !== null && old && old !== plan.end && (
        <g>
          <line x1={x(0)} y1={y(start)} x2={x(before)} y2={y(goal)} stroke="var(--text-tertiary)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="0.1 9" />
          <line x1={x(before)} x2={x(before)} y1={y(goal) - 10} y2={y(goal) + 10} stroke="var(--text-tertiary)" strokeWidth="3" />
          {Math.abs(x(before) - endX) > 110 && <text x={x(before)} y={y(goal) - 22} textAnchor={x(before) > W - 70 ? 'end' : 'middle'} fontSize="14" fill="var(--text-secondary)">{formatMonthShort(old)}, antes</text>}
        </g>
      )}
      {!isDebt && (x(0) > 240 || y(start) - y(goal) > 60) && (
        <text x="0" y={y(goal) - 12} fontSize="15" fontWeight="600" fill="var(--text-primary)">{money(goal)}</text>
      )}
      {shown.map((e) => (
        <g key={`${e.month}${e.name}`} {...bind(<TipContent title={e.name} facts={[`acaba em ${formatMonthShort(e.month)}`]} note={`Cada mês volta a ter ${money(e.amount)}.`} masked={masked} />)}>
          <line x1={e.at} x2={e.at} y1={BASE} y2={BASE + 13} stroke="var(--semantic-income)" strokeWidth="2.5" />
          <text x={Math.max(70, e.at)} y={BASE + 34} textAnchor="middle" fontSize="14" fontWeight="600" fill="var(--text-primary)">{e.name.length > 16 ? `${e.name.slice(0, 15).trim()}…` : e.name} acaba</text>
          <text x={Math.max(70, e.at)} y={BASE + 54} textAnchor="middle" fontSize="14" fill="var(--text-secondary)">{money(e.amount)} livres</text>
        </g>
      ))}
    </svg>
  );
}
