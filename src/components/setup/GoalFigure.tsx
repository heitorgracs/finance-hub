import React, { useRef } from 'react';
import { CalendarSearch, PiggyBank, ShoppingBag, Unlink, type LucideIcon } from 'lucide-react';
import { createGoal, getDebtBalance, getFreeCofrinhos, getGoalDebt, getGoalNeeds, getGoalTitle, getPath, getPrice, getReserveMonth, isOwnCofrinho, payDebt, PURCHASES, withPurchaseType } from '../../domain/goals';
import type { Goal, GoalDebt, Purchase, PurchaseType } from '../../domain/types';
import { useWindowHeight } from '../../hooks/useWindowHeight';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { makeGoalId } from '../goals/NewGoal';
import { Amount, EXPENSE, Label, SplitFigure, type BandLine } from './bands';
import { GoalFields, GoalName, type GoalField } from './GoalFields';
import { isUnnamed, StepTitle, useMoney, type StepProps } from './parts';

type Kind = Goal['kind'] | 'NONE';
const SAVE = 'var(--semantic-save)';
const SOFT = 'var(--semantic-expense-light)';
const QUIET_BAND = 'var(--text-tertiary)';
const KINDS: { kind: Kind; name: string; note: string; color: string; Icon: LucideIcon }[] = [
  { kind: 'BUY', name: 'Comprar', note: 'Carro, casa, viagem, curso', color: SAVE, Icon: ShoppingBag },
  { kind: 'SAVE', name: 'Guardar', note: 'Um valor seu, para o que vier', color: SAVE, Icon: PiggyBank },
  { kind: 'DEBT', name: 'Sair de uma dívida', note: 'Parcelas que acabam antes', color: EXPENSE, Icon: Unlink },
  { kind: 'NONE', name: 'Só entender o meu mês', note: 'Dá para escolher um destino depois', color: 'var(--text-primary)', Icon: CalendarSearch },
];
const TYPES = Object.keys(PURCHASES) as PurchaseType[];
const REASONS = ['emergências', 'trocar de vida', 'um filho', 'aposentar', 'parar um tempo'];
/** The way without a goal: what the next steps fill in. */
const MONTH = [
  { id: 'bills', name: 'Contas fixas', note: 'O que se repete todo mês' },
  { id: 'buys', name: 'Compras', note: 'O que muda de um mês para o outro' },
  { id: 'rest', name: 'O que sobra', note: 'O que fica com você' },
];
const cap = (text: string) => text && text[0].toUpperCase() + text.slice(1);

