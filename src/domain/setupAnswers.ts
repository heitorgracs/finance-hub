import { findPeopleTag, getBucketForTag, PEOPLE_TAG } from './bankCategories';
import { round2 } from './calculations';
import { isUnnamed } from './cofrinhos';
import { adjustRoom, getFreeAhead, getFreeIn, getMonthRoom, getPath, median, planGoals, withAgreement, type GoalPlan, type MonthRoom } from './goals';
import { getMonthlyIncome } from './incomes';
import { todayIso } from './localDate';
import type { RecurrenceSuggestion } from './recurrences';
import {
  applySetup,
  getLimits,
  getUsualIncome,
  type BillKind,
  type SetupChoices,
  type SetupData,
  type TagChoice,
  type TagMove,
} from './setup';
import type { FinanceState, Goal, IncomePayment, IncomePlan, PathPlan, SetupDraft, SpendingEase, Tag, UserPreferences } from './types';

export interface CofrinhoAnswer {
  /** Empty keeps the name it has. */
  name: string;
  isMine: boolean;
  cdi: number | null;
}
export interface IncomeAnswer extends IncomePlan {
  isOn: boolean;
}
export interface TypedBill {
  name: string;
  amount: number;
  kind: BillKind;
}

/** The order of the steps: a draft of another one cannot say where it stopped. */
const ORDER = 2;

/** What was answered so far. What is absent keeps following the suggestion of the app. */
export interface SetupAnswers {
  stepOrder?: number;
  /** Full name, to tell transfers between the user's own accounts. */
  userName?: string;
  /** Whether a payment, by its id, is a transfer of that kind. */
  own: Record<string, boolean>;
  cofrinhos: Record<string, CofrinhoAnswer>;
  /** Every income shown, taken out or not. Absent while nothing was changed. */
  incomes?: IncomeAnswer[];
  /** Tag chosen by hand for a purchase without one. Empty refuses the suggested one. */
  picked: Record<string, string>;
  /** Another tag, or none, for a purchase that already had one. */
  moved: Record<string, { from: string; to: string | null }>;
  newTags: Pick<Tag, 'id' | 'name' | 'color'>[];
  bucketOf: Record<string, string>;
  /** Typed when no income repeats, and the day it arrives. */
  income?: number;
  pay?: Pick<IncomePayment, 'day' | 'isBusiness'>;
  /** Of the bills found, by key, and of the ones confirmed before, by id. */
  kinds: Record<string, BillKind>;
  /** Names given to them, by the same key or id. */
  names: Record<string, string>;
  added: TypedBill[];
  /** Spending typed by hand, while no bank shows any. */
  habits: { name: string; amount: number }[];
  goals: Goal[];
  /** Chose to go on without one. */
  noGoal?: boolean;
  order: PathPlan['order'];
  /** How much less to spend, little by little: 0.2 is 20% less. */
  cut?: number;
  /** Receipts, by id, that are no income: a loan, or money given back. */
  outside: Record<string, boolean>;
  limits: Record<string, number>;
  investing?: number;
  /** How the app opens and shows the money: only what was changed. */
  style?: NonNullable<SetupChoices['preferences']>;
}

export const TYPED_HABITS = ['Supermercado', 'Restaurantes', 'Transporte', 'Saúde', 'Lazer', 'Compras'];

/** Without any record, the values are typed. */
export const isTyped = (state: FinanceState): boolean => state.transactions.length === 0;

export function getFirstAnswers(state: FinanceState): SetupAnswers {
  const path = getPath(state);
  return {
    stepOrder: ORDER, outside: {},
    own: {}, cofrinhos: {}, picked: {}, moved: {}, newTags: [], bucketOf: {}, kinds: {}, names: {},
    added: isTyped(state) ? (path.typed?.bills ?? []).map((b) => ({ name: b.name, amount: b.amount, kind: b.essential ? 'ESSENTIAL' : 'FLEX' })) : [],
    habits: path.typed?.habits.length ? path.typed.habits : TYPED_HABITS.map((name) => ({ name, amount: 0 })),
    goals: path.goals,
    order: path.order,
    limits: Object.fromEntries((path.agreements.at(-1)?.limits ?? []).map((l) => [l.tagId, l.limit])),
    ...(path.payDay === undefined ? {} : { pay: { day: path.payDay, isBusiness: false } }),
    ...(path.investing === undefined ? {} : { investing: path.investing }),
  };
}

