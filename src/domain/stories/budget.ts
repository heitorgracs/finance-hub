import {
  classifyMonthTransactions,
  getDaysInMonth,
  getTagBreakdown,
  round2,
  type BucketProgressItem,
  type BucketProgressResult,
} from '../calculations';
import type { CardCarry } from '../moneyFlow';
import { getMonthName, getMonthTitle, joinText } from '../narrative';
import type { FinanceState, Tag, Transaction } from '../types';

/** Investment differences below this are rounding or leftovers, not something to report. */
export const NEGLIGIBLE = 5;

/** A sentence whose amounts the screen formats, animates and explains. */
export type StoryPart<K extends string = string> = string | { value: K; amount: number };

// ---------------------------------------------------------------------------
// Orçamento: "Ainda posso gastar?"
// ---------------------------------------------------------------------------

export const isClosedMonth = (month: string, today: string) => month < today.slice(0, 7);

export interface MonthPace {
  day: number;
  days: number;
  /** How far the month is, from 0 to 1. */
  fraction: number;
}

/** Only the current month has a pace: a closed one is over and a future one did not start. */
export function getMonthPace(month: string, today: string): MonthPace | null {
  if (month !== today.slice(0, 7)) return null;
  const day = Number(today.slice(8, 10));
  const days = getDaysInMonth(month);
  return { day, days, fraction: day / days };
}

/** Today is not counted as a day still to come. */
export function getTimeLeft({ day, days }: MonthPace): string {
  const left = days - day;
  if (left === 0) return 'no último dia do mês';
  return `faltando ${left} ${left === 1 ? 'dia' : 'dias'} para acabar o mês`;
}

/** With most of the spending outside the buckets, comparing with the limits says nothing. */
const isMostlyUnassigned = (p: BucketProgressResult) =>
  p.uncategorizedTotal > 0 && p.uncategorizedTotal * 2 >= p.totalExpenseActual;

export function getBudgetHeadline(p: BucketProgressResult, today: string): StoryPart<'gap'>[] {
  const month = getMonthTitle(p.month, today.slice(0, 4));
  const closed = isClosedMonth(p.month, today);
  if (p.totalExpenseTarget <= 0) return ['Nenhum limite de gasto definido.'];
  if (isMostlyUnassigned(p)) {
    return ['Falta escolher a meta\nde ', { value: 'gap', amount: p.uncategorizedTotal }, ' em gastos.'];
  }
  const gap = round2(p.totalExpenseTarget - p.totalExpenseActual);
  if (gap === 0) {
    return [closed ? `Os limites de ${month}\nforam usados por inteiro.` : `Os limites de ${month}\njá foram usados.`];
  }
  if (gap < 0) {
    return [
      closed ? 'Os gastos passaram ' : 'Os gastos já passaram ',
      { value: 'gap', amount: -gap },
      `\ndos limites de ${month}.`,
    ];
  }
  return [
    closed ? 'Sobraram ' : 'Ainda cabem ',
    { value: 'gap', amount: gap },
    closed ? `\ndos limites de ${month}.` : `\nnos limites de ${month}.`,
  ];
}

/**
 * What is left counts the money that moved, as on Home: a purchase on the card weighs in the
 * month its bill is paid. The limits keep going by the day of the purchase.
 */
export const getBudgetLeftover = (p: BucketProgressResult, card: CardCarry): number =>
  round2(p.remainingBalance + card.later - card.earlier);

export function getBudgetSentence(
  p: BucketProgressResult,
  card: CardCarry,
  today: string
): StoryPart<'spent' | 'limit' | 'card' | 'leftover'>[] {
  const closed = isClosedMonth(p.month, today);
  const pace = getMonthPace(p.month, today);
  const parts: StoryPart<'spent' | 'limit' | 'card' | 'leftover'>[] = [
    'Você gastou ',
    { value: 'spent', amount: p.totalExpenseActual },
  ];
  if (p.totalExpenseTarget > 0 && isMostlyUnassigned(p)) {
    parts.push('. Sem as metas, ainda não dá para comparar com os limites.');
  } else if (p.totalExpenseTarget > 0) {
    const used = Math.round((p.totalExpenseActual / p.totalExpenseTarget) * 100);
    parts.push(' de ', { value: 'limit', amount: p.totalExpenseTarget });
    parts.push(
      pace ? `: ${used}% do limite, ${getTimeLeft(pace)}.` : `, ${used}% do limite.`
    );
  } else {
    parts.push('.');
  }
  if (card.later >= 0.005) {
    const months = [...new Set(card.bills.map((bill) => bill.dueDate.slice(0, 7)))];
    const when = months.length === 1 && months[0] ? getMonthName(months[0]) : 'depois';
    parts.push(' No cartão, ', { value: 'card', amount: card.later }, ` ${closed ? 'ficaram' : 'já ficam'} para ${when}.`);
  }
  const leftover = getBudgetLeftover(p, card);
  const short = leftover < 0;
  parts.push(
    ' Contando tudo o que entrou e saiu, ',
    short ? (closed ? 'faltaram ' : 'faltam ') : closed ? 'sobraram ' : 'sobram ',
    { value: 'leftover', amount: Math.abs(leftover) },
    '.'
  );
  return joinText(parts);
}

