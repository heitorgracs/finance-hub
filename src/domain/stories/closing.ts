import type { Closing } from '../closing';
import { countMonths, getGoalTitle } from '../goals';
import { getMonthName } from '../narrative';

const WORDS = ['', 'um mês', 'dois meses', 'três meses', 'quatro meses', 'cinco meses', 'seis meses'];
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Months the first goal came closer; negative when it went away. Null when one of the dates is unknown. */
export function getMovedMonths({ goals: [goal] }: Closing): number | null {
  if (!goal?.before || !goal.plan.end) return null;
  return countMonths(goal.plan.end, goal.before);
}

export function getClosingHeadline(closing: Closing): string {
  const month = capital(getMonthName(closing.month));
  const within = closing.limits.filter((l) => l.spent <= l.limit).length;
  if (!closing.isOver) {
    if (closing.limits.length === 0) return `${month} ainda\nestá acontecendo.`;
    return within === closing.limits.length ? `${month} segue\ndentro do combinado.` : `${month} já passou\ndo combinado.`;
  }
  const moved = getMovedMonths(closing);
  const name = closing.goals[0] ? getGoalTitle(closing.goals[0].plan.goal).toLowerCase() : '';
  if (moved) return `Desde ${getMonthName(closing.month)}, ${name} ficou\n${WORDS[Math.abs(moved)] ?? `${Math.abs(moved)} meses`} ${moved > 0 ? 'mais perto' : 'mais longe'}.`;
  if (closing.limits.length > 0) {
    if (within === closing.limits.length) return `${month} ficou\ndentro do combinado.`;
    return within === 0 ? `${month} passou\ndo combinado.` : `${month} cumpriu ${within} de ${closing.limits.length}\nlimites combinados.`;
  }
  return `${month} terminou\ncom a mesma data.`;
}

export function getClosingDetail(closing: Closing, money: (value: number) => string): string {
  const parts: string[] = [];
  const widest = [...closing.limits].sort((a, b) => b.was - b.limit - (a.was - a.limit))[0];
  if (widest) parts.push(`${widest.name} ${closing.isOver ? 'ficou' : 'está'} em ${money(widest.spent)}, com ${money(widest.limit)} combinados.`);
  const linked = closing.goals.filter((g) => g.plan.goal.cofrinhos.length > 0);
  if (linked.length > 0) {
    const saved = linked.reduce((sum, g) => sum + g.saved, 0);
    parts.push(saved >= 1 ? `O banco confirma ${money(saved)} guardados.` : saved <= -1 ? `O banco mostra ${money(-saved)} retirados dos cofrinhos.` : 'O banco ainda não mostra nada guardado.');
  }
  return parts.join(' ');
}