/** Answers left for later; one from another version of the app may miss a field. */
export function readDraft(state: FinanceState, draft: SetupDraft | undefined): SetupAnswers {
  const { first, card, ...answers } = (draft?.answers ?? {}) as Partial<SetupAnswers> & { first?: 'path' | 'home'; card?: UserPreferences['creditCardReferenceMode'] };
  // Kept apart by an earlier version
  const style = { ...(first ? { firstRoute: first } : {}), ...(card ? { creditCardReferenceMode: card } : {}), ...answers.style };
  return { ...getFirstAnswers(state), ...answers, ...(Object.keys(style).length > 0 ? { style } : {}) };
}

/** Where to go on from. Of the older order, only the first step is in the same place: the answers stay. */
export function getDraftStep(draft: SetupDraft | undefined): { step: number; seen: number } {
  if (!draft) return { step: 0, seen: 0 };
  if ((draft.answers as Partial<SetupAnswers>).stepOrder === ORDER) return { step: draft.step, seen: draft.seen };
  const step = Math.min(1, draft.step);
  return { step, seen: step };
}

const NEEDED = /morad|alug|condom|\bcontas?\b|sa[uú]de|educa|escola|transport|financ|seguro|imposto|luz|[aá]gua|energia|imobili|cl[ií]nica|m[eé]dic|internet|fibra|telefon|\bg[aá]s\b/i;

/** A typed bill that already counts. */
export const isBillReady = (b: TypedBill): boolean => b.name.trim() !== '' && b.amount > 0 && b.kind !== 'NO';

/** What a bill found by the app most likely is. */
export function guessBillKind(s: RecurrenceSuggestion, tags: FinanceState['tags']): BillKind {
  if (s.share) return 'SHARED';
  const names = [s.name, ...tags.filter((t) => s.tagIds.includes(t.id)).map((t) => t.name)].join(' ');
  return s.endsOn || NEEDED.test(names) ? 'ESSENTIAL' : 'FLEX';
}

export interface TagGroup {
  tagId: string;
  ids: string[];
}

/** Spending by the tag it would have, with every change made so far. */
export function getTagGroups(data: SetupData, picked: SetupAnswers['picked']): TagGroup[] {
  const suggested = new Map(data.suggestions.flatMap((s) => s.transactionIds.map((id) => [id, s.tagId] as const)));
  const byTag = new Map<string, { tagId: string; ids: Set<string> }>();
  for (const [id, tagId] of [...suggested, ...Object.entries(picked)]) {
    if (!tagId || (picked[id] ?? suggested.get(id)) !== tagId) continue;
    const group = byTag.get(tagId) ?? { tagId, ids: new Set<string>() };
    group.ids.add(id);
    byTag.set(tagId, group);
  }
  const totalOf = (g: TagGroup) => g.ids.reduce((sum, id) => sum + (data.spending.get(id)?.amount ?? 0), 0);
  // Installments still to come follow the ones already paid, and never make a row by themselves
  return [...byTag.values()]
    .map((g) => ({ ...g, ids: [...g.ids] }))
    .filter((g) => g.ids.some((id) => data.spending.has(id)))
    .sort((a, b) => totalOf(b) - totalOf(a));
}

const getSalaryTag = (state: FinanceState) =>
  state.tags.find((t) => t.id === 'tag-salario') ?? state.tags.find((t) => /^sal[aá]rio$/i.test(t.name));

