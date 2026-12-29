import { todayIso } from './localDate';
import { getOwnAmount, getRecurrenceViews, type Occurrence } from './recurrences';
import { getBillKind, type BillKind, type SetupData } from './setup';
import { guessBillKind, isBillReady, type SetupAnswers, type SetupMonth } from './setupAnswers';
import type { FinanceState } from './types';

export interface SetupBill {
  /** The key of one the app found, the id of one confirmed before, or `typed-` and its place. */
  id: string;
  from: 'FOUND' | 'KNOWN' | 'TYPED';
  name: string;
  /** The user's part of a usual month. */
  amount: number;
  kind: BillKind;
  /** What it is again when it comes back to the list. */
  usualKind: BillKind;
  isEssential: boolean;
  /** What the bank sent, newest first. */
  payments: { id: string; date: string; text: string; account: string; amount: number }[];
  /** The whole bill, in the cheapest and in the most expensive month. */
  low: number;
  high: number;
  endsOn?: string;
}

const PREFIX = 'typed-';
/** Its place among the typed ones, or -1. */
export const getTypedIndex = (id: string): number => (id.startsWith(PREFIX) ? Number(id.slice(PREFIX.length)) : -1);

/** Every bill of the step: found, confirmed before or typed. The amounts are the ones the month counts. */
export function getSetupBills(state: FinanceState, data: SetupData, answers: SetupAnswers, month: SetupMonth, today: string = todayIso()): SetupBill[] {
  const now = today.slice(0, 7);
  const isOver = (endsOn: string | undefined) => endsOn !== undefined && endsOn <= now;
  const { preview, choices } = month;
  const usual = new Map(getRecurrenceViews(preview, now, 6, today).map((v) => [v.rec.id, v.usual]));
  // The new ones come first in the preview, in the order of the choices
  const { accepted = [], added = [] } = choices.recurrences ?? {};
  const created = preview === state ? [] : preview.recurrences.slice(0, accepted.length + added.length).map((r) => usual.get(r.id));
  const byKey = new Map(accepted.map((key, i) => [key, created[i]]));

  const accounts = new Map(state.accounts.map((a) => [a.id, a.name]));
  const transactions = new Map(state.transactions.map((t) => [t.id, t]));
  const read = (months: Occurrence[]) => ({
    payments: months
      .flatMap((m) => m.ids)
      .flatMap((id) => transactions.get(id) ?? [])
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => ({ id: t.id, date: t.date, text: t.description, account: accounts.get(t.accountId) ?? '', amount: t.amount })),
    low: Math.min(...months.map((m) => m.total)),
    high: Math.max(...months.map((m) => m.total)),
  });
  const nameOf = (id: string, name: string) => answers.names[id] ?? name;

  const found = data.recurrences
    .filter((s) => !isOver(s.endsOn))
    .map((s): SetupBill => {
      const usualKind = guessBillKind(s, state.tags);
      const kind = answers.kinds[s.key] ?? usualKind;
      return {
        id: s.key, from: 'FOUND', name: nameOf(s.key, s.name), amount: byKey.get(s.key) ?? getOwnAmount(s),
        kind, usualKind, isEssential: (kind === 'NO' ? usualKind : kind) !== 'FLEX', ...read(s.months), endsOn: s.endsOn,
      };
    });
  const known = getRecurrenceViews(state, now, 6, today)
    .filter(({ rec }) => rec.type === 'EXPENSE' && rec.enabled && rec.frequency !== 'SOMETIMES' && rec.cashFlowCategory !== 'APORTE' && !isOver(rec.endsOn))
    .map(({ rec, months, usual: before }): SetupBill => {
      const usualKind = getBillKind(rec);
      const kind = answers.kinds[rec.id] ?? usualKind;
      const isSame = kind === usualKind || kind === 'NO';
      return {
        id: rec.id, from: 'KNOWN', name: nameOf(rec.id, rec.description), amount: usual.get(rec.id) ?? before,
        kind, usualKind, isEssential: isSame ? Boolean(rec.essential) : kind !== 'FLEX', ...read(months.flatMap((m) => m.payment ?? [])), endsOn: rec.endsOn,
      };
    });
  const counted = answers.added.filter(isBillReady);
  const typed = answers.added.map((b, i): SetupBill => ({
    id: `${PREFIX}${i}`, from: 'TYPED', name: b.name, kind: b.kind, usualKind: 'ESSENTIAL', isEssential: b.kind !== 'FLEX',
    amount: created[accepted.length + counted.indexOf(b)] ?? getOwnAmount({ amount: b.amount, ...(b.kind === 'SHARED' ? { share: { parts: 2, settle: 'I_PAY' } } : {}) }),
    payments: [], low: b.amount, high: b.amount,
  }));
  return [...known, ...found, ...typed].sort((a, b) => Number(b.isEssential) - Number(a.isEssential) || b.amount - a.amount);
}
