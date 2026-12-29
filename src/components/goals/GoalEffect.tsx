import React, { useMemo, useState } from 'react';
import { getGoalTitle, getMonthRoom, getPath, getPathView, makeAgreement, withAgreement, type MonthRoom } from '../../domain/goals';
import { todayIso } from '../../domain/localDate';
import { getMonthName } from '../../domain/narrative';
import { getShift } from '../../domain/stories/goals';
import type { MonthAgreement } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatMonthShort, shiftMonth } from '../../utils/format';
import { Button } from '../ui/DataTableControls';

/** What a change being tried does to the first goal, and the way to take it to the next month. */
export function GoalEffect({ trying, cuts, onDone, ...rest }: {
  trying: MonthRoom;
  /** Bills that would stop; absent keeps the ones already agreed. */
  cuts?: MonthAgreement['cuts'];
  onDone: () => void;
  'data-ref'?: string;
}) {
  const { state, privacyMode: masked, savePath, setActiveRoute } = useFinance();
  const [isSaving, setSaving] = useState(false);
  const today = todayIso();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const before = useMemo(() => getPathView(state, today, 0, getMonthRoom(state, today)), [state, today]);
  const after = useMemo(() => getPathView(state, today, 0, trying), [state, today, trying]);
  const freed = trying.free - before.room.free;
  const [plan] = after.plans;
  const [old] = before.plans;
  const next = shiftMonth(today.slice(0, 7), 1);
  const save = async () => {
    setSaving(true);
    const path = getPath(state);
    const saved = await savePath(withAgreement(path, makeAgreement(path, next, trying, after.plans, cuts)), `Combinado para ${getMonthName(next)}`);
    setSaving(false);
    if (saved) onDone();
  };
  const change = Math.abs(freed) < 1 ? 'o mesmo gasto por mês' : `${money(Math.abs(freed))} ${freed > 0 ? 'a menos' : 'a mais'} por mês`;
  return (
    <div
      data-testid="goal-effect"
      className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-3 shadow-[var(--shadow-elevated)]"
      {...rest}
    >
      <p aria-live="polite" className="flex-1 text-lg">
        {plan ? (
          <>
            {getGoalTitle(plan.goal)}{' '}
            {old.end !== plan.end && old.end && <s className="text-[var(--text-tertiary)]">{formatMonthShort(old.end)}</s>}{' '}
            <b className="font-semibold">{plan.end ? formatMonthShort(plan.end) : 'sem data'}</b>
            <span className="ml-3 text-[15px] text-[var(--text-secondary)]">{[getShift(old.months, plan.months), change].filter(Boolean).join(', ')}</span>
          </>
        ) : (
          <b className="font-semibold">{change[0].toUpperCase() + change.slice(1)}</b>
        )}
      </p>
      <Button variant="ghost" onClick={onDone}>Desfazer</Button>
      {plan ? (
        <Button variant="primary" loading={isSaving} data-testid="effect-save" onClick={() => void save()}>Levar para {getMonthName(next)}</Button>
      ) : (
        <Button variant="primary" onClick={() => setActiveRoute('path')}>Criar um destino</Button>
      )}
    </div>
  );
}
