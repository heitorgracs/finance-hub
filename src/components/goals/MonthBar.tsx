import React from 'react';
import type { GoalPlan, MonthRoom } from '../../domain/goals';
import { getGoalTitle } from '../../domain/goals';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

/** Where a usual month goes, up to its income. What passes the income goes beyond the mark. */
export function MonthBar({ room, plans, left, ...rest }: { room: MonthRoom; plans: readonly GoalPlan[]; left: number; 'data-ref'?: string }) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const parts = [
    { name: 'Contas fixas', value: room.bills, color: 'var(--semantic-expense)', opacity: 1 },
    { name: 'Dia a dia', value: room.dayToDay, color: 'var(--semantic-expense)', opacity: 0.62 },
    { name: 'Investir', value: room.investing, color: 'var(--semantic-invest)', opacity: 1 },
    ...plans.map((p, i) => ({
      name: p.goal.kind === 'DEBT' ? `${getGoalTitle(p.goal)}, a mais` : getGoalTitle(p.goal),
      value: p.now,
      color: p.goal.kind === 'DEBT' ? 'var(--semantic-expense-light)' : 'var(--semantic-save)',
      opacity: Math.max(0.4, 1 - i * 0.22),
    })),
    { name: 'Livre', value: Math.max(0, left), color: 'var(--semantic-income)', opacity: 0.35 },
  ].filter((p) => p.value >= 1);
  const used = parts.reduce((sum, p) => sum + p.value, 0);
  const total = Math.max(used, room.income, 1);
  const isOver = left <= -1 && room.income > 0;
  return (
    <div className="relative pt-7" {...rest}>
      <div className="flex gap-[3px]">
        {parts.map((p) => (
          <div key={p.name} className="min-w-0 transition-[width] duration-500" style={{ width: `${(p.value / total) * 100}%` }}>
            <div
              tabIndex={0}
              className="h-16 rounded-[4px]"
              style={{ background: p.color, opacity: p.opacity }}
              {...bind(<TipContent title={p.name} amount={p.value} facts={[`${Math.round((p.value / total) * 100)}% do mês`]} masked={masked} />)}
            />
            {p.value / total > 0.085 && (
              <p className="mt-2 pr-2 text-[15px] leading-snug">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block truncate text-[13px] tabular-nums text-[var(--text-secondary)]">{formatBRL(p.value, { masked, decimals: 0 })}</span>
              </p>
            )}
          </div>
        ))}
      </div>
      {isOver && (
        <div className="pointer-events-none absolute top-0 h-[96px] border-r-2 border-[var(--text-primary)] pr-2 text-[13px]" style={{ right: `${100 - (room.income / total) * 100}%` }}>
          entram {formatBRL(room.income, { masked, decimals: 0 })}
        </div>
      )}
    </div>
  );
}
