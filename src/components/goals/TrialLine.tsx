import React from 'react';
import type { Trial } from '../../domain/ahead';
import { getGoalTitle } from '../../domain/goals';
import { getShift } from '../../domain/stories/goals';
import { useFinance } from '../../store/FinanceContext';
import { formatMonthShort } from '../../utils/format';

/** What a choice does to the first goal, without saving anything. */
export function TrialLine({ trial: { before, after }, note, children, ...rest }: { trial: Trial; note: string; children?: React.ReactNode; 'data-ref'?: string }) {
  const { setActiveRoute } = useFinance();
  if (!before || !after) {
    return (
      <p className="mt-4 text-[15px] text-[var(--text-secondary)]" {...rest}>
        Com um destino, você vê aqui o quanto isso o adia.{' '}
        <button type="button" className="underline underline-offset-4 hover:text-[var(--text-primary)]" onClick={() => setActiveRoute('path')}>Criar um destino</button>
      </p>
    );
  }
  return (
    <div data-testid="trial-line" className="mt-4 flex min-h-10 flex-wrap items-center gap-x-6 gap-y-2" {...rest}>
      <p aria-live="polite" className="flex-1 text-lg">
        {getGoalTitle(after.goal)}{' '}
        {before.end !== after.end && before.end && <s className="text-[var(--text-tertiary)]">{formatMonthShort(before.end)}</s>}{' '}
        <b className="font-semibold">{after.end ? formatMonthShort(after.end) : 'sem data'}</b>
        <span className="ml-3 text-[15px] text-[var(--text-secondary)]">{before.end === after.end ? 'a mesma data' : `${getShift(before.months, after.months)}${note ? `, ${note}` : ''}`}</span>
      </p>
      {children}
    </div>
  );
}
