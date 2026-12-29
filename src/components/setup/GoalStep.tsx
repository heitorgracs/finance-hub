import React, { useState } from 'react';
import type { Goal } from '../../domain/types';
import { GoalEditor } from '../goals/GoalEditor';
import { GoalList, moveUp } from '../goals/GoalList';
import { GoalFigure } from './GoalFigure';
import { StepTitle, type StepProps } from './parts';

/** Where to go, before any number is read. The date comes later, when it is known what is left. */
export function GoalStep(props: StepProps) {
  return <div data-ref="GER-18.g">{props.answers.goals.length > 1 ? <ManyGoals {...props} /> : <GoalFigure {...props} />}</div>;
}

/** Who already has more than one keeps them all, in order. */
function ManyGoals({ state, answers, change, preview }: StepProps) {
  const [open, setOpen] = useState<Goal | null>(null);
  const { goals, order } = answers;
  const remove = (id: string) => change({ goals: goals.filter((g) => g.id !== id) });
  return (
    <>
      <StepTitle title="Aonde você quer chegar?" lead="Os seus destinos, por importância. As datas mudam conforme os próximos passos." />
      <div className="mt-6">
        <GoalList plans={preview.plans} order={order} onUp={(id) => change({ goals: moveUp(goals, id) })} onEdit={(id) => setOpen(goals.find((g) => g.id === id)!)} onRemove={remove} onOrder={(next) => change({ order: next })} />
      </div>
      {open && (
        <GoalEditor
          goal={open}
          path={{ goals, order, ease: preview.choices.path?.ease }}
          room={preview.room}
          cofrinhos={state.cofrinhos ?? []}
          debts={state.debts}
          onClose={() => setOpen(null)}
          onRemove={() => { remove(open.id); setOpen(null); }}
          onSave={(goal) => { change({ goals: goals.map((g) => (g.id === goal.id ? goal : g)) }); setOpen(null); }}
        />
      )}
    </>
  );
}
