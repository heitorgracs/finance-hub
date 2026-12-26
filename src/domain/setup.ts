import { getTagSuggestions, type TagSuggestion } from './bankCategories';
import { classifyMonthTransactions, round2, shiftMonth } from './calculations';
import { getNameOwner, renameCofrinho } from './cofrinhos';
import { todayIso } from './localDate';
import { hasNoPayee, normalizeMerchantKey } from './merchantNormalizer';
import { getFullPayeeName, getPayeeText, getRecurrenceSuggestions, type RecurrenceSuggestion } from './recurrences';
import type { BudgetAllocationMode, FinanceState, MerchantMemoryEntry, RecurringTemplate, Transaction } from './types';

/** Payments to, or receipts from, the same name. */
export interface SetupGroup {
  key: string;
  name: string;
  ids: string[];
  total: number;
  /** Months it appears in. */
  months: number;
  lastDate: string;
}

export interface SetupIncome extends SetupGroup {
  isSalary: boolean;
}

export interface SetupData {
  suggestions: TagSuggestion[];
  /** Spending the bank does not explain, largest total first. */
  unknown: SetupGroup[];
  incomes: SetupIncome[];
  recurrences: RecurrenceSuggestion[];
  /** Every purchase and what of it is the user's, with what is already chosen. */
  spending: Map<string, { amount: number; month: string; tagId: string | null; bucketId: string | null }>;
  /** Up to three whole months, the ones averages are made of. */
  months: string[];
}

export interface TagChoice {
  tagId: string;
  /** Null leaves the bucket as it is. */
  bucketId: string | null;
  transactionIds: string[];
  /** Also use it for the next ones with the same name. */
  remember: boolean;
}

/** What the user confirmed. A step that was skipped is absent. */
export interface SetupChoices {
  /** Without a name, the cofrinho keeps the one it has. */
  cofrinhos?: { id: string; name?: string; isMine: boolean; cdiPercent: number | null }[];
  tags?: TagChoice[];
  recurrences?: { accepted: string[]; refused: string[] };
  limits?: { income: number; mode: BudgetAllocationMode; amounts: Record<string, number> };
}

export type LimitMode = 'KEEP' | 'SPENT' | 'SPLIT';

const SALARY_CATEGORY = '0101';
const SALARY_WORDS = /\b(salario|folha de pagamento|proventos|pro ?labore)\b/;
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function groupByName(list: { tx: Transaction; amount: number }[]): (SetupGroup & { items: Transaction[] })[] {
  const groups = new Map<string, SetupGroup & { items: Transaction[] }>();
  for (const { tx, amount } of list) {
    // Without a name, two payments may be to different people
    const isNameless = hasNoPayee(tx.description);
    const text = tx.bankPayee ? normalizeMerchantKey(tx.bankPayee) : isNameless ? '' : getPayeeText(tx.description);
    const key = text || tx.id;
    const group = groups.get(key) ?? { key, name: '', ids: [], total: 0, months: 0, lastDate: '', items: [] };
    group.ids.push(tx.id);
    group.items.push(tx);
    group.total = round2(group.total + amount);
    if (tx.date > group.lastDate) {
      group.lastDate = tx.date;
      group.name = isNameless ? (tx.bankPayee ?? tx.description) : getFullPayeeName(tx);
    }
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, months: new Set(g.items.map((t) => t.date.slice(0, 7))).size }))
    .sort((a, b) => b.total - a.total);
}