/** The incomes of the step: what was answered, or what was confirmed before with what repeats since then, or only that. */
export function getIncomeAnswers(state: FinanceState, data: SetupData, answers: SetupAnswers): IncomeAnswer[] {
  if (answers.incomes) return answers.incomes;
  const before = getPath(state).incomes ?? [];
  const known = new Set(before.flatMap((i) => i.keys));
  return [
    ...before.map((i) => ({ ...i, isOn: true })),
    // Without a date it may be a friend paying back: the user says whether it counts
    ...data.sources.filter((s) => !s.keys.some((k) => known.has(k))).map((s) => ({ ...s, isOn: before.length === 0 && s.rhythm !== 'LOOSE' })),
  ];
}

export const TYPED_INCOME = 'income-typed';

/** What a month brings, and the incomes it is made of. */
export function getIncomePlan(state: FinanceState, data: SetupData, answers: SetupAnswers, usual: number): { income: number; incomes: IncomePlan[] } {
  const list = getIncomeAnswers(state, data, answers);
  const incomes = list.filter((i) => i.isOn).map(({ isOn: _, ...i }) => i);
  const sum = round2(incomes.reduce((total, i) => total + getMonthlyIncome(i), 0));
  if (sum > 0) return { income: sum, incomes };
  const income = answers.income ?? (list.length > 0 ? 0 : usual);
  return {
    income,
    incomes: answers.pay && income > 0 ? [{ id: TYPED_INCOME, name: 'Renda', keys: [], rhythm: 'MONTH', payments: [{ ...answers.pay, amount: income }] }] : [],
  };
}

/** Salary by the name the bank gives, or by being joined to one that is. */
function getSalaryGroups(state: FinanceState, data: SetupData, answers: SetupAnswers) {
  const list = getIncomeAnswers(state, data, answers);
  const isSalary = new Set(data.incomes.filter((g) => g.isSalary).map((g) => g.key));
  return data.incomes.filter((g) => {
    const owner = list.find((i) => i.keys.includes(g.key));
    return owner ? owner.isOn && owner.keys.some((k) => isSalary.has(k)) : g.isSalary;
  });
}

export const getCofrinhoAnswer = (state: FinanceState, answers: SetupAnswers, id: string): CofrinhoAnswer => {
  const c = (state.cofrinhos ?? []).find((x) => x.id === id)!;
  return answers.cofrinhos[id] ?? { name: isUnnamed(c.name) ? '' : c.name, isMine: !c.excludeFromTotals, cdi: c.cdiPercent || null };
};

export const getTagBucket = (state: FinanceState, answers: SetupAnswers, tagId: string): string =>
  answers.bucketOf[tagId] ?? getBucketForTag(state, tagId) ?? '';

/** Every tag that can be chosen, also the ones only created at the end. */
export const getSetupTags = (state: FinanceState, answers: SetupAnswers): Tag[] => [
  ...state.tags,
  ...(findPeopleTag(state.tags) ? [] : [PEOPLE_TAG]),
  ...answers.newTags.map((t): Tag => ({ ...t, scope: 'EXPENSE' })),
];

function getMoves(moved: SetupAnswers['moved']): TagMove[] {
  const list = new Map<string, TagMove>();
  for (const [id, { from, to }] of Object.entries(moved)) {
    const key = JSON.stringify([from, to]);
    const move = list.get(key) ?? { from, to, transactionIds: [] };
    move.transactionIds.push(id);
    list.set(key, move);
  }
  return [...list.values()];
}

