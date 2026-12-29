import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GoalEditor } from '../components/goals/GoalEditor';
import { GoalList, LINK, moveUp } from '../components/goals/GoalList';
import { LimitPicker } from '../components/goals/LimitPicker';
import { MonthBar } from '../components/goals/MonthBar';
import { NewGoal } from '../components/goals/NewGoal';
import { PathChart } from '../components/path/PathChart';
import { Button } from '../components/ui/DataTableControls';
import { Modal, SegmentedControl } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';
import { adjustRoom, getGoalPast, getGoalTitle, getEasedSpending, getMonthRoom, getPath, getPathView, getRoomEvents, withAgreement } from '../domain/goals';
import { todayIso } from '../domain/localDate';
import { getMonthName } from '../domain/narrative';
import { getPathHeadline, getShift } from '../domain/stories/goals';
import type { Goal } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { formatBRL, shiftMonth } from '../utils/format';

const PAST = 8;
const NO_LIMITS: Record<string, number> = {};

const Head = (props: Omit<React.ComponentProps<typeof PageHeader>, 'code' | 'title'>) => <PageHeader code="CAM" title="Caminho" {...props} />;

export function PathPage() {
  const { state, savePath, setActiveRoute, privacyMode: masked } = useFinance();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const today = todayIso();
  const now = today.slice(0, 7);
  const path = getPath(state);
  const room = useMemo(() => getMonthRoom(state, today), [state, today]);
  const events = useMemo(() => getRoomEvents(state, today), [state, today]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [tried, setTried] = useState(NO_LIMITS);
  const [open, setOpen] = useState<Goal | null>(null);
  const [isAdding, setAdding] = useState(false);
  const [isSaving, setSaving] = useState(false);

  const habits = useMemo(() => room.habits.filter((h) => h.tagId !== null).slice(0, 3), [room]);
  const trying = useMemo(
    () => adjustRoom(room, { limits: { ...Object.fromEntries(room.habits.filter((h) => h.tagId !== null).map((h) => [h.tagId!, h.limit])), ...tried } }),
    [room, tried]
  );
  const before = useMemo(() => getPathView(state, today, 0, room), [state, today, room]);
  const view = useMemo(() => (tried === NO_LIMITS ? before : getPathView(state, today, 0, trying)), [state, today, before, trying, tried]);
  const index = Math.max(0, view.plans.findIndex((p) => p.goal.id === chosen));
  const plan = view.plans[index];
  const past = useMemo(() => (plan ? getGoalPast(state, plan, PAST, today) : []), [state, plan?.goal, plan?.have, today]);

  // The answer appears at the bottom of the window: what is being changed moves out of its way
  const rows = useRef<HTMLElement>(null);
  const isTrying = tried !== NO_LIMITS;
  useEffect(() => {
    if (isTrying) rows.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [isTrying]);

  const editor = open && (
    <GoalEditor
      goal={open}
      path={path}
      room={room}
      cofrinhos={state.cofrinhos ?? []}
      debts={state.debts}
      onClose={() => setOpen(null)}
      onRemove={() => void savePath({ ...path, goals: path.goals.filter((g) => g.id !== open.id) }, 'Destino retirado').then((ok) => ok && setOpen(null))}
      onSave={async (goal) => {
        const goals = path.goals.some((g) => g.id === goal.id) ? path.goals.map((g) => (g.id === goal.id ? goal : g)) : [...path.goals, goal];
        if (!(await savePath({ ...path, goals }, 'Destino gravado'))) return;
        setChosen(goal.id);
        setOpen(null);
      }}
    />
  );
  const start = (goal: Goal) => {
    setAdding(false);
    setOpen(goal);
  };
  const newGoal = <NewGoal goals={path.goals} room={room} cofrinhos={state.cofrinhos ?? []} debts={state.debts} onNew={start} />;

  if (!plan) {
    return (
      <div className="space-y-7">
        <Head headline={'O caminho começa\ncom um destino.'} detail="Escolha o que vem pela frente. O app mostra quando chega e o que muda a data." />
        <div data-ref="CAM-07">{newGoal}</div>
        {editor}
      </div>
    );
  }

  const isDebt = plan.goal.kind === 'DEBT';
  const cost = room.bills;
  const covers = plan.goal.kind === 'SAVE' && cost > 0 ? plan.have / cost : null;
  const isChanged = Object.keys(tried).length > 0;
  const old = before.plans[index];
  const shift = isChanged ? getShift(old.months, plan.months) : null;
  const nextMonth = shiftMonth(now, 1);

  const detail =
    plan.months === 0
      ? undefined
      : isDebt
        ? plan.installmentsCut > 0
          ? `Com ${money(plan.monthly)} a mais por mês, ${plan.installmentsCut} parcelas deixam de existir.`
          : 'Pagar mais do que a parcela faz a dívida acabar antes.'
        : covers !== null
          ? `Hoje você tem ${covers.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses das suas contas fixas. O destino são ${(plan.target / cost).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}.`
          : plan.monthly > 0
            ? `Você guarda ${money(plan.monthly)} por mês${plan.waits > 0 ? `, a partir de ${getMonthName(shiftMonth(now, plan.waits + 1))}` : ''} até lá.`
            : 'Hoje não sobra dinheiro no mês para este destino.';

  const save = async () => {
    setSaving(true);
    const limits = trying.habits.filter((h) => h.tagId !== null && Math.abs(h.limit - h.average) >= 1).map((h) => ({ tagId: h.tagId!, was: h.average, limit: h.limit }));
    const saved = await savePath(
      withAgreement(path, { month: nextMonth, limits, goals: view.plans.map((p) => ({ goalId: p.goal.id, amount: p.now, end: p.end })) }),
      `Combinado para ${getMonthName(nextMonth)}`
    );
    setSaving(false);
    if (saved) setTried(NO_LIMITS);
  };

  return (
    <div className="space-y-7">
      <Head
        headline={getPathHeadline(plan, plan.end, plan.months, money)}
        detail={detail}
        aside={
          view.plans.length > 1 && view.plans.length < 5 ? (
            <SegmentedControl layoutId="path-goal" value={plan.goal.id} onChange={setChosen} options={view.plans.map((p) => ({ value: p.goal.id, label: getGoalTitle(p.goal) }))} />
          ) : undefined
        }
      />
      <PathChart
        key={plan.goal.id}
        plan={plan}
        past={past}
        range={view.range.get(plan.goal.id)}
        events={events}
        monthCost={covers !== null ? cost : null}
        before={isChanged ? old.months : null}
        now={now}
      />

      {habits.length > 0 && (
        <section ref={rows} data-ref="CAM-04" className="scroll-mb-28 scroll-mt-20">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-lg font-medium">O que move a data</h2>
            <span className="text-sm text-[var(--text-secondary)]">quanto cada um pode levar por mês</span>
          </div>
          <ul className="border-b border-[var(--border-subtle)]">
            {habits.map((h) => {
              return (
                <li key={h.tagId} data-testid="path-habit" className="grid min-h-[46px] grid-cols-[210px_auto_minmax(0,1fr)] items-center gap-6 border-t border-[var(--border-subtle)]">
                  <span className="truncate">{h.name}</span>
                  <LimitPicker label={`${h.name} por mês`} value={tried[h.tagId!] ?? h.limit} average={h.average} onChange={(v) => setTried((prev) => ({ ...prev, [h.tagId!]: v }))} />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section data-ref="CAM-05">
        <h2 className="text-lg font-medium">Um mês comum, do que entra ao que fica</h2>
        <MonthBar room={trying} plans={view.plans} left={view.left} />
        {view.left <= -1 && <p className="mt-3 text-[15px] text-[var(--semantic-warning)]">O mês passa {money(-view.left)} do que entra.</p>}
        {path.ease && path.ease.cut > 0 && (
          <p data-ref="CAM-09" data-testid="path-ease" className="mt-3 text-[15px] text-[var(--text-secondary)]">
            As datas contam com compras que caem aos poucos, até {Math.round(path.ease.cut * 100)}% a menos. Em {getMonthName(nextMonth)}, até {money(getEasedSpending(path.ease, nextMonth))}.{' '}
            <button type="button" className={LINK} onClick={() => void savePath({ ...path, ease: undefined }, 'As datas contam com o gasto de hoje')}>Gastar como hoje</button>
          </p>
        )}
      </section>

      <section data-ref="CAM-06">
        <div className="mb-2 flex items-baseline justify-between gap-6">
          <h2 className="text-lg font-medium">Todos os destinos</h2>
          <button type="button" className={LINK} data-testid="path-new-goal" onClick={() => setAdding(true)}>Outro destino</button>
        </div>
        <GoalList
          plans={view.plans}
          order={path.order}
          chosen={plan.goal.id}
          onOpen={(id) => {
            setChosen(id);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onUp={(id) => void savePath({ ...path, goals: moveUp(path.goals, id) }, 'Ordem gravada')}
          onEdit={(id) => setOpen(path.goals.find((g) => g.id === id)!)}
          onOrder={(order) => void savePath({ ...path, order }, 'Ordem gravada')}
        />
      </section>

      {isChanged && (
        <div data-ref="CAM-08" data-testid="path-change" className="sticky bottom-4 z-20 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-3 shadow-[var(--shadow-elevated)]">
          <p aria-live="polite" className="flex-1 text-lg">
            {getGoalTitle(plan.goal)}: <b className="font-semibold">{shift ?? 'ainda sem data'}</b>
            <span className="ml-3 text-[15px] text-[var(--text-secondary)]">{describeChange(trying.dayToDay - room.dayToDay, money)}</span>
          </p>
          <Button variant="ghost" onClick={() => setTried(NO_LIMITS)}>Desfazer</Button>
          <Button variant="primary" loading={isSaving} data-testid="path-save" onClick={() => void save()}>Levar para {getMonthName(nextMonth)}</Button>
        </div>
      )}

      <Modal code="GER-25" open={isAdding} onClose={() => setAdding(false)} title="Outro destino" maxWidth="max-w-[1000px]">
        <div className="py-[7px]">{newGoal}</div>
      </Modal>
      {editor}
    </div>
  );
}

const describeChange = (change: number, money: (v: number) => string) =>
  Math.abs(change) < 1 ? 'o mesmo gasto por mês' : `${money(Math.abs(change))} ${change < 0 ? 'a menos' : 'a mais'} por mês`;
