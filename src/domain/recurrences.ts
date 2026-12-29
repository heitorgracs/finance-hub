import { classifyMonthTransactions, getThirdPartyDeposits, readsClassification, round2 } from './calculations';
import { currentMonth, todayIso } from './localDate';
import { normalizeMerchantKey } from './merchantNormalizer';
import { createKeeper, getOrAdd, getTransactionsByMonth, groupBy, keepByState, keepByText } from './stateCache';
import type { FinanceState, RecurrenceShare, RecurringTemplate, Transaction } from './types';

/** How far back the app looks for what repeats. */
const WINDOW = 8;
/** Fewer months than this may be a coincidence. */
const MIN_MONTHS = 3;
const MIN_TAG_MONTHS = 4;

export interface Occurrence {
  month: string;
  /** Day of the first payment of the month. */
  date: string;
  /** What the bill cost, with the part of others when the app knows it. */
  total: number;
  /** What counted as the user's spending. */
  own: number;
  ids: string[];
  /** The user gave their part to this person, who paid the bill. */
  paidTo?: string;
  /** Someone else gave back part of it. */
  covered?: boolean;
}

export interface RecurrenceSuggestion {
  key: string;
  name: string;
  months: Occurrence[];
  amount: number;
  min: number;
  max: number;
  accountId: string;
  bucketId: string | null;
  tagIds: string[];
  match: NonNullable<RecurringTemplate['match']>;
  share?: RecurrenceShare;
  /** Month of the last installment. */
  endsOn?: string;
}

interface Payment {
  tx: Transaction;
  month: string;
  own: number;
  total: number;
  text: string;
  key: string;
  tagIds: string[];
  bucketId: string | null;
}

