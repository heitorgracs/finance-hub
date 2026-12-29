import React, { useDeferredValue, useLayoutEffect, useMemo, useState } from 'react';
import { applyTransfers, getSetupData } from '../../domain/setup';
import { getFirstAnswers, getSetupMonth, getSetupPreview, type SetupAnswers } from '../../domain/setupAnswers';
import { getSetupTransfers, getTransferChoices } from '../../domain/setupTransfers';
import { useFinance } from '../../store/FinanceContext';
import { Button } from '../ui/DataTableControls';
import { DayFigure } from './DayFigure';

/** The tags of the day to day, to look over whenever wanted: nothing in the app waits for them. */
export function DayTags({ onClose }: { onClose: () => void }) {
  const { state, confirmSetup } = useFinance();
  const [answers, setAnswers] = useState<SetupAnswers>(() => getFirstAnswers(state));
  const [isSaving, setSaving] = useState(false);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const { own } = answers;
  const transfers = useMemo(() => getSetupTransfers(state, undefined, own), [state, own]);
  const moved = useMemo(() => getTransferChoices(transfers), [transfers]);
  const base = useMemo(() => (moved.length > 0 ? applyTransfers(state, moved) : state), [state, moved]);
  const data = useMemo(() => getSetupData(base), [base]);
  const slow = useDeferredValue(answers);
  const month = useMemo(() => getSetupMonth(base, data, slow), [base, data, slow]);
  const preview = useMemo(() => getSetupPreview(base, data, slow, month), [base, data, slow, month]);

  const save = async () => {
    setSaving(true);
    const { newTags, tags, moves } = getSetupMonth(base, data, answers).choices;
    const isDone = await confirmSetup({ onlyTags: true, newTags, tags, moves, ...(moved.length > 0 ? { transfers: moved } : {}) });
    setSaving(false);
    if (isDone) onClose();
  };
  return (
    <section data-testid="day-tags" data-ref="GER-18.d" className="-mb-4 flex min-h-[calc(100vh-84px)] flex-col">
      <div className="flex-1 pb-6 pt-4">
        <DayFigure state={base} data={data} answers={answers} change={(patch) => setAnswers((prev) => ({ ...prev, ...patch }))} month={month} preview={preview} transfers={transfers} />
      </div>
      <div className="sticky bottom-0 z-20 flex items-center justify-end gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-4">
        <Button variant="secondary" className="min-w-[112px]" onClick={onClose}>Cancelar</Button>
        <Button variant="primary" className="min-w-[148px]" loading={isSaving} data-testid="day-tags-save" onClick={() => void save()}>Gravar tags</Button>
      </div>
    </section>
  );
}