/** Everything the app can suggest from what the bank sent. Changes nothing. */
export function getSetupData(state: FinanceState, today: string = todayIso()): SetupData {
  const now = today.slice(0, 7);
  const suggestions = getTagSuggestions(state);
  const suggested = new Set(suggestions.flatMap((s) => s.transactionIds));
  const all = [...new Set(state.transactions.map((t) => t.date.slice(0, 7)))]
    .filter((month) => month <= now)
    .sort()
    .flatMap((month) => classifyMonthTransactions(state, month).map((item) => ({ ...item, month })))
    .filter(({ tx }) => tx.date <= today);
  const isOpen = (tx: Transaction) =>
    tx.tagIds.length === 0 && !tx.review && !tx.reserveUse && !tx.userSetFields?.includes('tagIds');

  const expenses = all.filter((item) => item.kind === 'EXPENSE');
  const incomes = all.filter((item) => item.kind === 'INCOME' && item.tx.type === 'INCOME' && isOpen(item.tx));
  const firstDay = all.map(({ tx }) => tx.date).sort()[0] ?? today;
  // The first month usually starts in the middle, because the bank sends a number of days
  const firstWhole = firstDay.endsWith('-01') ? firstDay.slice(0, 7) : shiftMonth(firstDay.slice(0, 7), 1);

  return {
    suggestions,
    unknown: groupByName(expenses.filter(({ tx }) => isOpen(tx) && !suggested.has(tx.id))).map(({ items: _, ...g }) => g),
    incomes: groupByName(incomes).map(({ items, ...group }) => ({
      ...group,
      isSalary: items.some((t) => t.bankCategory?.startsWith(SALARY_CATEGORY) || SALARY_WORDS.test(plain(t.description))),
    })),
    recurrences: getRecurrenceSuggestions(state, today),
    spending: new Map(
      expenses.map(({ tx, amount, month, tagIds, bucketId }) => [tx.id, { amount, month, tagId: tagIds[0] ?? null, bucketId }])
    ),
    months: [3, 2, 1].map((back) => shiftMonth(now, -back)).filter((month) => month >= firstWhole),
  };
}

/** What a usual month brings, from the receipts chosen as salary. */
export function getUsualIncome(state: FinanceState, ids: ReadonlySet<string>, months: string[]): number {
  const totals = months
    .map((month) =>
      state.transactions
        .filter((t) => ids.has(t.id) && t.date.startsWith(month))
        .reduce((sum, t) => sum + t.amount, 0)
    )
    .filter((total) => total > 0)
    .sort((a, b) => a - b);
  if (totals.length === 0) return 0;
  const half = Math.floor(totals.length / 2);
  return round2(totals.length % 2 ? totals[half] : (totals[half - 1] + totals[half]) / 2);
}

/**
 * Limits to start from. What the income leaves after all the spending, also the one still without
 * a bucket, goes to the investment buckets.
 */
export function getLimits(
  buckets: FinanceState['buckets'],
  mode: LimitMode,
  income: number,
  spent: Record<string, number>,
  withoutBucket = 0
): Record<string, number> {
  const byShare = (percent: number) => round2((income * percent) / 100);
  if (mode === 'KEEP') return Object.fromEntries(buckets.map((b) => [b.id, b.targetAmount ?? byShare(b.targetPercent)]));
  if (mode === 'SPLIT') return Object.fromEntries(buckets.map((b) => [b.id, byShare(b.targetPercent)]));
  const limits = Object.fromEntries(
    buckets.filter((b) => b.kind === 'EXPENSE').map((b) => [b.id, Math.ceil((spent[b.id] ?? 0) / 10) * 10])
  );
  const left = Math.max(0, round2(income - withoutBucket - Object.values(limits).reduce((sum, v) => sum + v, 0)));
  const investing = buckets.filter((b) => b.kind === 'INVESTMENT');
  const weight = investing.reduce((sum, b) => sum + b.targetPercent, 0);
  let given = 0;
  investing.forEach((b, i) => {
    const part = weight > 0 ? b.targetPercent / weight : 1 / investing.length;
    limits[b.id] = i === investing.length - 1 ? round2(left - given) : round2(left * part);
    given = round2(given + limits[b.id]);
  });
  return limits;
}

export class SetupError extends Error {}

function toRecurrence(s: RecurrenceSuggestion, state: FinanceState): Omit<RecurringTemplate, 'id'> {
  // The tags were chosen a step before, and the last payment already has them
  const last = state.transactions.find((t) => t.id === s.months.at(-1)!.ids[0]);
  const bucketId = last?.bucketId ?? s.bucketId;
  const kind = state.buckets.find((b) => b.id === bucketId)?.kind;
  return {
    description: s.name,
    amount: s.amount,
    type: 'EXPENSE',
    accountId: s.accountId,
    bucketId,
    tagIds: last?.tagIds ?? s.tagIds,
    cashFlowCategory: kind === 'INVESTMENT' ? 'APORTE' : 'CONSUMPTION',
    enabled: true,
    frequency: 'MONTHLY',
    ...(s.share ? { share: s.share } : {}),
    ...(s.endsOn ? { endsOn: s.endsOn } : {}),
    match: s.match,
  };
}