/** Everything but the goals: what the month is made of. */
function getMonthChoices(state: FinanceState, data: SetupData, answers: SetupAnswers): SetupChoices {
  const salary = getSalaryTag(state)?.id;
  const tags: TagChoice[] = salary
    ? getSalaryGroups(state, data, answers).map((g) => ({ tagId: salary, bucketId: null, transactionIds: g.ids, remember: true }))
    : [];
  for (const g of getTagGroups(data, answers.picked)) {
    const bucketId = getTagBucket(state, answers, g.tagId) || null;
    const { ids } = g;
    // Only what was answered teaches the app: a guess of the bank may be wrong for the next one
    const answered = ids.filter((id) => answers.picked[id]);
    const guessed = ids.filter((id) => !answers.picked[id]);
    if (answered.length) tags.push({ tagId: g.tagId, bucketId, transactionIds: answered, remember: true });
    if (guessed.length) tags.push({ tagId: g.tagId, bucketId, transactionIds: guessed, remember: false });
  }
  const moves = getMoves(answers.moved);
  const used = new Set([...tags.map((t) => t.tagId), ...moves.map((m) => m.to)]);
  const newTags = getSetupTags(state, answers)
    .slice(state.tags.length)
    .filter((t) => used.has(t.id))
    .map(({ id, name, color }) => ({ id, name, color }));
  const cofrinhos = (state.cofrinhos ?? []).filter((c) => !c.closed);
  const kinds = Object.fromEntries(data.recurrences.map((r) => [r.key, answers.kinds[r.key] ?? guessBillKind(r, state.tags)]));
  const known = Object.fromEntries(state.recurrences.filter((r) => answers.kinds[r.id]).map((r) => [r.id, answers.kinds[r.id]]));
  const added = isTyped(state) ? [] : answers.added.filter(isBillReady);
  return {
    ...(cofrinhos.length === 0
      ? {}
      : {
          cofrinhos: cofrinhos.map((c) => {
            const { name, isMine, cdi } = getCofrinhoAnswer(state, answers, c.id);
            return { id: c.id, name: name.trim(), isMine, cdiPercent: cdi };
          }),
        }),
    ...(newTags.length > 0 ? { newTags } : {}),
    tags,
    ...(moves.length > 0 ? { moves } : {}),
    recurrences: {
      accepted: data.recurrences.filter((r) => kinds[r.key] !== 'NO').map((r) => r.key),
      refused: data.recurrences.filter((r) => kinds[r.key] === 'NO').map((r) => r.key),
      kinds,
      known,
      names: answers.names,
      added: added.map((b) => ({ ...b, name: b.name.trim() })),
    },
  };
}

export const makeEase = (room: MonthRoom, cut: number, today: string): SpendingEase | undefined =>
  cut > 0 && room.dayToDay > 0 ? { cut, from: today.slice(0, 7), was: room.dayToDay } : undefined;
/** Suggested for a first goal; who already has one keeps the pace chosen before. */
const SUGGESTED_CUT = 0.2;
export function getCut(state: FinanceState, answers: SetupAnswers): number {
  const path = getPath(state);
  return answers.cut ?? path.ease?.cut ?? (answers.goals.length > 0 && path.goals.length === 0 ? SUGGESTED_CUT : 0);
}

export interface SetupPreview {
  /** The app as it would be, without the goals. */
  state: FinanceState;
  room: MonthRoom;
  plans: GoalPlan[];
  /** Income minus everything a month would take. */
  left: number;
  choices: SetupChoices;
}

/** The part that reads every record: only what changes the month makes it run again. */
export function getSetupMonth(state: FinanceState, data: SetupData, answers: SetupAnswers, today: string = todayIso()) {
  const choices = getMonthChoices(state, data, answers);
  let count = 0;
  const { agreements: _, ...path } = getPath(state);
  let preview = state;
  try {
    preview = applySetup(state, choices, (prefix) => `${prefix}-${(count += 1)}`, today);
  } catch {
    // A name still being typed may match another one; the numbers stay as they were
  }
  const typed = isTyped(state)
    ? {
        bills: answers.added.filter((b) => b.kind !== 'NO' && b.amount > 0).map((b) => ({ name: b.name.trim() || 'Conta', amount: b.kind === 'SHARED' ? round2(b.amount / 2) : b.amount, essential: b.kind !== 'FLEX' })),
        habits: answers.habits.filter((h) => h.amount > 0),
      }
    : path.typed;
  // Averages of what was spent, before any limit
  const room = getMonthRoom({ ...preview, path: { ...path, typed, agreements: [], investing: undefined } }, today);
  const salary = getSalaryTag(state)?.id;
  const salaryIds = new Set(preview.transactions.filter((t) => salary && t.type === 'INCOME' && t.tagIds.includes(salary)).map((t) => t.id));
  const usualIncome = state.preferences.referenceMonthlyIncome || getUsualIncome(preview, salaryIds, data.months) || median(room.history.map((m) => m.income));
  return { choices, preview, room, typed, usualIncome };
}
export type SetupMonth = ReturnType<typeof getSetupMonth>;

