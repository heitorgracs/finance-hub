import { formatDateBR } from '../utils/format';
import { todayIso } from './localDate';
import type { MoneyFlow } from './moneyFlow';

/**
 * Sentences built from the same totals the figures use. Each rule states a fact;
 * none of them judges, congratulates or guesses.
 */
export type SentencePart =
  | string
  | { value: 'income' | 'spent' | 'saved' | 'invested' | 'card' | 'leftover'; amount: number };

const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export function getMonthName(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

/** The month, with the year only when it is not the current one. */
export function getMonthTitle(month: string, currentYear: string): string {
  const year = month.slice(0, 4);
  return year === currentYear ? getMonthName(month) : `${getMonthName(month)} de ${year}`;
}

/** "outubro a dezembro", or the month alone. */
export function getPeriodTitle(from: string, to: string, currentYear: string): string {
  if (from === to) return getMonthTitle(to, currentYear);
  const start = from.slice(0, 4) === to.slice(0, 4) ? getMonthName(from) : getMonthTitle(from, '');
  return `${start} a ${getMonthTitle(to, currentYear)}`;
}

export function getHomeHeadline(flow: MoneyFlow): string {
  const { income, spent } = flow.totals;
  const until = flow.from === flow.month && flow.day < flow.daysInMonth ? `Até o dia ${flow.day}, ` : '';
  const start = (text: string) => until + (until ? text[0].toLowerCase() + text.slice(1) : text);
  if (income < 1 && spent < 1) return start('Nada entrou nem saiu.');
  if (income < 1) return start('Só saiu dinheiro.');
  // Not "saiu": part of it may be on the card, still in the accounts
  if (spent > income) return start('Você gastou mais do que entrou.');
  const kept = Math.round(((income - spent) / income) * 100);
  if (kept === 0) return start('Tudo o que entrou virou gasto.');
  if (kept === 100) return start('Quase nada do que entrou foi gasto.');
  return `De cada R$ 100, R$ ${kept} não foram gastos.`;
}

/** Cuts a headline where it may break: at each line break inside its text. */
export function splitLines<T>(parts: (string | T)[]): (string | T)[][] {
  const lines: (string | T)[][] = [[]];
  for (const part of parts) {
    if (typeof part !== 'string') {
      lines[lines.length - 1].push(part);
      continue;
    }
    part.split('\n').forEach((text, i) => {
      if (i > 0) lines.push([]);
      if (text) lines[lines.length - 1].push(text);
    });
  }
  return lines;
}

/** Text next to text is one piece: the screens treat what follows a figure in its own way. */
export function joinText<T>(parts: (string | T)[]): (string | T)[] {
  return parts.reduce<(string | T)[]>((all, part) => {
    const last = all.at(-1);
    if (typeof part === 'string' && typeof last === 'string') all[all.length - 1] = last + part;
    else all.push(part);
    return all;
  }, []);
}

export function getHomeSentence(flow: MoneyFlow, currentYear: string, today: string = todayIso()): SentencePart[] {
  const { income, spent, saved, invested, leftover } = flow.totals;
  const isPeriod = flow.from !== flow.month;
  const title = `${isPeriod ? 'De' : 'Em'} ${getPeriodTitle(flow.from, flow.month, currentYear)}`;
  const parts: SentencePart[] = [
    flow.day < flow.daysInMonth ? `${title}, até o dia ${flow.day}, entraram ` : `${title}, entraram `,
    { value: 'income', amount: income },
    '. Você gastou ',
    { value: 'spent', amount: spent },
  ];
  // Even cents are said: with the hover of the leftover, everything adds up.
  const moves: [string, SentencePart][] = [];
  if (Math.abs(saved) >= 0.005) {
    moves.push([saved > 0 ? 'guardou ' : 'retirou do guardado ', { value: 'saved', amount: Math.abs(saved) }]);
  }
  if (Math.abs(invested) >= 0.005) {
    moves.push([invested > 0 ? 'investiu ' : 'resgatou ', { value: 'invested', amount: Math.abs(invested) }]);
  }
  moves.forEach(([verb, value], i) => {
    parts.push(`${i === moves.length - 1 ? ' e ' : ', '}${verb}`, value);
  });
  if (flow.card.later >= 0.005) {
    const [bill] = flow.card.bills;
    const isOne = flow.card.bills.length === 1 && bill.dueDate !== '';
    parts.push(
      '. No cartão, ',
      { value: 'card', amount: flow.card.later },
      isOne ? ` ${bill.dueDate >= today ? 'vencem' : 'venceram'} em ${formatDateBR(bill.dueDate)}` : ' ficaram para depois'
    );
  }
  if (leftover < 0) {
    parts.push('. Os ', { value: 'leftover', amount: -leftover }, ` que faltaram vieram de fora da renda do ${isPeriod ? 'período' : 'mês'}.`);
  } else {
    parts.push('. Sobraram ', { value: 'leftover', amount: leftover }, '.');
  }
  return joinText(parts);
}
