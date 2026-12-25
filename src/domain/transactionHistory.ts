import type { FinanceState, Transaction } from './types';

export type HistoryKind =
  | 'ARRIVED' // came from the bank
  | 'CREATED' // written by hand, or by a recurrence
  | 'SPLIT' // part of a divided transaction
  | 'BANK' // the bank changed what it had sent
  | 'APP' // a rule or the memory classified it
  | 'USER'
  | 'DELETED'
  | 'RESTORED'; // the deletion was undone

export type HistoryField =
  | 'description'
  | 'amount'
  | 'date'
  | 'type'
  | 'account'
  | 'invoice'
  | 'bucket'
  | 'tags'
  | 'transfer'
  | 'hidden'
  | 'reserve'
  | 'notes';

export type HistoryValue = string | number | boolean | null;

export interface FieldChange {
  field: HistoryField;
  from: HistoryValue;
  to: HistoryValue;
}

export interface HistoryEvent {
  id: number;
  txId: string;
  code: string;
  kind: HistoryKind;
  /** The update that brought it; null for what the user did. */
  updateId: string | null;
  changes: FieldChange[];
  createdAt: string;
}

/** One click on "sincronizar", even when it asks more than one source. */
export interface SyncUpdate {
  id: string;
  createdAt: string;
  /** Only when it was not a plain update, such as a bank connected for the first time. */
  label: string | null;
  warnings: string[];
  seen: boolean;
  events: HistoryEvent[];
}

/** What only the bank decides. The rest of a change made during an update is the app's own. */
export const BANK_FIELDS: ReadonlySet<HistoryField> = new Set(['description', 'amount', 'date', 'type', 'account', 'invoice']);

type Names = Pick<FinanceState, 'accounts' | 'buckets' | 'tags'>;

/** Names are kept as they were at the time: a tag renamed or deleted later does not change the past. */
function readFields(tx: Transaction, { accounts, buckets, tags }: Names): Record<HistoryField, HistoryValue> {
  return {
    description: tx.description,
    amount: tx.amount,
    date: tx.date,
    type: tx.type,
    account: accounts.find((a) => a.id === tx.accountId)?.name ?? null,
    invoice: tx.invoiceMonth ?? null,
    bucket: buckets.find((b) => b.id === tx.bucketId)?.name ?? null,
    tags: tx.tagIds.map((id) => tags.find((t) => t.id === id)?.name ?? id).join(' e ') || null,
    transfer: tx.isInternalTransfer,
    hidden: tx.isHiddenFromReports,
    reserve: tx.reserveUse ?? null,
    notes: tx.notes || null,
  };
}

const KEYS: Record<HistoryField, keyof Transaction> = {
  description: 'description',
  amount: 'amount',
  date: 'date',
  type: 'type',
  account: 'accountId',
  invoice: 'invoiceMonth',
  bucket: 'bucketId',
  tags: 'tagIds',
  transfer: 'isInternalTransfer',
  hidden: 'isHiddenFromReports',
  reserve: 'reserveUse',
  notes: 'notes',
};
const FIELDS = Object.keys(KEYS) as HistoryField[];

/** Compares the stored values, not the names, so that renaming a tag is not a change here. */
export function getFieldChanges(
  before: Transaction,
  after: Transaction,
  namesBefore: Names,
  namesAfter: Names
): FieldChange[] {
  const plain = (tx: Transaction, field: HistoryField) => JSON.stringify(tx[KEYS[field]] || null);
  const changed = FIELDS.filter((field) => plain(before, field) !== plain(after, field));
  if (changed.length === 0) return [];
  const from = readFields(before, namesBefore);
  const to = readFields(after, namesAfter);
  return changed.map((field) => ({ field, from: from[field], to: to[field] }));
}

/** What a transaction was when it arrived, or when it was deleted. */
export function getSnapshot(tx: Transaction, names: Names): FieldChange[] {
  const values = readFields(tx, names);
  return FIELDS.flatMap((field) =>
    values[field] === null || values[field] === false ? [] : [{ field, from: null, to: values[field] }]
  );
}