export function getSetupPreview(state: FinanceState, data: SetupData, answers: SetupAnswers, month: SetupMonth, today: string = todayIso()): SetupPreview {
  const { income, incomes } = getIncomePlan(state, data, answers, month.usualIncome);
  // What is invested is money that was left: with a goal, all of it can go there
  const chosen = answers.investing ?? (answers.goals.length > 0 ? 0 : undefined);
  const investing = chosen ?? month.room.investing;
  const room = adjustRoom(month.room, { income, investing, limits: answers.limits });
  const { preview } = month;
  const before = getPath(state).ease;
  const cut = getCut(state, answers);
  // The same choice goes on from where it is
  const ease = before && before.cut === cut ? before : makeEase(room, cut, today);
  const free = getFreeAhead({ ease }, room, today);
  const plans = planGoals({ goals: answers.goals, order: answers.order }, free, preview.cofrinhos ?? [], preview.debts, today);
  const left = round2(getFreeIn(free, 1) - plans.reduce((sum, p) => sum + p.now, 0));

  const base = getPath(state);
  const limits = room.habits.filter((h) => h.tagId !== null && h.limit !== h.average).map((h) => ({ tagId: h.tagId!, was: h.average, limit: h.limit }));
  const plain: PathPlan = {
    ...base,
    goals: answers.goals,
    order: answers.order,
    incomeVaries: incomes.some((i) => i.rhythm === 'LOOSE') || undefined,
    payDay: undefined,
    incomes: incomes.length > 0 ? incomes : undefined,
    investing: chosen,
    ease,
    typed: month.typed,
  };
  const path =
    limits.length > 0 || plans.length > 0
      ? withAgreement(plain, {
          month: today.slice(0, 7),
          limits,
          goals: plans.map((p) => ({ goalId: p.goal.id, amount: round2(p.now), end: p.end })),
        })
      : plain;

  return {
    state: preview,
    room,
    plans,
    left,
    choices: {
      ...month.choices,
      ...getBucketLimits(state, preview, data, income),
      path: JSON.parse(JSON.stringify(path)) as PathPlan,
      ...(answers.style ? { preferences: answers.style } : {}),
    },
  };
}

/** The buckets start from what is already spent. Ones defined before only follow the income. */
function getBucketLimits(state: FinanceState, preview: FinanceState, data: SetupData, income: number): Pick<SetupChoices, 'limits'> {
  const { referenceMonthlyIncome: before, budgetMode } = state.preferences;
  if (income <= 0 || income === before) return {};
  if (before > 0) {
    return { limits: { income, mode: budgetMode, amounts: getLimits(state.buckets, budgetMode === 'PERCENT' ? 'SPLIT' : 'KEEP', income, {}) } };
  }
  if (data.months.length === 0) return { limits: { income, mode: 'PERCENT', amounts: getLimits(state.buckets, 'SPLIT', income, {}) } };
  const bucketOf = new Map(preview.transactions.map((t) => [t.id, t.bucketId]));
  const spent: Record<string, number> = {};
  let without = 0;
  for (const [id, item] of data.spending) {
    if (!data.months.includes(item.month)) continue;
    const bucketId = item.bucketId ?? bucketOf.get(id);
    if (bucketId) spent[bucketId] = (spent[bucketId] ?? 0) + item.amount / data.months.length;
    else without += item.amount / data.months.length;
  }
  return { limits: { income, mode: 'AMOUNT', amounts: getLimits(state.buckets, 'SPENT', income, spent, round2(without)) } };
}
