import { classifyMonthTransactions, getThirdPartyDeposits, round2 } from './calculations';
import { currentMonth, todayIso } from './localDate';
import { normalizeMerchantKey } from './merchantNormalizer';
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
export function getPayeeText(description: string): string {
  return normalizeMerchantKey(
    description.replace(/^\s*pagamento\s+(com\s+qr\s+pix|com\s+pix|de\s+conta|de\s+boleto)\s+/i, '')
  );
}

/** Banks cut long names at different lengths, so the first words are what stays the same. */
const getPayeeKey = (text: string) => text.split(' ').slice(0, 3).join(' ');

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

const getPayeeName = (tx: Transaction) => getPayeeWords(tx).slice(0, 3).join(' ') || tx.description;
export const getFullPayeeName = (tx: Transaction) => getPayeeWords(tx).join(' ') || tx.description;

function getPayments(state: FinanceState, months: string[], today: string, type: 'INCOME' | 'EXPENSE'): Payment[] {
  return months.flatMap((month) =>
    classifyMonthTransactions(state, month).flatMap(({ tx, kind, amount, bucketId, tagIds, covered = 0 }) => {
      if (kind !== type || tx.date > today) return [];
      const text = getPayeeText(tx.description);
      return [{ tx, month, own: amount, total: round2(amount + covered), text, key: getPayeeKey(text), tagIds, bucketId }];
    })
  );
}

function toOccurrences(list: Payment[]): Occurrence[] {
  const byMonth = new Map<string, Payment[]>();
  for (const p of list) byMonth.set(p.month, [...(byMonth.get(p.month) ?? []), p]);
  return [...byMonth]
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
      rec.type === 'EXPENSE' ? all.filter((p) => isMatch(rec, p)).map((p) => p.tx.id) : []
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

  const byPayee = new Map<string, Payment[]>();
  for (const p of free) if (p.key) byPayee.set(p.key, [...(byPayee.get(p.key) ?? []), p]);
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
    for (const id of p.tagIds) byTag.set(id, [...(byTag.get(id) ?? []), p]);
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

function isMatch(rec: RecurringTemplate, p: Payment): boolean {
  if (p.tx.recurrenceId === rec.id || rec.linked?.[p.month] === p.tx.id) return true;
  if (rec.match?.tagId) return p.tagIds.includes(rec.match.tagId);
  const names = rec.match?.names?.length ? rec.match.names : [getPayeeText(rec.description)];
  return names.some((name) => name.length > 1 && ` ${p.text} `.includes(` ${name} `));
}

/** The part of the bill that is the user's. */
export function getOwnAmount(rec: Pick<RecurringTemplate, 'amount' | 'share'>): number {
  if (rec.share?.amount !== undefined) return rec.share.amount;
  return round2(rec.amount / (rec.share?.parts ?? 1));
}

/** What the next bill should cost: the last one, or the middle of the last three when they jump. */
function getExpected(totals: number[], fallback: number): number {
  if (totals.length === 0) return fallback;
  const last = totals.at(-1)!;
  const middle = median(totals.slice(-3));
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
  const payments = {
    INCOME: state.recurrences.some((r) => r.type === 'INCOME') ? getPayments(state, window, today, 'INCOME') : [],
    EXPENSE: getPayments(state, window, today, 'EXPENSE'),
  };
  const given = getGiven(state, payments.EXPENSE);

  return state.recurrences.map((rec) => {
    const parts = rec.share?.parts;
    const found = toOccurrences(payments[rec.type].filter((p) => isMatch(rec, p))).map((m): Occurrence => {
      // Money given to whoever pays the bill is only the user's part of it
      const to = rec.share && given.find((p) => m.ids.includes(p.tx.id))?.to;
      const isPart = to !== undefined || (rec.share?.settle === 'THEY_PAY' && !m.covered);
      if (!isPart || !parts) return m;
      return { ...m, total: round2(m.own * parts), ...(to ? { paidTo: to } : {}) };
    });
    const known = new Map(found.map((m) => [m.month, m]));
    if (rec.share) {
      const usual = getExpected(found.map((m) => m.total), rec.amount);
      const part = getOwnAmount({ amount: usual, share: rec.share });
      for (const p of given) {
        if (!known.has(p.month) && part > 0 && isNear(p.own, part, 0.05)) {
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

const recurringOf = new WeakMap<Transaction[], { today: string; recurrences: unknown; tags: unknown; shares: ReadonlyMap<string, number> }>();

/**
 * Every payment of a confirmed bill, with what it takes from each of its tags. Null while no
 * bill is confirmed: nothing can be told apart yet.
 */
export function getRecurringShares(state: FinanceState, today: string = todayIso()): ReadonlyMap<string, number> | null {
  if (!state.recurrences.some((rec) => rec.type === 'EXPENSE')) return null;
  const known = recurringOf.get(state.transactions);
  if (known?.today === today && known.recurrences === state.recurrences && known.tags === state.tags) return known.shares;
  const now = today.slice(0, 7);
  const first = state.transactions.reduce((min, tx) => (tx.date.slice(0, 7) < min ? tx.date.slice(0, 7) : min), now);
  const months = [now];
  while (months[0] > first) months.unshift(addMonths(months[0], -1));
  const ids = new Set(
    getRecurrenceViews(state, now, months.length, today)
      .filter(({ rec }) => rec.type === 'EXPENSE')
      .flatMap((view) => view.months.flatMap((m) => m.payment?.ids ?? []))
  );
  const tags = new Set(state.tags.map((tag) => tag.id));
  const shares = new Map(
    getPayments(state, months, today, 'EXPENSE')
      .filter((p) => ids.has(p.tx.id))
      .map((p) => [p.tx.id, p.own / Math.max(1, p.tagIds.filter((id) => tags.has(id)).length)])
  );
  recurringOf.set(state.transactions, { today, recurrences: state.recurrences, tags: state.tags, shares });
  return shares;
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
  const installments = new Map<string, number>();
  const last = state.transactions.reduce((max, tx) => {
    const month = tx.installment ? (tx.invoiceMonth ?? tx.date.slice(0, 7)) : '';
    return month > max ? month : max;
  }, now);
  for (let month = addMonths(now, 1); month <= last; month = addMonths(month, 1)) {
    const total = getPayments(state, [month], `${month}-31`, 'EXPENSE')
      .filter((p) => p.tx.installment && !views.some(({ rec }) => (!rec.endsOn || month <= rec.endsOn) && isMatch(rec, p)))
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
