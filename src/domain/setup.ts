import { findPeopleTag, getTagSuggestions, PEOPLE_TAG, type TagSuggestion } from './bankCategories';
import { classifyMonthTransactions, round2, shiftMonth } from './calculations';
import { getNameOwner, renameCofrinho } from './cofrinhos';
import { getIncomeSources, type LooseReceipt } from './incomes';
import { todayIso } from './localDate';
import { hasNoPayee, normalizeMerchantKey } from './merchantNormalizer';
import { groupByPayee, type PayeeGroup } from './payeeGroups';
import { getPayeeText, getRecurrenceSuggestions, type RecurrenceSuggestion } from './recurrences';
import type { BudgetAllocationMode, FinanceState, IncomePlan, MerchantMemoryEntry, PathPlan, RecurringTemplate, Tag, Transaction, UserPreferences } from './types';

export interface SetupIncome extends PayeeGroup {
  isSalary: boolean;
}

export interface SetupData {
  suggestions: TagSuggestion[];
  /** Spending the bank does not explain, largest total first. */
  unknown: PayeeGroup[];
  incomes: SetupIncome[];
  /** Who pays again and again, and the receipts out of that. */
  sources: IncomePlan[];
  loose: LooseReceipt[];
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

/** Purchases that already had a tag, and change to another one or to none. */
export interface TagMove {
  from: string;
  to: string | null;
  transactionIds: string[];
}

/** The two halves of a transfer between accounts of the user, or the only one known; or a payment that is not one. */
export interface TransferChoice {
  ids: string[];
  isOwn: boolean;
}

/** What the user confirmed. A step that was skipped is absent. */
export interface SetupChoices {
  /** Only the tags were looked over: the first steps stay where they are. */
  onlyTags?: true;
  /** Without a name, the cofrinho keeps the one it has. */
  cofrinhos?: { id: string; name?: string; isMine: boolean; cdiPercent: number | null }[];
  transfers?: TransferChoice[];
  /** Tags that do not exist yet, used by the choices below. */
  newTags?: Pick<Tag, 'id' | 'name' | 'color'>[];
  tags?: TagChoice[];
  moves?: TagMove[];
  recurrences?: {
    accepted: string[];
    refused: string[];
    /** What each accepted one is, by its key. */
    kinds?: Record<string, BillKind>;
    /** Bills confirmed before, by their id. */
    known?: Record<string, BillKind>;
    /** New names of both, by the same key or id. */
    names?: Record<string, string>;
    /** Typed by hand: the bank does not show them. */
    added?: { name: string; amount: number; kind: BillKind }[];
  };
  limits?: { income: number; mode: BudgetAllocationMode; amounts: Record<string, number> };
  path?: PathPlan;
  preferences?: Partial<Pick<UserPreferences, 'firstRoute' | 'creditCardReferenceMode' | 'spendingView' | 'startHidden' | 'roundTotals' | 'syncOnOpen' | 'userName'>>;
}

/** Shared is with one more person, half each. NO is not a bill of every month. */
export type BillKind = 'ESSENTIAL' | 'FLEX' | 'SHARED' | 'NO';
export const BILL_KINDS: readonly BillKind[] = ['ESSENTIAL', 'FLEX', 'SHARED', 'NO'];

function withKind<T extends Partial<RecurringTemplate>>(rec: T, kind: BillKind | undefined): T {
  if (!kind) return rec;
  if (kind === 'NO') return { ...rec, enabled: false };
  const { share, ...rest } = rec;
  // A share already described, with the person and the parts, stays as it is
  return {
    ...(rest as T),
    essential: kind !== 'FLEX',
    enabled: true,
    ...(kind === 'SHARED' ? { share: share ?? { parts: 2, settle: 'I_PAY' as const } } : {}),
  };
}
export const getBillKind = (rec: Pick<RecurringTemplate, 'enabled' | 'essential' | 'share'>): BillKind =>
  !rec.enabled ? 'NO' : rec.share ? 'SHARED' : rec.essential ? 'ESSENTIAL' : 'FLEX';

/** Another name for the user, still recognised by the one the bank uses. */
function withName<T extends Pick<RecurringTemplate, 'description' | 'match'>>(rec: T, name: string | undefined): T {
  const description = name?.trim();
  if (!description || description === rec.description) return rec;
  const isMatched = rec.match?.tagId || rec.match?.names?.length;
  return { ...rec, description, match: isMatched ? rec.match : { names: [getPayeeText(rec.description)] } };
}

export type LimitMode = 'KEEP' | 'SPENT' | 'SPLIT';

const SALARY_CATEGORY = '0101';
const SALARY_WORDS = /\b(salario|folha de pagamento|proventos|pro ?labore)\b/;
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Everything the app can suggest from what the bank sent. Changes nothing. */
export function getSetupData(state: FinanceState, today: string = todayIso()): SetupData {
  const now = today.slice(0, 7);
  const suggestions = getTagSuggestions(findPeopleTag(state.tags) ? state : { ...state, tags: [...state.tags, PEOPLE_TAG] });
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
    unknown: groupByPayee(expenses.filter(({ tx }) => isOpen(tx) && !suggested.has(tx.id))).map(({ items: _, ...g }) => g),
    incomes: groupByPayee(incomes).map(({ items, ...group }) => ({
      ...group,
      isSalary: items.some((t) => t.bankCategory?.startsWith(SALARY_CATEGORY) || SALARY_WORDS.test(plain(t.description))),
    })),
    ...getIncomeSources(state, today),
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

export function applyTransfers(state: FinanceState, choices: TransferChoice[]): FinanceState {
  const byId = new Map(choices.flatMap((c) => c.ids.map((id) => [id, c] as const)));
  const transactions = state.transactions.map((tx): Transaction => {
    const choice = byId.get(tx.id);
    if (!choice || tx.type === 'TRANSFER') return tx;
    const { transferPairId: _pair, review, ...rest } = tx;
    const partner = choice.isOwn ? choice.ids.find((id) => id !== tx.id) : undefined;
    return {
      ...rest,
      ...(partner ? { transferPairId: partner } : {}),
      ...(review === 'POSSIBLE_13TH' ? { review } : {}),
      isInternalTransfer: choice.isOwn,
      cashFlowCategory: choice.isOwn ? 'INTERNAL' : tx.type === 'EXPENSE' ? 'CONSUMPTION' : undefined,
      ...(choice.isOwn ? { bucketId: null } : {}),
      userSetFields: [...new Set([...(tx.userSetFields ?? []), 'isInternalTransfer' as const])],
    };
  });
  return { ...state, transactions };
}

function addTags(state: FinanceState, list: NonNullable<SetupChoices['newTags']>): FinanceState {
  const taken = new Set(state.tags.map((t) => plain(t.name.trim())));
  const tags = [...state.tags];
  for (const tag of list) {
    if (tags.some((t) => t.id === tag.id)) continue;
    const name = plain(tag.name.trim());
    if (taken.has(name)) throw new SetupError(`Já existe uma tag "${tag.name}".`);
    taken.add(name);
    tags.push({ ...tag, name: tag.name.trim(), scope: 'EXPENSE' });
  }
  return { ...state, tags };
}

function applyMoves(state: FinanceState, moves: TagMove[], now: string): FinanceState {
  const byId = new Map(moves.flatMap((m) => m.transactionIds.map((id) => [id, m] as const)));
  if (moves.some((m) => m.to !== null && !state.tags.some((t) => t.id === m.to))) throw new SetupError('Tag não encontrada.');
  const learned = new Map<string, MerchantMemoryEntry | null>();
  const transactions = state.transactions.map((tx) => {
    const move = byId.get(tx.id);
    // Changed somewhere else meanwhile
    if (!move || !tx.tagIds.includes(move.from)) return tx;
    const tagIds = [...new Set(tx.tagIds.flatMap((id) => (id === move.from ? (move.to ? [move.to] : []) : [id])))];
    const merchantKey = normalizeMerchantKey(tx.description);
    if (merchantKey.length >= 3 && !hasNoPayee(tx.description)) {
      learned.set(
        `${tx.type}|${merchantKey}`,
        tagIds.length > 0 ? { merchantKey, transactionType: tx.type, sampleDescription: tx.description, bucketId: tx.bucketId, tagIds, updatedAt: now } : null
      );
    }
    return { ...tx, tagIds, userSetFields: [...new Set([...(tx.userSetFields ?? []), 'tagIds' as const])] };
  });
  const kept = (state.merchantMemory ?? []).filter((m) => !learned.has(`${m.transactionType}|${m.merchantKey}`));
  return { ...state, transactions, merchantMemory: [...[...learned.values()].filter((m) => m !== null), ...kept] };
}

/** The state with every confirmed choice. All of it or, if something does not match, nothing. */
export function applySetup(
  state: FinanceState,
  choices: SetupChoices,
  makeId: (prefix: string) => string,
  today: string = todayIso()
): FinanceState {
  // First of all: what is a transfer is neither a bill nor an income
  const base = choices.transfers ? applyTransfers(state, choices.transfers) : state;
  // Asked before the tags change, so that the keys are the ones the screen showed
  const repeated = choices.recurrences ? getRecurrenceSuggestions(base, today) : [];
  let next: FinanceState = { ...base, ...(choices.onlyTags ? {} : { setup: 'DONE' as const }) };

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
  if (choices.newTags) next = addTags(next, choices.newTags);
  if (choices.tags) next = applyTags(next, choices.tags, new Date().toISOString());
  if (choices.moves) next = applyMoves(next, choices.moves, new Date().toISOString());
  if (choices.recurrences) {
    const { accepted, refused, kinds = {}, known = {}, names = {}, added = [] } = choices.recurrences;
    const created = repeated
      .filter((s) => accepted.includes(s.key))
      .map((s) => withName(withKind({ id: makeId('rec'), ...toRecurrence(s, next) }, kinds[s.key]), names[s.key]));
    const account = next.accounts.find((a) => a.type !== 'CREDIT_CARD') ?? next.accounts[0];
    if (added.length > 0 && !account) throw new SetupError('Cadastre uma conta antes de gravar contas fixas.');
    const typed = added.map((b): RecurringTemplate =>
      withKind<RecurringTemplate>(
        {
          id: makeId('rec'), description: b.name, amount: round2(b.amount), type: 'EXPENSE', accountId: account.id, bucketId: null,
          tagIds: [], cashFlowCategory: 'CONSUMPTION', enabled: true, frequency: 'MONTHLY',
        },
        b.kind
      )
    );
    // Only what changed: opening and closing the setup must not touch a bill
    const kept = next.recurrences.map((rec) => withName(known[rec.id] && known[rec.id] !== getBillKind(rec) ? withKind(rec, known[rec.id]) : rec, names[rec.id]));
    next.recurrences = [...created, ...typed, ...kept];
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
  if (choices.path) next.path = choices.path;
  if (choices.preferences) next.preferences = { ...next.preferences, ...choices.preferences };
  if (!choices.onlyTags) delete next.setupDraft;
  return next;
}
