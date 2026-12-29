import React from 'react';
import type { GoalPlan } from '../../domain/goals';
import { getGoalLabel } from '../../domain/stories/goals';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatMonthShort } from '../../utils/format';
import { SegmentedControl } from '../ui/MotionPrimitives';

export const LINK =
  'min-h-8 whitespace-nowrap text-[15px] underline decoration-[var(--border-strong)] decoration-dashed underline-offset-[5px] hover:decoration-[var(--text-primary)]';

/** The goals in their order, on one line of time. */
export function GoalList({
  plans, order, chosen, onOpen, onUp, onEdit, onRemove, onOrder, ...rest
}: {
  plans: readonly GoalPlan[];
  order: 'TOGETHER' | 'ONE_BY_ONE';
  chosen?: string;
  /** Shows a goal; without it the name is plain text. */
  onOpen?: (id: string) => void;
  onUp: (id: string) => void;
  onEdit: (id: string) => void;
  onRemove?: (id: string) => void;
  onOrder: (order: 'TOGETHER' | 'ONE_BY_ONE') => void;
  'data-ref'?: string;
}) {
  const { privacyMode: masked } = useFinance();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const last = Math.max(12, ...plans.map((p) => p.months ?? 0));
  return (
    <div {...rest}>
      <ul className="border-b border-[var(--border-subtle)]">
        {plans.map((p, i) => {
          const name = getGoalLabel(p.goal, money);
          const color = p.goal.kind === 'DEBT' ? 'var(--semantic-expense)' : 'var(--semantic-save)';
          const at = Math.min(100, ((p.months ?? 0) / last) * 100);
          return (
            <li
              key={p.goal.id}
              data-testid="goal-row"
              className="grid min-h-[46px] grid-cols-[minmax(0,250px)_minmax(0,1fr)_84px_200px] items-center gap-6 border-t border-[var(--border-subtle)]"
            >
              {onOpen ? (
                <button type="button" aria-pressed={chosen === p.goal.id} onClick={() => onOpen(p.goal.id)} className={cn('truncate text-left', chosen === p.goal.id ? 'font-semibold' : 'hover:underline')}>
                  {name}
                </button>
              ) : (
                <span className="truncate">{name}</span>
              )}
              <span aria-hidden className="relative h-4">
                <span className="absolute inset-x-0 top-[7px] h-0.5 bg-[var(--border-subtle)]" />
                {p.months !== null && (
                  <>
                    <span
                      className="absolute left-0 top-1.5 h-1 transition-[width] duration-500"
                      style={{ width: `${at}%`, background: `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 10px)` }}
                    />
                    <span className="absolute top-0 h-4 w-1 -translate-x-1/2 rounded-full transition-[left] duration-500" style={{ left: `${at}%`, background: color }} />
                  </>
                )}
              </span>
              <span className="font-semibold tabular-nums">{p.months === 0 ? 'pronto' : p.end ? formatMonthShort(p.end) : 'sem data'}</span>
              <span className="flex justify-end gap-4">
                {i > 0 && <button type="button" className={LINK} aria-label={`Subir ${name}`} onClick={() => onUp(p.goal.id)}>Subir</button>}
                <button type="button" className={LINK} aria-label={`Mudar ${name}`} onClick={() => onEdit(p.goal.id)}>Mudar</button>
                {onRemove && <button type="button" className={LINK} aria-label={`Tirar ${name}`} onClick={() => onRemove(p.goal.id)}>Tirar</button>}
              </span>
            </li>
          );
        })}
      </ul>
      {plans.filter((p) => p.goal.pace === 'FREE').length > 1 && (
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <span>A sobra do mês avança</span>
          <SegmentedControl
            layoutId="goal-order"
            value={order}
            onChange={onOrder}
            options={[
              { value: 'TOGETHER', label: 'todos juntos' },
              { value: 'ONE_BY_ONE', label: 'um de cada vez, nesta ordem' },
            ]}
          />
        </div>
      )}
    </div>
  );
}

export const moveUp = <T extends { id: string }>(list: readonly T[], id: string): T[] => {
  const at = list.findIndex((x) => x.id === id);
  const next = [...list];
  if (at > 0) [next[at - 1], next[at]] = [next[at], next[at - 1]];
  return next;
};