export interface BucketStatus {
  text: string;
  amount: number | null;
  /** Spending above the limit. Never true for an investment bucket. */
  over: boolean;
}

/** What a row says at its right end. */
export function getBucketStatus(item: BucketProgressItem, closed: boolean): BucketStatus {
  const { actualAmount, targetAmount, remaining } = item;
  const say = (text: string, amount: number | null = null, over = false) => ({ text, amount, over });

  if (item.bucket.kind === 'INVESTMENT') {
    if (actualAmount <= -NEGLIGIBLE) return say(closed ? 'saíram' : 'já saíram', -actualAmount);
    if (targetAmount <= 0) {
      return actualAmount >= NEGLIGIBLE ? say('investidos', actualAmount) : say('sem meta definida');
    }
    if (remaining < NEGLIGIBLE) return say('meta atingida');
    return say(closed ? 'faltaram' : 'faltam', Math.min(remaining, targetAmount));
  }
  if (targetAmount <= 0) return actualAmount > 0 ? say('sem limite, gasto', actualAmount) : say('sem limite');
  if (item.excess > 0) return say('passou', item.excess, true);
  if (remaining === 0) return say('no limite');
  return say(closed ? 'sobraram' : 'restam', remaining);
}

export interface SignedTransaction {
  tx: Transaction;
  /** Refunds and redemptions count against the total. */
  amount: number;
}