/** The four ways, each ending in the bar of a band. */
function KindTabs({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) {
  return (
    <div role="group" aria-label="Tipo de destino" className="mt-5 grid grid-cols-4 gap-4 [@media(min-height:840px)]:mt-7">
      {KINDS.map(({ kind, name, color, Icon }) => {
        const on = kind === value;
        return (
          <button key={kind} type="button" aria-pressed={on} data-testid={`setup-goal-${kind}`} onClick={() => onChange(kind)} className={cn('flex items-center gap-3 border-t-[3px] pt-3 text-left text-[18px] tracking-[-0.01em] transition-colors duration-300', !on && 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')} style={{ borderColor: on ? color : 'var(--border-default)' }}>
            <Icon className="h-5 w-5 shrink-0" strokeWidth={1.5} style={{ color: on ? color : undefined }} />
            {name}
          </button>
        );
      })}
    </div>
  );
}
function Types({ label, items, value, onChange }: { label: string; items: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="group" aria-label={label} className="-ml-3.5 mt-3 flex min-h-8 flex-wrap gap-1 [@media(min-height:840px)]:mt-4">
      {items.map(({ id, name }) => (
        <button key={id} type="button" aria-pressed={id === value} data-testid={`setup-goal-type-${id}`} onClick={() => onChange(id)} className={cn('h-8 rounded-full px-3.5 text-[15px] transition-colors', id === value ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}>{name}</button>
      ))}
    </div>
  );
}

export function GoalFigure({ state, answers, change, month }: StepProps) {
  const { privacyMode: masked } = useFinance();
  const money = useMoney();
  const isTall = useWindowHeight() >= 840;
  const goal = answers.goals[0];
  const chosen: Kind | null = goal ? goal.kind : answers.noGoal ? 'NONE' : null;
  // Going to another kind and back brings the same goal
  const kept = useRef(new Map<Kind, Goal>(getPath(state).goals.slice(0, 1).map((g) => [g.kind, g])));
  if (goal) kept.current.set(goal.kind, goal);
  const debts = state.debts.filter((d) => d.status === 'ACTIVE' && d.totalInstallments > d.paidInstallments);
  const choose = (kind: Kind) => change(kind === 'NONE' ? { goals: [], noGoal: true } : { goals: [kept.current.get(kind) ?? createGoal(kind, makeGoalId(), month.room, debts[0])], noGoal: undefined });
  const patch = (next: Partial<Goal>) => change({ goals: [{ ...goal!, ...next }] });
  /** As much air above the figure as below it, in every kind. */
  const getFigure = (hasTypes: boolean) => ({ isFull: true, asideWidth: 366, className: isTall ? 'mt-12' : 'mt-7', around: (isTall ? 522 : 465) - (hasTypes ? 0 : 42) });

  if (chosen === null) {
    return (
      <>
        <StepTitle title="Aonde você quer chegar?" lead="Os próximos passos leem o que entra e o que sai, e montam o caminho até lá." />
        <SplitFigure isFull around={isTall ? 401 : 354} className={isTall ? 'mt-12' : 'mt-7'} fill={0.62} lines={KINDS.map((k) => ({ id: k.kind, value: 1, color: QUIET_BAND }))}
          aside={<span className="text-[22px] font-light leading-snug tracking-[-0.02em]">O dinheiro que passa por você</span>}
          renderRow={(id) => {
            const { kind, name, note } = KINDS.find((k) => k.kind === id)!;
            return (
              <button type="button" data-testid={`setup-goal-${kind}`} onClick={() => choose(kind)} className="h-full flex-1 text-left">
                <span className="block text-[22px] font-light tracking-[-0.02em]">{name}</span>
                <span className="block text-[14px] text-[var(--text-secondary)]">{note}</span>
              </button>
            );
          }} />
      </>
    );
  }
  const tabs = <KindTabs value={chosen} onChange={choose} />;

  if (!goal) {
    return (
      <>
        <StepTitle title="Entender o meu mês." lead="Um destino pode vir depois, na página Caminho." />
        {tabs}
        <SplitFigure {...getFigure(false)} fill={0.6} lines={MONTH.map((m) => ({ id: m.id, value: 1, color: QUIET_BAND }))}
          aside={<span className="text-[22px] font-light leading-snug tracking-[-0.02em]">O dinheiro que passa por você</span>}
          renderRow={(id) => { const m = MONTH.find((x) => x.id === id)!; return <Label name={m.name} note={m.note} />; }} />
      </>
    );
  }

  const need = getGoalNeeds([goal], state.cofrinhos ?? [], state.debts).get(goal.id)!;
  const free = getFreeCofrinhos([], state.cofrinhos ?? []);
  let open = need.target;
  /** One band for each cofrinho: a click brings it in, or takes it out. */
  const pots = (state.cofrinhos ?? []).filter((c) => isOwnCofrinho(c) && c.currentBalance >= 1).map((c) => {
    const used = goal.cofrinhos.find((x) => x.id === c.id);
    const has = Math.floor(free.get(c.id) ?? 0);
    const value = used ? Math.min(used.amount ?? has, Math.max(0, open)) : 0;
    open -= value;
    return { id: c.id, name: c.name, has, isOn: Boolean(used), value };
  });
  const potLines: BandLine[] = pots.map((p) => ({ id: p.id, value: p.value, color: SAVE }));
  const potRow = (id: string) => {
    const pot = pots.find((x) => x.id === id)!;
    return (
      <button type="button" aria-pressed={pot.isOn} data-testid="setup-goal-pot" onClick={() => patch({ cofrinhos: pot.isOn ? goal.cofrinhos.filter((c) => c.id !== id) : [...goal.cofrinhos, { id }] })} className={cn('flex h-full min-w-0 flex-1 items-center gap-5 text-left transition-opacity', !pot.isOn && 'opacity-50 hover:opacity-100')}>
        <Label name={pot.name} note={pot.isOn ? 'Já guardado' : 'Usar neste destino'} />
        <Amount>{money(pot.isOn ? pot.value : pot.has)}</Amount>
      </button>
    );
  };

  if (goal.kind === 'BUY') {
    const p = goal.purchase!;
    const set = (next: Partial<Purchase>) => patch({ purchase: { ...p, ...next } });
    const start = PURCHASES[p.type];
    const price = getPrice(goal);
    const isLater = p.payment !== 'CASH' && p.down < price;
    const rate = p.payment === 'FINANCED' ? p.rate : 0;
    const trip = p.trip;
    const setTrip = (next: Partial<NonNullable<Purchase['trip']>>) => set({ trip: { ...trip!, ...next } });
    /** All of it down is to pay in cash; what is left becomes installments, with interest or not. */
    const setDown = (down: number) => set(down >= price ? { payment: 'CASH', down: 0 } : { down, payment: p.payment !== 'CASH' ? p.payment : start.purchase.rate > 0 ? 'FINANCED' : 'INSTALLMENTS', installments: p.installments || 12, rate: p.rate || start.purchase.rate });
    const fields: GoalField[] = [
      ...(trip ? [
        { label: 'Pessoas', prefix: '', value: trip.people, set: (people: number) => setTrip({ people: Math.max(1, people) }) },
        { label: 'Dias', prefix: '', value: trip.days, set: (days: number) => setTrip({ days: Math.max(1, days) }) },
        { label: 'Passagem, por pessoa', value: trip.fare, set: (fare: number) => setTrip({ fare }) },
        { label: 'Gasto por dia, por pessoa', value: trip.daily, set: (daily: number) => setTrip({ daily }) },
      ] : [{ label: 'Preço', value: goal.price, set: (v: number) => patch({ price: v }) }]),
      ...(trip ? [] : [{ label: start.onceLabel, value: p.once, set: (once: number) => set({ once }) }]),
      ...(['CAR', 'MOTORCYCLE', 'HOME', 'DEVICE'].includes(p.type) ? [{ label: 'Na troca', value: p.tradeIn, set: (tradeIn: number) => set({ tradeIn }) }] : []),
      { label: 'Entrada', value: isLater ? p.down : price, max: price, set: setDown },
      // Half of a price being typed is lower than what goes down: the lines stay where they are
      ...(p.payment !== 'CASH' ? [
        { label: 'Parcelas', prefix: '', suffix: 'x', max: 600, value: p.installments, set: (n: number) => set({ installments: Math.max(1, n) }) },
        { label: 'Juros por mês', isDecimal: true, suffix: '%', max: 20, value: rate, set: (r: number) => set({ rate: r, payment: r > 0 ? 'FINANCED' : 'INSTALLMENTS' }) },
      ] : []),
      ...(p.after > 0 || ['CAR', 'MOTORCYCLE', 'HOME'].includes(p.type) ? [{ label: 'Custos de uso, por mês', value: p.after, set: (after: number) => set({ after }) }] : []),
    ];
    const monthly = need.installment + p.after;
    return (
      <>
        <StepTitle title={<>{p.type === 'OTHER' ? getGoalTitle(goal) : cap(start.name)}, <b className="font-semibold">{money(price)}</b>.</>} lead={isLater ? `Depois da compra, ${money(monthly)} por mês.` : 'À vista. Diminua a entrada para parcelar o resto.'} />
        {tabs}
        <Types label="O que você quer comprar" value={p.type} onChange={(t) => change({ goals: [withPurchaseType(goal, t as PurchaseType)] })} items={TYPES.map((id) => ({ id, name: PURCHASES[id].label }))} />
        <SplitFigure {...getFigure(true)} start={price + p.once} color={SAVE}
          lines={[
            ...(isLater ? [{ id: 'later', value: price - p.down, color: SOFT }] : []),
            ...(p.tradeIn > 0 ? [{ id: 'trade', value: Math.min(p.tradeIn, need.target + p.tradeIn), color: QUIET_BAND }] : []),
            ...potLines,
          ]}
          aside={<GoalFields masked={masked} fields={fields}>{p.type === 'OTHER' && <GoalName value={isUnnamed(goal) ? '' : goal.name} placeholder="O que é?" onChange={(name) => patch({ name: name || start.name })} />}</GoalFields>}
          renderRow={(id) => id === 'later'
            ? <><Label name="Fica para as parcelas" note={need.interest > 0 ? `${p.installments}x de ${money(need.installment)}, ${money(need.interest)} de juros` : `${p.installments}x de ${money(need.installment)}, sem juros`} /><Amount>{money(price - p.down)}</Amount></>
            : id === 'trade' ? <><Label name="Na troca" note="Entra no negócio" /><Amount>{money(p.tradeIn)}</Amount></> : potRow(id)}
          end={{ words: ['Falta juntar', 'Passam'], color: SAVE, testId: 'setup-goal-need', left: need.need > 0 ? 'A data aparece em O caminho.' : 'Já dá para comprar.', short: 'Já dá para comprar.' }} />
      </>
    );
  }

  if (goal.kind === 'SAVE') {
    const base = month.room.bills > 0 ? 'BILLS' : 'ALL';
    const one = getReserveMonth(month.room, base);
    const isOwn = !REASONS.includes(goal.name);
    return (
      <>
        <StepTitle title={<>Guardar <b className="font-semibold">{money(goal.price)}</b>.</>} lead={one > 0 ? `Paga ${(goal.price / one).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses ${base === 'BILLS' ? 'das suas contas fixas' : 'de tudo o que sai'}.` : 'Um valor seu, para o que vier.'} />
        {tabs}
        <Types label="Para quê" value={isOwn ? 'own' : goal.name} onChange={(id) => patch({ name: id === 'own' ? '' : id })} items={[...REASONS.map((id) => ({ id, name: cap(id) })), { id: 'own', name: 'Outro motivo' }]} />
        <SplitFigure {...getFigure(true)} start={goal.price} color={SAVE} lines={potLines} renderRow={potRow}
          aside={
            <GoalFields masked={masked} fields={[
              { label: 'Quanto', value: goal.price, set: (price) => patch({ price }) },
              ...(one > 0 ? [{ label: base === 'BILLS' ? 'Meses de contas fixas' : 'Meses de gastos', isDecimal: true, max: 600, value: Math.round((goal.price / one) * 10) / 10, set: (n: number) => patch({ price: Math.round(one * n) }) }] : []),
            ]}>{isOwn && <GoalName value={goal.name} placeholder="Para quê?" onChange={(name) => patch({ name })} />}</GoalFields>
          }
          end={{ words: ['Falta juntar', 'Passam'], color: SAVE, left: need.need > 0 ? 'A data aparece em O caminho.' : 'Já está guardado.', short: 'Já está guardado.', testId: 'setup-goal-need' }} />
      </>
    );
  }

  const debt: GoalDebt = getGoalDebt(goal, state.debts) ?? { installment: 300, left: 12, rate: 2 };
  const setDebt = (next: Partial<GoalDebt>) => patch({ debt: { ...debt, ...next } });
  const extra = goal.pace === 'AMOUNT' ? goal.monthly ?? 0 : 0;
  const balance = getDebtBalance(debt);
  const [full, now] = [payDebt(debt, 0).paid, payDebt(debt, extra).paid];
  // Cents left by the rounding are not one more month
  const months = Math.min(debt.left, payDebt(debt, extra).months);
  const owed: GoalField[] = goal.debtId ? [] : [
    { label: 'Parcela', value: debt.installment, set: (installment) => setDebt({ installment: Math.max(1, installment) }) },
    { label: 'Quantas faltam', prefix: '', suffix: 'x', max: 600, value: debt.left, set: (left) => setDebt({ left: Math.max(1, left) }) },
    { label: 'Juros por mês', isDecimal: true, suffix: '%', max: 20, value: debt.rate, set: (rate) => setDebt({ rate }) },
  ];
  return (
    <>
      <StepTitle title={<>A dívida acaba em <b className="font-semibold">{months} {months === 1 ? 'mês' : 'meses'}</b>.</>} lead={months < debt.left ? `Só com a parcela, seriam ${debt.left}.` : 'Diga quanto pode pagar a mais por mês, e ela acaba antes.'} />
      {tabs}
      {debts.length > 0 && <Types label="Qual dívida" value={goal.debtId ?? ''} onChange={(id) => change({ goals: [createGoal('DEBT', goal.id, month.room, debts.find((d) => d.id === id))] })} items={[...debts.map((d) => ({ id: d.id, name: d.name })), { id: '', name: 'Outra' }]} />}
      <SplitFigure {...getFigure(debts.length > 0)} start={full} color={EXPENSE}
        lines={[{ id: 'owed', value: balance, color: EXPENSE }, { id: 'interest', value: Math.max(0, now - balance), color: SOFT }]}
        aside={<GoalFields masked={masked} fields={[...owed, { label: 'Pagar a mais por mês', value: extra, set: (v) => patch(v ? { pace: 'AMOUNT', monthly: v } : { pace: 'FREE', monthly: undefined }) }]} />}
        renderRow={(id) => id === 'owed'
          ? <><Label name="Você deve hoje" note={goal.debtId ? `${debt.left}x de ${money(debt.installment)}` : 'Para quitar tudo agora'} /><Amount>{money(balance)}</Amount></>
          : <><Label name="Juros até o fim" note={extra > 0 ? `Seriam ${money(full - balance)}` : 'Pagando só a parcela'} /><Amount>{money(now - balance)}</Amount></>}
        end={{ words: ['Você economiza', ''], left: extra > 0 ? 'Em juros que deixam de existir.' : 'Pagando só a parcela.', short: '', testId: 'setup-goal-saved' }} />
    </>
  );
}
