import React, { useDeferredValue, useLayoutEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { applyTransfers, getSetupData } from '../../domain/setup';
import { getSetupTransfers, getTransferChoices, withOwner } from '../../domain/setupTransfers';
import { getSetupMonth, getSetupPreview, getDraftStep, readDraft, type SetupAnswers } from '../../domain/setupAnswers';
import { getFirstRoute } from '../../domain/goals';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { LINK } from '../goals/GoalList';
import { BankStep, getTakenNames } from './BankStep';
import { BillsStep } from './BillsStep';
import { GoalStep } from './GoalStep';
import { IncomeStep } from './IncomeStep';
import { LeftStep } from './LeftStep';
import { ReviewStep } from './ReviewStep';
import { StyleStep } from './StyleStep';
import { RoadStep } from './RoadStep';
import { STEPS, type StepProps } from './parts';

const SCREENS: React.ComponentType<StepProps>[] = [BankStep, GoalStep, IncomeStep, BillsStep, LeftStep, RoadStep, StyleStep, ReviewStep];
const LAST = STEPS.length - 1;

/** The first steps: everything the app could guess, to agree with or change. Saved only at the end. */
export function SetupFlow() {
  const { state, saveSetupDraft, confirmSetup, setActiveRoute } = useFinance();
  const { bind, hide } = useHoverTip();
  // Keeping the draft changes the state, but nothing that these numbers come from
  const saved = useMemo(() => state, [state.transactions, state.accounts, state.cofrinhos, state.recurrences, state.tags, state.buckets, state.preferences, state.path, state.debts, state.connections]);
  const isReview = state.setup === 'REVIEW';
  const [step, setStep] = useState(() => getDraftStep(state.setupDraft).step);
  const [seen, setSeen] = useState(() => getDraftStep(state.setupDraft).seen);
  const [answers, setAnswers] = useState<SetupAnswers>(() => readDraft(state, state.setupDraft));
  const [isSaving, setSaving] = useState(false);
  // In braces: newer browsers return a promise, which React would take for a cleanup
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  const { userName, own } = answers;
  const owner = useDeferredValue(useMemo(() => ({ userName, own }), [userName, own]));
  const transfers = useMemo(() => getSetupTransfers(saved, owner.userName, owner.own), [saved, owner]);
  const base = useMemo(() => {
    const choices = getTransferChoices(transfers);
    return choices.length > 0 ? applyTransfers(saved, choices) : saved;
  }, [saved, transfers]);
  const data = useMemo(() => getSetupData(base), [base]);

  const { cofrinhos, incomes, picked, moved, newTags, bucketOf, kinds, names, added, habits } = answers;
  const slow = useDeferredValue(useMemo(() => answers, [cofrinhos, incomes, picked, moved, newTags, bucketOf, kinds, names, added, habits]));
  const month = useMemo(() => getSetupMonth(base, data, slow), [base, data, slow]);
  const preview = useMemo(() => getSetupPreview(base, data, answers, month), [base, data, answers, month]);

  const isValid = getTakenNames({ state: base, answers }).size === 0;
  const change = (patch: Partial<SetupAnswers>) => setAnswers((prev) => ({ ...prev, ...patch }));
  const toDraft = (at: number, reached: number) => ({ step: at, seen: reached, answers: JSON.parse(JSON.stringify(answers)) as Record<string, unknown> });
  const goTo = (next: number) => {
    if (!isValid) return;
    hide();
    const reached = Math.max(seen, next);
    setSeen(reached);
    setStep(next);
    saveSetupDraft(toDraft(next, reached));
  };
  const leave = () => {
    saveSetupDraft(isReview ? null : toDraft(step, seen), isReview ? 'DONE' : 'LATER');
    // Without data, Contas is where whoever has no bank writes the first account
    setActiveRoute(state.accounts.length + state.transactions.length > 0 ? 'home' : 'accounts');
  };
  const finish = async () => {
    setSaving(true);
    // From the last answers, never from a calculation still on its way
    const last = getTransferChoices(getSetupTransfers(saved, answers.userName, answers.own));
    const now = applyTransfers(saved, last);
    const read = getSetupData(now);
    const { choices } = getSetupPreview(now, read, answers, getSetupMonth(now, read, answers));
    const isDone = await confirmSetup(withOwner(choices, last, answers.userName));
    if (isDone) setActiveRoute(answers.style?.firstRoute ?? getFirstRoute(state));
    else setSaving(false);
  };
  const Screen = SCREENS[step];

  return (
    <section data-testid="setup" data-ref="GER-18" className="-mb-4 flex min-h-[calc(100vh-84px)] flex-col">
      <nav aria-label="Etapas" data-ref="GER-18.a" className="flex min-h-10 items-center gap-6">
        <ol className="flex gap-1.5">
          {STEPS.map((name, i) => (
            <li key={name}>
              <button
                type="button"
                aria-label={name}
                aria-current={i === step ? 'step' : undefined}
                disabled={i > seen}
                onClick={() => goTo(i)}
                className="group flex h-8 w-9 items-center"
                {...bind(<TipContent title={name} />)}
              >
                <span className={cn('h-1 w-full rounded-full transition-colors', i === step ? 'bg-[var(--text-primary)]' : i <= seen ? 'bg-[var(--text-tertiary)] group-hover:bg-[var(--text-secondary)]' : 'bg-[var(--border-default)]')} />
              </button>
            </li>
          ))}
        </ol>
        <span className="text-[15px] text-[var(--text-secondary)]">{STEPS[step]}</span>
        <button type="button" data-testid="setup-later" onClick={leave} className={cn(LINK, 'ml-auto')}>
          {isReview ? 'Sair sem gravar' : 'Usar o app agora'}
        </button>
      </nav>
      <div className="flex-1 pb-6 pt-4">
        <Screen state={base} data={data} answers={answers} change={change} month={month} preview={preview} transfers={transfers} goTo={goTo} />
      </div>
      {/* Always at the foot of the window, in the same place in every step, however long the list above */}
      <div data-ref="GER-18.k" data-testid="setup-actions" className="sticky bottom-0 z-20 flex items-center justify-end gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-4">
        {step > 0 && <Button variant="secondary" className="min-w-[112px]" data-testid="setup-back" onClick={() => goTo(step - 1)}>Voltar</Button>}
        {step < LAST ? (
          <Button variant="primary" className="min-w-[148px]" disabled={!isValid} data-testid="setup-next" rightIcon={<ArrowRight className="h-4 w-4" />} onClick={() => goTo(step + 1)}>Continuar</Button>
        ) : (
          <Button variant="primary" className="min-w-[148px]" loading={isSaving} data-testid="setup-confirm" onClick={() => void finish()}>Começar</Button>
        )}
      </div>
    </section>
  );
}
