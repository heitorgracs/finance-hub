import React from 'react';
import type { GoalPlan } from '../../domain/goals';
import { getWhenLong } from '../../domain/stories/goals';
import type { GoalDebt } from '../../domain/types';
import { formatBRL, formatMonthShort, shiftMonth } from '../../utils/format';

const WIDTH = 520;
const HEIGHT = 236;
const MAX_BARS = 120;

/** What a goal weighs on each month, before and after it is reached, against what fits. */
export function GoalFigure({ plan, debt, fits, now, masked }: { plan: GoalPlan; debt: GoalDebt | null; fits: number; now: string; masked: boolean }) {
  const money = (value: number) => formatBRL(value, { masked, decimals: 0 });
  const isBuy = plan.goal.kind === 'BUY';
  const reach = plan.months ?? 24;
  const later = isBuy ? plan.installment + plan.after : 0;
  const tail = debt ? plan.installmentsCut : isBuy ? plan.installments || (plan.after > 0 ? 12 : 0) : 0;
  const count = Math.min(MAX_BARS, Math.max(12, reach + tail));
  const room = Math.max(0, fits) + (debt?.installment ?? 0);
  const valueOf = (i: number): number => {
    if (debt) {
      if (i >= reach) return debt.installment;
      const owed = plan.steps[i] * (1 + debt.rate / 100);
      return Math.min(owed, owed - (plan.steps[i + 1] ?? 0));
    }
    if (i < reach) return Math.max(0, (plan.steps[i + 1] ?? plan.steps.at(-1)!) - (plan.steps[i] ?? 0));
    return (i < reach + plan.installments ? plan.installment : 0) + (isBuy ? plan.after : 0);
  };
  const values = Array.from({ length: count }, (_, i) => (plan.months === null && !debt && plan.monthly === 0 ? 0 : valueOf(i)));
  const top = Math.max(room, ...values, 1) * 1.16;
  const width = WIDTH / count;
  const y = (value: number) => HEIGHT - (value / top) * HEIGHT;
  const gap = Math.min(3, width * 0.2);
  const mark = reach * width;

  const note = debt
    ? `${reach} ${reach === 1 ? 'parcela' : 'parcelas'}${plan.interestCut > 1 ? `, ${money(plan.interestCut)} a menos de juros` : ''}. Hoje faltam ${money(plan.need)}.`
    : plan.need <= 0
      ? 'O que já existe cobre este destino.'
      : plan.months === null
        ? 'Hoje não sobra nada no mês para este destino.'
        : [
            `${money(plan.monthly)} por mês${plan.waits > 0 ? `, a partir de ${formatMonthShort(shiftMonth(now, plan.waits + 1))}` : ''} até lá.`,
            later > 0 && `Depois, ${money(later)}${plan.installments > 0 ? `, por ${plan.installments} meses` : ''}.`,
            later > Math.max(0, fits) + 1 && `São ${money(later - Math.max(0, fits))} acima do que cabe hoje.`,
            plan.interest > 1 && `Os juros somam ${money(plan.interest)}.`,
          ]
            .filter(Boolean)
            .join(' ');
  const title = plan.months === null ? 'ainda sem data' : plan.months === 0 ? 'já está pronto' : `${debt ? 'acaba em ' : ''}${getWhenLong(plan.end!)}`;

  return (
    <div>
      <p data-testid="goal-when" aria-live="polite" className="text-[32px] font-medium leading-tight tracking-[-0.03em]">
        {title}
      </p>
      <p className="mt-1.5 min-h-[72px] text-[15px] leading-relaxed text-[var(--text-secondary)]">{note}</p>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + 28}`} className="mt-3 w-full" role="img" aria-label={`${title}. ${note}`}>
        <defs>
          <pattern id="goal-over" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--semantic-expense)" strokeWidth="2.4" />
          </pattern>
        </defs>
        {values.map((value, i) => {
          if (value <= 0) return null;
          // While it is being saved, it is always money that fits: other goals may have ended by then
          const inside = !debt && i < reach ? value : Math.min(value, room);
          if (debt && i >= reach) {
            return <rect key={i} x={i * width + gap} y={y(value)} width={Math.max(1, width - gap * 2)} height={HEIGHT - y(value)} fill="none" stroke="var(--border-strong)" strokeDasharray="2 3" />;
          }
          return (
            <g key={i}>
              <rect
                x={i * width + gap / 2}
                y={y(inside)}
                width={width - gap}
                height={HEIGHT - y(inside)}
                fill={debt || i >= reach ? 'var(--semantic-expense)' : 'var(--semantic-save)'}
              />
              {value > inside + 1 && (
                <rect x={i * width + gap / 2} y={y(value)} width={width - gap} height={y(inside) - y(value)} fill="url(#goal-over)" stroke="var(--semantic-expense)" />
              )}
            </g>
          );
        })}
        <line x1="0" x2={WIDTH} y1={HEIGHT} y2={HEIGHT} stroke="var(--border-strong)" />
        <line x1="0" x2={WIDTH} y1={y(room)} y2={y(room)} stroke="var(--text-primary)" strokeDasharray="3 5" />
        <g fontSize="13" fill="var(--text-primary)">
          <text x={WIDTH} y={y(room) - 8} textAnchor="end" fontWeight="600" stroke="var(--bg-surface)" strokeWidth="6" strokeLinejoin="round" paintOrder="stroke">
            {debt ? (fits > 0 ? `parcela e o que cabe, ${money(room)}` : 'a parcela de hoje') : fits > 0 ? `cabem ${money(fits)} por mês` : 'hoje não sobra nada'}
          </text>
          <text x="0" y={HEIGHT + 21} fill="var(--text-secondary)">{formatMonthShort(shiftMonth(now, 1))}</text>
          {plan.months !== null && mark > 80 && mark < WIDTH - 80 && (
            <text x={mark} y={HEIGHT + 21} textAnchor="middle" fontWeight="600">{formatMonthShort(plan.end!)}</text>
          )}
          <text x={WIDTH} y={HEIGHT + 21} textAnchor="end" fill="var(--text-secondary)">
            {formatMonthShort(shiftMonth(now, count))}{reach + tail > MAX_BARS ? ', e continua' : ''}
          </text>
        </g>
      </svg>
    </div>
  );
}