function applyTags(state: FinanceState, choices: TagChoice[], now: string): FinanceState {
  const byId = new Map<string, TagChoice>();
  for (const choice of choices) {
    if (!state.tags.some((t) => t.id === choice.tagId)) throw new SetupError('Tag não encontrada.');
    if (choice.bucketId && !state.buckets.some((b) => b.id === choice.bucketId)) throw new SetupError('Meta não encontrada.');
    for (const id of choice.transactionIds) byId.set(id, choice);
  }
  const learned = new Map<string, MerchantMemoryEntry>();
  const transactions = state.transactions.map((tx) => {
    const choice = byId.get(tx.id);
    // What was classified meanwhile stays
    if (!choice || tx.tagIds.length > 0) return tx;
    const isExpense = tx.type === 'EXPENSE';
    const bucket = isExpense && !tx.bucketId ? state.buckets.find((b) => b.id === choice.bucketId) : undefined;
    const merchantKey = normalizeMerchantKey(tx.description);
    if (choice.remember && merchantKey.length >= 3 && !hasNoPayee(tx.description)) {
      learned.set(`${tx.type}|${merchantKey}`, {
        merchantKey,
        transactionType: tx.type,
        sampleDescription: tx.description,
        bucketId: isExpense ? choice.bucketId : null,
        tagIds: [choice.tagId],
        updatedAt: now,
      });
    }
    return {
      ...tx,
      tagIds: [choice.tagId],
      ...(bucket
        ? { bucketId: bucket.id, cashFlowCategory: bucket.kind === 'INVESTMENT' ? ('APORTE' as const) : ('CONSUMPTION' as const) }
        : {}),
      userSetFields: [...new Set([...(tx.userSetFields ?? []), 'tagIds' as const, ...(bucket ? ['bucketId' as const] : [])])],
    };
  });
  const kept = (state.merchantMemory ?? []).filter((m) => !learned.has(`${m.transactionType}|${m.merchantKey}`));
  return { ...state, transactions, merchantMemory: [...learned.values(), ...kept] };
}

/** The state with every confirmed choice. All of it or, if something does not match, nothing. */
export function applySetup(
  state: FinanceState,
  choices: SetupChoices,
  makeId: (prefix: string) => string,
  today: string = todayIso()
): FinanceState {
  // Asked before the tags change, so that the keys are the ones the screen showed
  const repeated = choices.recurrences ? getRecurrenceSuggestions(state, today) : [];
  let next: FinanceState = { ...state, setup: 'DONE' };

  if (choices.cofrinhos) {
    const chosen = new Map(choices.cofrinhos.map((c) => [c.id, c]));
    next.cofrinhos = (state.cofrinhos ?? []).map((c) => {
      const choice = chosen.get(c.id);
      if (!choice) return c;
      const { cdiPercent, isMine } = choice;
      return {
        ...renameCofrinho(c, choice.name ?? ''),
        ...(cdiPercent === null ? {} : { cdiPercent, rateLabel: cdiPercent > 0 ? `${cdiPercent}% CDI` : '' }),
        excludeFromTotals: !isMine,
        ownerLabel: isMine ? undefined : c.ownerLabel || 'Terceiros',
        // On for a new one; what was decided about an older one stays
        countYieldAsIncome: isMine && Boolean(c.countYieldAsIncome || (c.needsReview && cdiPercent)),
        needsReview: false,
      };
    });
    for (const c of next.cofrinhos) {
      if (!chosen.get(c.id)?.name?.trim()) continue;
      const owner = getNameOwner(next.cofrinhos, c.id, c.name);
      if (owner) throw new SetupError(`O nome "${c.name}" já é do cofrinho ${owner.name}.`);
    }
  }
  if (choices.tags) next = applyTags(next, choices.tags, new Date().toISOString());
  if (choices.recurrences) {
    const { accepted, refused } = choices.recurrences;
    const created = repeated.filter((s) => accepted.includes(s.key)).map((s) => ({ id: makeId('rec'), ...toRecurrence(s, next) }));
    next.recurrences = [...created, ...next.recurrences];
    next.dismissedRecurrences = [...new Set([...(next.dismissedRecurrences ?? []), ...refused])];
  }
  if (choices.limits) {
    const { income, mode, amounts } = choices.limits;
    next.preferences = { ...next.preferences, referenceMonthlyIncome: round2(income), budgetMode: mode };
    next.buckets = next.buckets.map((b) => {
      const amount = amounts[b.id];
      if (amount === undefined) return b;
      return {
        ...b,
        targetAmount: round2(amount),
        ...(mode === 'AMOUNT' && income > 0 ? { targetPercent: round2((amount / income) * 100) } : {}),
      };
    });
  }
  return next;
}
