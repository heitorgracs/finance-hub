import { getGoalTitle, type GoalPlan } from '../goals';
import { getMonthName } from '../narrative';
import type { Goal, GoalDebt } from '../types';

/** "agosto de 2027". */
export const getWhenLong = (month: string): string => `${getMonthName(month)} de ${month.slice(0, 4)}`;

/** Parts of the sentence of a goal; each opens its own controls. */
export type WordId = 'what' | 'price' | 'costs' | 'payment' | 'have' | 'name' | 'value' | 'debt' | 'when';
export interface GoalWord {
  /** Text before the part that can be changed. */
  lead: string;
  id: WordId;
  text: string;
}

type Money = (value: number) => string;

const getPaceText = (goal: Goal, money: Money): string =>
  goal.pace === 'DATE' && goal.by ? `até ${getWhenLong(goal.by)}` : goal.pace === 'AMOUNT' ? `guardando ${money(goal.monthly ?? 0)} por mês` : 'quando couber';

/** The goal as a sentence that the user edits. */
export function getGoalWords(goal: Goal, plan: GoalPlan, debt: GoalDebt | null, money: Money): GoalWord[] {
  if (goal.kind === 'DEBT') {
    const left = debt?.left ?? 0;
    return [
      { lead: 'Quero quitar ', id: 'debt', text: `${goal.name || 'a dívida'}, ${left} ${left === 1 ? 'parcela' : 'parcelas'}` },
      {
        lead: ', pagando ',
        id: 'when',
        text:
          goal.pace === 'DATE' && goal.by
            ? `para acabar em ${getWhenLong(goal.by)}`
            : goal.pace === 'AMOUNT'
              ? `${money(goal.monthly ?? 0)} a mais por mês`
              : 'a mais o que couber',
      },
    ];
  }
  const have: GoalWord = { lead: '. Já tenho ', id: 'have', text: plan.have > 0 ? money(plan.have) : 'nada separado' };
  const when: GoalWord = { lead: '. Chego lá ', id: 'when', text: getPaceText(goal, money) };
  if (goal.kind === 'SAVE') {
    return [
      { lead: 'Quero juntar ', id: 'value', text: money(goal.price) },
      { lead: ' para ', id: 'name', text: goal.name || 'mim' },
      have,
      when,
    ];
  }
  const p = goal.purchase!;
  const costs = [p.once > 0 && `${money(p.once)} à parte`, p.after > 0 && `${money(p.after)} por mês depois`, p.tradeIn > 0 && `${money(p.tradeIn)} na troca`].filter(Boolean);
  const down = Math.min(p.down, plan.price);
  return [
    { lead: 'Quero comprar ', id: 'what', text: goal.name || 'algo' },
    { lead: ' por ', id: 'price', text: money(plan.price) },
    { lead: ', ', id: 'costs', text: costs.length > 0 ? `com ${costs.join(', ')}` : 'sem custos à parte' },
    { lead: '. Pago ', id: 'payment', text: p.payment === 'CASH' ? 'à vista' : `${down > 0 ? `${money(down)} de entrada e ` : ''}${p.installments}x de ${money(plan.installment)}` },
    have,
    when,
  ];
}

/** "Viagem", "R$ 80.000 para emergências", "Quitar Carro". */
export const getGoalLabel = (goal: Goal, money: Money): string =>
  goal.kind === 'DEBT'
    ? `Quitar ${goal.name || 'a dívida'}`
    : goal.kind === 'SAVE'
      ? `${money(goal.price)}${goal.name ? ` para ${goal.name}` : ' guardados'}`
      : getGoalTitle(goal);

/** The headline of the path: what is coming and when. */
export function getPathHeadline(plan: GoalPlan, end: string | null, months: number | null, money: Money): string {
  const { goal } = plan;
  const name = goal.kind === 'SAVE' ? `${money(goal.price)} guardados` : getGoalTitle(goal);
  if (goal.kind === 'DEBT') {
    if (months === 0) return `${name}: tudo pago.`;
    return end ? `${name}: a última parcela\né em ${getWhenLong(end)}.` : `${name},\nainda sem data.`;
  }
  if (months === 0) return `${name}:\njá está guardado.`;
  return end ? `${name}\nem ${getWhenLong(end)}.` : `${name},\nainda sem data.`;
}

/** "2 meses antes", "mesmo mês". Null when one of them has no date. */
export function getShift(before: number | null, after: number | null): string | null {
  if (before === null && after !== null) return 'agora tem data';
  if (before === null || after === null) return before === after ? null : 'fica sem data';
  const by = Math.abs(after - before);
  return by === 0 ? 'mesmo mês' : `${by} ${by === 1 ? 'mês' : 'meses'} ${after < before ? 'antes' : 'depois'}`;
}