/** The biggest movements behind a figure, with the sign they have in it. */
export function getLargestTransactions(
  state: FinanceState,
  month: string,
  ids: readonly string[],
  count = 3
): SignedTransaction[] {
  const wanted = new Set(ids);
  return classifyMonthTransactions(state, month)
    .filter(({ tx }) => wanted.has(tx.id))
    .map(({ tx, kind, amount }) => ({ tx, amount: kind === 'REFUND' || kind === 'RESGATE' ? -amount : amount }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, count);
}

/**
 * The day the spending of a bucket went past its limit for good, so a refund that brought it
 * back under is taken into account. Null while it is within the limit.
 */
export function getLimitCrossing(
  state: FinanceState,
  month: string,
  ids: readonly string[],
  limit: number
): { date: string; after: number } | null {
  if (limit <= 0) return null;
  const byDay = new Map<string, number>();
  for (const { tx, amount } of getLargestTransactions(state, month, ids, Infinity)) {
    byDay.set(tx.date, (byDay.get(tx.date) ?? 0) + amount);
  }
  let total = 0;
  let crossing: string | null = null;
  let after = 0;
  for (const date of [...byDay.keys()].sort()) {
    const spent = byDay.get(date)!;
    total = round2(total + spent);
    if (total <= limit) {
      crossing = null;
      after = 0;
    } else if (crossing === null) crossing = date;
    else after = round2(after + spent);
  }
  return crossing ? { date: crossing, after } : null;
}

/** Where the percentage limits come from. `money` formats, so hidden amounts stay hidden. */
export function getLimitNote(
  p: BucketProgressResult,
  mode: 'PERCENT' | 'AMOUNT',
  today: string,
  money: (value: number) => string
): string {
  if (mode === 'AMOUNT') return 'Cada limite é um valor fixo, definido por você.';
  const base = money(p.effectiveIncome);
  if (p.baseIncome <= 0 || p.effectiveIncome !== p.baseIncome) {
    return `Os limites são porcentagens de ${base}, o que entrou no mês.`;
  }
  return isClosedMonth(p.month, today)
    ? `Nada entrou no mês, então os limites usam a renda de referência, ${base}.`
    : `Os limites usam a renda de referência, ${base}, até as entradas passarem dela.`;
}

// ---------------------------------------------------------------------------
// Configurações: how the income is divided
// ---------------------------------------------------------------------------

/** Two decimals at most, without trailing zeros: 12,5%. */
export function formatShare(percent: number): string {
  return `${round2(percent).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

export function getAllocationHeadline(percents: readonly number[]): string {
  const count = percents.length;
  const total = round2(percents.reduce((sum, value) => sum + value, 0));
  const who = count === 1 ? 'O balde' : `Os ${count} baldes`;
  if (Math.abs(total - 100) < 0.05) return `${who} ${count === 1 ? 'usa' : 'dividem'} toda a renda.`;
  if (total < 100) return `${formatShare(100 - total)} da renda ainda sem balde.`;
  return `${who} ${count === 1 ? 'soma' : 'somam'} ${formatShare(total)} da renda.`;
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export interface TagRow {
  key: string;
  /** Null for what has no tag. */
  tag: Tag | null;
  amount: number;
  /** Share of the group, from 0 to 100. */
  share: number;
  transactionIds: string[];
}

export interface TagGroup {
  id: 'out' | 'invest' | 'in';
  label: string;
  total: number;
  rows: TagRow[];
}

/** Investments on their own: they are neither spending nor income. */
function getInvestedRows(state: FinanceState, month: string) {
  const tags = new Map(state.tags.map((tag) => [tag.id, tag]));
  const grouped = new Map<string, { amount: number; ids: string[] }>();
  let total = 0;
  for (const { tx, kind, amount, tagIds } of classifyMonthTransactions(state, month)) {
    if (kind !== 'APORTE' && kind !== 'RESGATE') continue;
    const signed = kind === 'RESGATE' ? -amount : amount;
    const valid = tagIds.filter((id) => tags.has(id));
    if (valid.length === 0) continue;
    total += signed;
    for (const id of valid) {
      const entry = grouped.get(id) ?? { amount: 0, ids: [] };
      entry.amount += signed / valid.length;
      entry.ids.push(tx.id);
      grouped.set(id, entry);
    }
  }
  total = round2(total);
  const rows = [...grouped].map(([id, entry]) => {
    const amount = round2(entry.amount);
    return {
      key: `invest-${id}`,
      tag: tags.get(id)!,
      amount,
      share: total > 0 ? round2((amount / total) * 100) : 0,
      transactionIds: entry.ids,
    };
  });
  return { total, rows: rows.sort((a, b) => b.amount - a.amount) };
}

/** Every tag of the month by kind of money, and the ones that did not move. */
export function getTagGroups(state: FinanceState, month: string): { groups: TagGroup[]; idle: Tag[] } {
  const tags = new Map(state.tags.map((tag) => [tag.id, tag]));
  const read = (id: 'out' | 'in', label: string): TagGroup => {
    const { rows, total } = getTagBreakdown(state, month, id === 'out' ? 'EXPENSE' : 'INCOME');
    return {
      id,
      label,
      total,
      rows: rows.map((row) => ({
        key: `${id}-${row.tagId ?? 'none'}`,
        tag: row.tagId ? (tags.get(row.tagId) ?? null) : null,
        amount: row.amount,
        share: row.percentage,
        transactionIds: row.transactionIds,
      })),
    };
  };
  const groups: TagGroup[] = [
    read('out', 'Saídas'),
    { id: 'invest' as const, label: 'Investimentos', ...getInvestedRows(state, month) },
    read('in', 'Entradas'),
  ].filter((group) => group.rows.length > 0);
  const moved = new Set(groups.flatMap((group) => group.rows.map((row) => row.tag?.id)));
  const idle = state.tags
    .filter((tag) => !moved.has(tag.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return { groups, idle };
}

export function getTagsHeadline(groups: readonly TagGroup[], month: string, currentYear: string): string {
  const when = getMonthTitle(month, currentYear);
  const out = groups.find((group) => group.id === 'out');
  const top = out?.rows.find((row) => row.tag && row.amount > 0);
  if (!out || out.total <= 0) return `Nenhum gasto em ${when}.`;
  if (!top) return `Nenhum gasto de ${when}\ntem tag.`;
  const share = Math.min(100, Math.round(top.share));
  if (share < 1) return `${top.tag!.name} foi a maior tag de ${when}.`;
  return `De cada R$ 100 gastos, R$ ${share} foram para ${top.tag!.name}.`;
}

export const describeIdleTags = (count: number, month: string) =>
  `${count} ${count === 1 ? 'tag' : 'tags'} sem lançamento em ${getMonthName(month)}`;
