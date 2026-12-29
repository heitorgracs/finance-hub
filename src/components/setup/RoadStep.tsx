import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { shiftMonth } from '../../domain/calculations';
import { EASE_MONTHS } from '../../domain/goals';
import { todayIso } from '../../domain/localDate';
import { getCut, isTyped } from '../../domain/setupAnswers';
import { getMonthsLeft } from '../../domain/setupLeft';
import { getPaces } from '../../domain/setupRoad';
import { getGoalLabel } from '../../domain/stories/goals';
import type { Goal } from '../../domain/types';
import { cn, formatMonthShort } from '../../utils/format';
import { GoalEditor } from '../goals/GoalEditor';
import { Button } from '../ui/DataTableControls';
import { Amount, EXPENSE, Label, SplitFigure } from './bands';
import { StepTitle, isUnnamed, useMoney, type StepProps } from './parts';
import { Timeline } from './Timeline';

/** What the first steps have around each step: the top of the app, the steps and the buttons. */
const CHROME = 238;
/** Until the purchases stop falling, each month is worth seeing. */
const FIRST = Array.from({ length: EASE_MONTHS }, (_, i) => i);
const percent = (cut: number) => `${Math.round(cut * 100)}%`;

/** When the goal arrives, spending a little less each month. */
export function RoadStep({ state, answers, change, month, preview }: StepProps) {
  const money = useMoney();
  const today = todayIso();
  const [editing, setEditing] = useState<Goal | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const { room, plans, left, choices } = preview;
  // The figure takes all the room that the texts, the choice and the months leave
  const page = useRef<HTMLDivElement>(null);
  const figure = useRef<HTMLDivElement>(null);
  const [others, setOthers] = useState(400);
  useLayoutEffect(() => {
    const measure = () => setOthers(page.current!.offsetHeight - figure.current!.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(page.current!);
    return () => watch.disconnect();
  }, []);
  const { goals, order } = answers;
  const goal = goals[0];
  const cut = getCut(state, answers);
  const paces = useMemo(() => getPaces(preview, { goals, order }), [preview.room, preview.state, goals, order]);
  const on = paces.find((p) => p.cut === cut) ?? paces[0];
  const usual = paces[0];
  const nameOf = (months: number) => formatMonthShort(shiftMonth(today.slice(0, 7), months));

  // The extra receipts only make a second date: they may not come again
  const incomes = choices.path?.incomes;
  const later = useMemo(() => {
    if (!goal || isTyped(state)) return null;
    const { average, isPartial } = getMonthsLeft(month, room.income, (incomes ?? []).flatMap((i) => i.keys), answers.outside);
    const extra = average.income - room.income;
    return isPartial || extra < 1 ? null : getPaces(preview, { goals, order }, extra).find((p) => p.cut === on.cut)!.months;
  }, [month, preview.room, preview.state, incomes, answers.outside, goals, order, on.cut]);

  const isDone = on.months === 0;
  const arrives = goal && on.months !== null && !isDone;
  // The months of the fall, and the one that arrives; a year when there is no goal
  const lastStop = arrives ? on.months! - 1 : goal ? EASE_MONTHS - 1 : on.sums.length - 1;
  const stops = [...new Set([...FIRST, lastStop])].filter((i) => i <= lastStop && i < on.sums.length);
  const at = picked !== null && stops.includes(picked) ? picked : Math.min(EASE_MONTHS - 1, Math.max(0, stops.length - 1));
  const buys = on.spending[at] ?? room.dayToDay;
  const saved = room.dayToDay - buys;
  /** What each goal receives in that month. */
  const parts = on.plans.map(({ goal: g, steps }) => ({ goal: g, value: Math.max(0, g.kind === 'DEBT' ? (steps[at] ?? 0) - (steps[at + 1] ?? 0) : (steps[at + 1] ?? 0) - (steps[at] ?? 0)) }));
  const rows = [
    { id: 'bills', name: 'Contas fixas', note: 'Como hoje', value: room.bills, color: EXPENSE },
    ...(room.dayToDay > 0 ? [{ id: 'buys', name: 'Compras', note: saved > 0.5 ? `${money(saved)} a menos que hoje` : 'Como hoje', value: buys, color: 'var(--semantic-expense-light)' }] : []),
    ...(goal && room.investing > 0 ? [{ id: 'invest', name: 'Investimentos', note: 'O valor que você fixou por mês', value: room.investing, color: 'var(--semantic-invest)' }] : []),
    ...parts.map(({ goal: g, value }, i) => {
      const plan = on.plans[i];
      const when = plan.months === null ? 'ainda sem data' : `em ${nameOf(plan.months)}`;
      // The name of what is put aside already says how much
      const note = plan.months === 0 ? 'Já está pronto' : g.kind === 'SAVE' ? when[0].toUpperCase() + when.slice(1) : `${money(plan.target)}, ${when}`;
      return { id: g.id, name: isUnnamed(g) ? 'Seu destino' : getGoalLabel(g, money), note, value, color: 'var(--semantic-save)' };
    }),
  ];
  const isMoving = on.sums.some((v, i) => v > (on.sums[i - 1] ?? 0) + 0.005);
  const canWait = left <= -1 && plans.some((p) => p.goal.pace !== 'FREE' && !p.goal.isFirm);
  const lacks = -(room.free + (goal ? 0 : room.investing));

  const title = goal
    ? isDone ? 'Você já chegou.' : arrives ? <span>Você chega em <b className="font-medium">{nameOf(on.months!)}</b>.</span> : 'Ainda não há uma data.'
    : <span>Em um ano, você teria <b className="font-medium">{money(on.sums.at(-1) ?? 0)}</b>.</span>;
  const lead = isDone
    ? 'O que você já guardou paga este destino.'
    : lacks > 0 && !isMoving
      ? `Hoje faltam ${money(lacks)} por mês. As compras precisam cair mais do que isso para começar a sobrar.`
      : on.cut === 0
        ? 'Gastando como hoje, só com a sua renda.'
        : goal
          ? `Gastando um pouco menos a cada mês. ${usual.months === null ? 'Como hoje, não haveria data' : usual.months === on.months ? 'Gastando como hoje, a data seria a mesma' : `Como hoje, seria em ${nameOf(usual.months)}`}.`
          : `Gastando um pouco menos a cada mês. Como hoje, seriam ${money(usual.sums.at(-1) ?? 0)}.`;

  /** The choice comes before what it changes: the figure, and then the months. */
  const choice = room.dayToDay > 0 && !isDone && (
    <div role="group" aria-label="Quanto gastar" className="mt-4 [@media(min-height:840px)]:mt-7">
      <p className="text-[14px] text-[var(--text-secondary)]">Quanto gastar em compras</p>
      <div className="mt-2 grid grid-cols-4 gap-4">
        {paces.map((p) => {
          const isOn = p === on;
          return (
            <button key={p.cut} type="button" data-testid={`setup-pace-${Math.round(p.cut * 100)}`} aria-pressed={isOn} onClick={() => change({ cut: p.cut })}
              className={cn('border-t-[3px] pt-2 text-left transition-colors duration-300', !isOn && 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}
              style={{ borderColor: isOn ? 'var(--semantic-expense-light)' : 'var(--border-default)' }}>
              <span className="block text-[18px] tracking-[-0.01em]">{p.cut === 0 ? 'Como hoje' : `${percent(p.cut)} a menos`}</span>
              <span className="block truncate text-[13px] text-[var(--text-secondary)]">
                {goal ? (p.months === null ? 'Sem data' : `${p.cut > 0 ? 'Em' : 'Chega em'} ${nameOf(p.months)}`) : `${money(p.sums.at(-1) ?? 0)}${p.cut > 0 ? '' : ' em um ano'}`}
                {p.cut > 0 && `, começando com ${money(room.dayToDay - (p.spending[0] ?? room.dayToDay))} a menos`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div ref={page} data-ref="GER-18.i">
      <StepTitle isWide title={<span data-testid="setup-road">{title}</span>} lead={later !== null && !isDone && (on.months === null || later < on.months) ? <>{lead} <span data-testid="setup-road-extra">Se as entradas extras continuarem, você chega em {nameOf(later)}.</span></> : lead} />
      {choice}
      <div ref={figure} className="mt-7 [@media(min-height:840px)]:mt-9">
        <SplitFigure
          isFull
          className=""
          around={CHROME + others}
          start={room.income}
          lines={rows}
          renderRow={(id) => {
            const row = rows.find((r) => r.id === id)!;
            const own = goals.find((g) => g.id === id);
            return (
              <span data-testid={own ? 'setup-road-goal' : `setup-road-${id}`} className="flex h-full min-w-0 flex-1 items-center gap-5">
                <Label name={row.name} note={row.note} />
                <Amount>{money(row.value)}</Amount>
                {own ? (
                  <button type="button" data-testid="setup-goal-edit" aria-label={`Detalhes de ${row.name}`} onClick={() => setEditing(own)} className="-ml-2 flex h-full max-h-10 w-10 shrink-0 items-center justify-center text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]">
                    <Pencil className="h-4 w-4" />
                  </button>
                ) : <span aria-hidden className="-ml-2 w-10 shrink-0" />}
              </span>
            );
          }}
          end={{ left: goal ? 'Continua livre.' : 'Sem destino por enquanto.', short: 'O mês não fecha só com a sua renda.', testId: 'setup-road-left' }}
          aside={
            <>
              <span className="text-[15px] text-[var(--text-secondary)]">Sua renda em {nameOf(at + 1)}</span>
              <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(room.income)}</span>
            </>
          }
        />
      </div>
      {stops.length > 1 && (
        <Timeline
          title={goal ? 'Quanto você já terá juntado' : 'Quanto terá sobrado'}
          hasJump={stops.length > 1 && stops.at(-1)! - stops.at(-2)! > 1}
          label="Quanto já foi juntado"
          testId="setup-road-month"
          value={String(at)}
          onChange={(id) => setPicked(Number(id))}
          items={stops.map((i) => ({ id: String(i), name: `${nameOf(i + 1)}${arrives && i === on.months! - 1 ? ', você chega' : ''}`, note: money(on.sums[i]) }))}
        />
      )}
      <div className="mt-1 flex min-h-9 flex-wrap empty:hidden items-center gap-x-8 text-[15px] text-[var(--text-secondary)]">
        {goal && room.investing > 0 && (
          <p data-testid="setup-road-investing">
            {money(room.investing)} por mês continuam indo para investimentos.{' '}
            <button type="button" className="underline decoration-dashed underline-offset-4 transition-colors hover:text-[var(--text-primary)]" onClick={() => change({ investing: 0 })}>Usar no destino</button>
          </p>
        )}
        {canWait && (
          <Button onClick={() => change({ goals: goals.map((g) => (g.isFirm ? g : { ...g, pace: 'FREE', by: undefined, monthly: undefined })) })}>Deixar as datas esperarem</Button>
        )}
      </div>
      {editing && (
        <GoalEditor
          goal={editing}
          path={{ goals, order, ease: choices.path?.ease }}
          room={room}
          cofrinhos={preview.state.cofrinhos ?? []}
          debts={preview.state.debts}
          onClose={() => setEditing(null)}
          onRemove={() => { change({ goals: goals.filter((g) => g.id !== editing.id) }); setEditing(null); }}
          onSave={(next) => { change({ goals: goals.map((g) => (g.id === next.id ? next : g)) }); setEditing(null); }}
        />
      )}
    </div>
  );
}