const addMonths = (month: string, delta: number) => {
  const [year, m] = month.split('-').map(Number);
  const at = year * 12 + m - 1 + delta;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`;
};
const median = (values: number[]) => {
  const list = [...values].sort((a, b) => a - b);
  const half = Math.floor(list.length / 2);
  return list.length % 2 ? list[half] : (list[half - 1] + list[half]) / 2;
};
const dayOf = (date: string) => Number(date.slice(8, 10));
const mostCommon = <T>(values: T[]): T => {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
};
const isNear = (a: number, b: number, tolerance = 0.02) => Math.abs(a - b) <= Math.max(0.05, b * tolerance);

/** The same payee whatever the way it was paid: Pix, QR code, bill or card. */
export const getPayeeText = keepByText((description) =>
  normalizeMerchantKey(
    description.replace(/^\s*pagamento\s+(com\s+qr\s+pix|com\s+pix|de\s+conta|de\s+boleto)\s+/i, '')
  )
);

/** Banks cut long names at different lengths, so the first words are what stays the same. */
const getPayeeKey = keepByText((text) => text.split(' ').slice(0, 3).join(' '));

function getPayeeWords(tx: Transaction): string[] {
  const raw = tx.description
    .replace(/^\s*pagamento\s+(com\s+qr\s+pix|com\s+pix|de\s+conta|de\s+boleto)\s+/i, '')
    .replace(/^\s*pix\s+(enviado\s+(para\s+)?|recebido\s+(de\s+)?)/i, '')
    .replace(/^\s*[a-z]{2,4}\s*\*\s*/i, '')
    .replace(/\b(s[./ ]{0,2}a\.?|ltda\.?|holding|me)(?=\s|$)/gi, ' ');
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length <= 3 ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()));
}

const getPayeeName = (tx: Transaction) => getPayeeWords(tx).slice(0, 3).join(' ').replace(/( (de|do|da|dos|das|em|no|na|e))+$/i, '') || tx.description;
/** The same place whatever the way it was paid, and how to call it. */
export const getPayee = (tx: Transaction) => ({ key: getPayeeKey(getPayeeText(tx.description)), name: getPayeeName(tx) });
export const getFullPayeeName = (tx: Transaction) => getPayeeWords(tx).join(' ') || tx.description;

const keepPayments = createKeeper<Payment[]>();

function getMonthPayments(state: FinanceState, month: string, today: string, type: 'INCOME' | 'EXPENSE'): Payment[] {
  const items = classifyMonthTransactions(state, month);
  return keepPayments(items, [today, type], () =>
    items.flatMap(({ tx, kind, amount, bucketId, tagIds, covered = 0 }) => {
      if (kind !== type || tx.date > today) return [];
      const text = getPayeeText(tx.description);
      return [{ tx, month, own: amount, total: round2(amount + covered), text, key: getPayeeKey(text), tagIds, bucketId }];
    })
  );
}

const getPayments = (state: FinanceState, months: string[], today: string, type: 'INCOME' | 'EXPENSE') =>
  months.flatMap((month) => getMonthPayments(state, month, today, type));

const keepOccurrences = createKeeper<Map<RecurringTemplate, Occurrence[]>>();

interface PaymentIndex {
  byText: Map<string, number[]>;
  /** The names that have each word. */
  byWord: Map<string, string[]>;
  byTag: Map<string, number[]>;
  byRecurrence: Map<string, number[]>;
  byId: Map<string, number>;
}
const keepIndex = createKeeper<PaymentIndex>();

/** Where in the list of the month each name, tag and bill is. */
const indexPayments = (payments: Payment[]): PaymentIndex =>
  keepIndex(payments, [], () => {
    const index: PaymentIndex = { byText: new Map(), byWord: new Map(), byTag: new Map(), byRecurrence: new Map(), byId: new Map() };
    payments.forEach((p, at) => {
      getOrAdd(index.byText, p.text, () => []).push(at);
      for (const id of new Set(p.tagIds)) getOrAdd(index.byTag, id, () => []).push(at);
      if (p.tx.recurrenceId) getOrAdd(index.byRecurrence, p.tx.recurrenceId, () => []).push(at);
      index.byId.set(p.tx.id, at);
    });
    for (const text of index.byText.keys()) {
      for (const word of new Set(text.split(' '))) getOrAdd(index.byWord, word, () => []).push(text);
    }
    return index;
  });

/** What was paid of a bill, one entry for each month that has it. */
function findOccurrences(state: FinanceState, rec: RecurringTemplate, months: string[], today: string): Occurrence[] {
  const tagId = rec.match?.tagId;
  const names = getMatchNames(rec);
  return months.flatMap((month) => {
    const payments = getMonthPayments(state, month, today, rec.type);
    const known = keepOccurrences(payments, [], () => new Map());
    return getOrAdd(known, rec, () => {
      // Same answer as `createMatcher`, without asking every payment of every month
      const { byText, byWord, byTag, byRecurrence, byId } = indexPayments(payments);
      const named = tagId ? (byTag.get(tagId) ?? []) : names.flatMap((name) =>
            (byWord.get(name.split(' ')[0]) ?? []).flatMap((text) => (hasName(text, name) ? byText.get(text)! : []))
          );
      const linked = rec.linked?.[month] === undefined ? undefined : byId.get(rec.linked[month]);
      const places = new Set([...named, ...(byRecurrence.get(rec.id) ?? []), ...(linked === undefined ? [] : [linked])]);
      return toOccurrences([...places].sort((a, b) => a - b).map((at) => payments[at]));
    });
  });
}

function toOccurrences(list: Payment[]): Occurrence[] {
  return [...groupBy(list, (p) => p.month)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, items]) => ({
      month,
      date: items.map((p) => p.tx.date).sort()[0],
      total: round2(items.reduce((sum, p) => sum + p.total, 0)),
      own: round2(items.reduce((sum, p) => sum + p.own, 0)),
      ids: items.map((p) => p.tx.id),
      ...(items.some((p) => p.total > p.own) ? { covered: true } : {}),
    }));
}

const getParts = (part: number, whole: number) => [2, 3, 4].find((n) => isNear(part * n, whole));

/** Bills that were not paid by the user, who gave their part to the person that paid. */
function findPartsGiven(months: Occurrence[], given: (Payment & { to: string })[], window: string[]) {
  const whole = median(months.map((m) => m.total));
  const known = new Set(months.map((m) => m.month));
  return window.flatMap((month) => {
    if (known.has(month)) return [];
    const found = given.find((p) => p.month === month && getParts(p.own, whole));
    if (!found) return [];
    const parts = getParts(found.own, whole)!;
    return [{ month, date: found.tx.date, total: round2(found.own * parts), own: found.own, ids: [found.tx.id], paidTo: found.to, parts }];
  });
}

function getGiven(state: FinanceState, payments: Payment[]) {
  const owners = getThirdPartyDeposits(state);
  if (owners.size === 0) return [];
  return payments.flatMap((p) => {
    const to = owners.get(p.tx.id);
    return to ? [{ ...p, to }] : [];
  });
}

/** What repeats month after month and the user has neither confirmed nor refused. */
export function getRecurrenceSuggestions(state: FinanceState, today: string = todayIso()): RecurrenceSuggestion[] {
  const now = today.slice(0, 7);
  const window = Array.from({ length: WINDOW }, (_, i) => addMonths(now, i - WINDOW + 1));
  const all = getPayments(state, window, today, 'EXPENSE');
  const given = getGiven(state, all);
  const givenIds = new Set(given.map((p) => p.tx.id));
  const refused = new Set(state.dismissedRecurrences ?? []);
  const taken = new Set(
    state.recurrences.flatMap((rec) =>
      rec.type === 'EXPENSE' ? all.filter(createMatcher(rec)).map((p) => p.tx.id) : []
    )
  );
  const free = all.filter((p) => !taken.has(p.tx.id) && !givenIds.has(p.tx.id));
  const isRecent = (months: Occurrence[]) => months.at(-1)!.month >= addMonths(now, -1);
  const used = new Set<string>();
  const found: RecurrenceSuggestion[] = [];

  const build = (key: string, list: Payment[], months: Occurrence[], extra: Partial<RecurrenceSuggestion>) => {
    const last = [...list].sort((a, b) => a.tx.date.localeCompare(b.tx.date)).at(-1)!;
    const totals = months.map((m) => m.total);
    found.push({
      key,
      name: getPayeeName(last.tx),
      months,
      amount: round2(median(totals)),
      min: Math.min(...totals),
      max: Math.max(...totals),
      accountId: mostCommon(list.map((p) => p.tx.accountId)),
      bucketId: last.bucketId,
      tagIds: last.tagIds,
      match: { names: [key] },
      ...extra,
    });
    list.forEach((p) => used.add(p.tx.id));
  };

  const byPayee = groupBy(
    free.filter((p) => p.key),
    (p) => p.key
  );
  for (const [key, list] of byPayee) {
    const paid = toOccurrences(list);
    if (paid.length < 2 || list.length > paid.length * 1.4) continue;
    const parted = findPartsGiven(paid, given, window);
    const months = [...paid, ...parted.map(({ parts: _, ...m }) => m)].sort((a, b) => a.month.localeCompare(b.month));
    if (months.length < MIN_MONTHS || !isRecent(months)) continue;

    const totals = months.map((m) => m.total);
    const spread = (Math.max(...totals) - Math.min(...totals)) / median(totals);
    const days = months.map((m) => dayOf(m.date));
    const isSteady = spread <= 0.25;
    const isSameDay = months.length >= MIN_TAG_MONTHS && spread <= 1 && Math.max(...days) - Math.min(...days) <= 4;
    if (!isSteady && !isSameDay) continue;

    // Installments end: only worth following while there are some left
    const plan = [...list].reverse().find((p) => p.tx.installment)?.tx;
    const latest = list.reduce((a, b) => (a.tx.date > b.tx.date ? a : b)).tx;
    if (plan && latest.installment && latest.installment.current >= latest.installment.total) continue;
    const endsOn = latest.installment
      ? addMonths(latest.date.slice(0, 7), latest.installment.total - latest.installment.current)
      : undefined;

    const covered = paid.find((m) => m.covered && getParts(m.own, m.total));
    const parts = parted[0]?.parts ?? (covered && getParts(covered.own, covered.total));
    build(key, list, months, {
      ...(endsOn ? { endsOn } : {}),
      ...(parts
        ? {
            share: {
              parts,
              ...(parted[0] ? { with: parted[0].paidTo } : {}),
              settle: parted.length === 0 ? 'I_PAY' : 'VARIES',
            },
          }
        : {}),
    });
  }

  // The payee may change while the reason stays, as with a psychologist
  const byTag = new Map<string, Payment[]>();
  for (const p of free) {
    if (used.has(p.tx.id) || p.tx.installment) continue;
    for (const id of p.tagIds) getOrAdd(byTag, id, () => []).push(p);
  }
  for (const [tagId, list] of byTag) {
    const tag = state.tags.find((t) => t.id === tagId);
    const months = toOccurrences(list);
    const payees = new Set(list.map((p) => p.key)).size;
    // Loose purchases share a tag too; here at least one payee has to repeat, and still be around
    const hasRegular = [...new Set(list.map((p) => p.key))].some((key) => {
      const own = toOccurrences(list.filter((p) => p.key === key));
      return own.length >= MIN_MONTHS && isRecent(own);
    });
    if (!tag || months.length < MIN_TAG_MONTHS || !isRecent(months)) continue;
    if (!hasRegular || payees > 3 || payees < 2 || list.length > months.length * 3) continue;
    build(`tag:${tagId}`, list, months, { name: tag.name, match: { tagId } });
  }

  return found.filter((s) => !refused.has(s.key)).sort((a, b) => b.amount - a.amount);
}

/** Tells which payments are of this bill. */
const getMatchNames = (rec: RecurringTemplate): string[] =>
  (rec.match?.names?.length ? rec.match.names : [getPayeeText(rec.description)]).filter((name) => name.length > 1);
/** Whole words only. */
const hasName = (text: string, name: string) => ` ${text} `.includes(` ${name} `);

function createMatcher(rec: RecurringTemplate): (p: Payment) => boolean {
  const tagId = rec.match?.tagId;
  const names = getMatchNames(rec);
  const isNamed = keepByText((text) => names.some((name) => hasName(text, name)));
  return (p) =>
    p.tx.recurrenceId === rec.id ||
    rec.linked?.[p.month] === p.tx.id ||
    (tagId ? p.tagIds.includes(tagId) : isNamed(p.text));
}

/** The part of the bill that is the user's. */
export function getOwnAmount(rec: Pick<RecurringTemplate, 'amount' | 'share'>): number {
  if (rec.share?.amount !== undefined) return rec.share.amount;
  return round2(rec.amount / (rec.share?.parts ?? 1));
}

/** What the next bill should cost: the last one, or the middle of the last three when they jump. */
/** Payments that tell the usual amount of a bill. */
const EXPECTED_FROM = 3;

function getExpected(totals: number[], fallback: number): number {
  if (totals.length === 0) return fallback;
  const last = totals.at(-1)!;
  const middle = median(totals.slice(-EXPECTED_FROM));
  return isNear(last, middle, 0.1) ? last : round2(middle);
}

export type RecurrenceStatus =
  | 'PAID'
  /** Still to come, this month or in the next ones. */
  | 'WAITING'
  /** The month ended without it. */
  | 'MISSING'
  /** Nothing expected: before the first one, after the last, paused, or only from time to time. */
  | 'NONE';

export interface RecurrenceMonth {
  month: string;
  status: RecurrenceStatus;
  payment?: Occurrence;
}

export interface RecurrenceView {
  rec: RecurringTemplate;
  /** The user's part of the month's bill, or of what it should cost while it has not arrived. */
  own: number;
  /** The user's part of the next one, whatever this month cost. */
  usual: number;
  /** Oldest first; the last one is the chosen month. */
  months: RecurrenceMonth[];
  current: RecurrenceMonth;
  /** How much more than the user's part counted as their spending this month. */
  over: number;
}

/** What was paid of a bill, with the whole amount when only the user's part went out. */
function findBills(
  state: FinanceState,
  rec: RecurringTemplate,
  months: string[],
  today: string,
  givenTo: ReadonlyMap<string, string>
): Occurrence[] {
  const parts = rec.share?.parts;
  return findOccurrences(state, rec, months, today).map((m): Occurrence => {
    // Money given to whoever pays the bill is only the user's part of it
    const to = rec.share && m.ids.map((id) => givenTo.get(id)).find((name) => name !== undefined);
    const isPart = to !== undefined || (rec.share?.settle === 'THEY_PAY' && !m.covered);
    if (!isPart || !parts) return m;
    return { ...m, total: round2(m.own * parts), ...(to ? { paidTo: to } : {}) };
  });
}

/** Money given to someone that is the user's part of a bill, recognised by its amount. */
const isPartOf = (given: Payment, part: number) => part > 0 && isNear(given.own, part, 0.05);

/** What the bank sent for each confirmed recurrence, up to `month`. */
export function getRecurrenceViews(
  state: FinanceState,
  month: string,
  count = 6,
  today: string = todayIso()
): RecurrenceView[] {
  const now = today.slice(0, 7);
  // One more window behind tells whether it already existed
  const window = Array.from({ length: count + WINDOW }, (_, i) => addMonths(month, i - count - WINDOW + 1));
  const given = getGiven(state, getPayments(state, window, today, 'EXPENSE'));
  const givenTo = new Map(given.map((p) => [p.tx.id, p.to]));

  return state.recurrences.map((rec) => {
    const parts = rec.share?.parts;
    const found = findBills(state, rec, window, today, givenTo);
    const known = new Map(found.map((m) => [m.month, m]));
    if (rec.share) {
      const usual = getExpected(found.map((m) => m.total), rec.amount);
      const part = getOwnAmount({ amount: usual, share: rec.share });
      for (const p of given) {
        if (!known.has(p.month) && isPartOf(p, part)) {
          known.set(p.month, { month: p.month, date: p.tx.date, total: parts ? round2(p.own * parts) : usual, own: p.own, ids: [p.tx.id], paidTo: p.to });
        }
      }
    }
    const first = [...known.keys()].sort()[0];
    const months = window.slice(-count).map((m): RecurrenceMonth => {
      const payment = known.get(m);
      if (payment) return { month: m, status: 'PAID', payment };
      const isOut = !rec.enabled || rec.frequency === 'SOMETIMES' || (rec.endsOn !== undefined && m > rec.endsOn);
      if (isOut || (m < now && (!first || m < first))) return { month: m, status: 'NONE' };
      if (m < now) return { month: m, status: 'MISSING' };
      return { month: m, status: 'WAITING' };
    });
    const current = months.at(-1)!;
    const history = [...known.values()].sort((a, b) => a.month.localeCompare(b.month));
    const expected = getExpected(history.map((m) => m.total), rec.amount);
    const bill = current.payment?.total ?? expected;
    const own = getOwnAmount({ amount: bill, share: rec.share });
    const extra = rec.share && current.payment ? round2(current.payment.own - own) : 0;
    const usual = getOwnAmount({ amount: expected, share: rec.share });
    return { rec, own, usual, months, current, over: extra > own * 0.05 ? extra : 0 };
  });
}

const sharesByDay = keepByState(
  (_state: FinanceState) => ({
    months: new Map<string, [string, number][]>(),
    parts: new Map<string, number>(),
  }),
  (state) => [...readsClassification(state), state.recurrences, state.tags]
);

/**
 * The payments of confirmed bills in some months, with what each takes from each of its tags. Null
 * while no bill is confirmed: nothing can be told apart yet.
 */
export function getRecurringShares(
  state: FinanceState,
  months: Iterable<string>,
  today: string = todayIso()
): ReadonlyMap<string, number> | null {
  if (!state.recurrences.some((rec) => rec.type === 'EXPENSE')) return null;
  const known = sharesByDay(state);
  const partOf = (rec: RecurringTemplate) => getOrAdd(known.parts, `${today}|${rec.id}`, () => getUsualPart(state, rec, today));
  return new Map(
    [...new Set(months)].flatMap((month) => getOrAdd(known.months, `${today}|${month}`, () => readMonthShares(state, month, today, partOf)))
  );
}

/** The user's part of a shared bill, by its last payments. Same answer as reading the whole history. */
function getUsualPart(state: FinanceState, rec: RecurringTemplate, today: string): number {
  const now = today.slice(0, 7);
  const first = [...getTransactionsByMonth(state).keys()].reduce((min, month) => (month < min ? month : min), now);
  const totals: number[] = [];
  for (let month = now; month >= first && totals.length < EXPECTED_FROM; month = addMonths(month, -1)) {
    const givenTo = new Map(getGiven(state, getPayments(state, [month], today, 'EXPENSE')).map((p) => [p.tx.id, p.to]));
    totals.unshift(...findBills(state, rec, [month], today, givenTo).map((m) => m.total));
  }
  return getOwnAmount({ amount: getExpected(totals, rec.amount), share: rec.share });
}

function readMonthShares(state: FinanceState, month: string, today: string, partOf: (rec: RecurringTemplate) => number) {
  if (month > today.slice(0, 7)) return [];
  const payments = getPayments(state, [month], today, 'EXPENSE');
  const given = getGiven(state, payments);
  const ids = new Set(
    state.recurrences
      .filter((rec) => rec.type === 'EXPENSE')
      .flatMap((rec) => {
        const [found] = findOccurrences(state, rec, [month], today);
        if (found) return found.ids;
        const part = rec.share && given.find((p) => isPartOf(p, partOf(rec)));
        return part ? [part.tx.id] : [];
      })
  );
  const tags = new Set(state.tags.map((tag) => tag.id));
  return payments
    .filter((p) => ids.has(p.tx.id))
    .map((p): [string, number] => [p.tx.id, p.own / Math.max(1, p.tagIds.filter((id) => tags.has(id)).length)]);
}

export interface EssentialCost {
  /** Confirmed bills marked as essential, by the user's part; `endsOn` is the last month. */
  bills: { id: string; name: string; monthly: number; endsOn?: string }[];
  /** Installments already bought that are not one of the bills, by month. */
  installments: Map<string, number>;
}

/** What still has to be paid when everything else stops: essential bills and installments already bought. */
export function getEssentialCost(state: FinanceState, today: string = todayIso()): EssentialCost {
  const now = today.slice(0, 7);
  const views = getRecurrenceViews(state, now, 6, today).filter(
    ({ rec }) => rec.enabled && rec.essential && rec.type === 'EXPENSE' && (!rec.endsOn || rec.endsOn > now)
  );
  const bills = views.map(({ rec, usual, months }) => {
    // Once in a while: spread over the months looked at
    const paid = months.reduce((sum, m) => sum + (m.payment ? getOwnAmount({ amount: m.payment.total, share: rec.share }) : 0), 0);
    return {
      id: rec.id,
      name: rec.description,
      monthly: rec.frequency === 'SOMETIMES' ? round2(paid / months.length) : usual,
      ...(rec.endsOn ? { endsOn: rec.endsOn } : {}),
    };
  });
  const matchers = views.map(({ rec }) => ({ rec, isMatch: createMatcher(rec) }));
  const installments = new Map<string, number>();
  const last = state.transactions.reduce((max, tx) => {
    const month = tx.installment ? (tx.invoiceMonth ?? tx.date.slice(0, 7)) : '';
    return month > max ? month : max;
  }, now);
  for (let month = addMonths(now, 1); month <= last; month = addMonths(month, 1)) {
    const total = getPayments(state, [month], `${month}-31`, 'EXPENSE')
      .filter((p) => p.tx.installment && !matchers.some(({ rec, isMatch }) => (!rec.endsOn || month <= rec.endsOn) && isMatch(p)))
      .reduce((sum, p) => sum + p.own, 0);
    if (total > 0) installments.set(month, round2(total));
  }
  return { bills: bills.filter((b) => b.monthly > 0).sort((a, b) => b.monthly - a.monthly), installments };
}

export interface RecurrenceSummary {
  /** The user's part of the month's bills, with what is still to come. */
  expense: number;
  income: number;
  /** Bills of the month: how many, how many paid and how much is left. */
  bills: number;
  paid: number;
  left: number;
}

export function getRecurrenceSummary(views: RecurrenceView[]): RecurrenceSummary {
  const active = views.filter(
    ({ rec, current }) =>
      rec.enabled &&
      (rec.frequency !== 'SOMETIMES' || current.payment !== undefined) &&
      (rec.endsOn === undefined || current.month <= rec.endsOn)
  );
  const sum = (list: RecurrenceView[]) => round2(list.reduce((total, v) => total + v.own, 0));
  const bills = active.filter((v) => v.rec.type === 'EXPENSE');
  return {
    expense: sum(bills),
    income: sum(active.filter((v) => v.rec.type === 'INCOME')),
    bills: bills.length,
    paid: bills.filter((v) => v.current.payment).length,
    left: sum(bills.filter((v) => !v.current.payment)),
  };
}

/** Date of a payment written by the app: today, or the nearest day of another month. */
export function getLaunchDate(month: string, today: string = todayIso()): string {
  if (month > today.slice(0, 7)) return `${month}-01`;
  if (month === today.slice(0, 7)) return today;
  const [y, m] = month.split('-').map(Number);
  return `${month}-${new Date(y, m, 0).getDate()}`;
}

/** Payments of a month that could be the missing one, the closest amounts first. */
export function getRecurrenceCandidates(
  state: FinanceState,
  month: string,
  rec: Pick<RecurringTemplate, 'amount' | 'share' | 'type'>,
  today: string = todayIso()
): Transaction[] {
  if (month > currentMonth(new Date(`${today}T12:00:00`))) return [];
  const own = getOwnAmount(rec);
  const distance = (p: Payment) => Math.min(Math.abs(p.total - rec.amount), Math.abs(p.own - own));
  return getPayments(state, [month], today, rec.type)
    .sort((a, b) => (rec.amount > 0 ? distance(a) - distance(b) : b.tx.date.localeCompare(a.tx.date)))
    .slice(0, 12)
    .map((p) => p.tx);
}
