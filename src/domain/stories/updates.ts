import { formatBRL, formatDateBR, formatMonthShort } from '../../utils/format';
import { round2 } from '../calculations';
import type { FieldChange, HistoryEvent, HistoryField, SyncUpdate } from '../transactionHistory';
import type { FinanceState, Transaction } from '../types';

export interface BankChange {
  tx: Transaction;
  changes: FieldChange[];
}

export interface UpdateNews {
  incoming: Transaction[];
  outgoing: Transaction[];
  /** Between own accounts, or left out of the reports: in no sum of the app. */
  own: Transaction[];
  /** Dated after today, such as the next instalments of a purchase: not in the sums yet. */
  future: Transaction[];
  changed: BankChange[];
  /** Arrived and were deleted since. */
  gone: number;
  /** How many the bank sent, whatever became of them. */
  arrived: number;
  incomingSum: number;
  outgoingSum: number;
}

/** What the updates brought, with each transaction as it is today. */
export function getUpdateNews(state: FinanceState, updates: SyncUpdate[], today: string): UpdateNews {
  const events = updates.flatMap((u) => u.events);
  const byId = new Map(state.transactions.map((tx) => [tx.id, tx]));
  // A divided transaction is now its parts, which may have been divided again
  const current = (id: string): Transaction[] => {
    const tx = byId.get(id);
    if (tx) return [tx];
    return state.transactions.filter((t) => t.splitParentId === id || t.splitParentId?.startsWith(`${id}-split-`));
  };

  const arrivedIds = [...new Set(events.filter((e) => e.kind === 'ARRIVED').map((e) => e.txId))];
  const arrived = arrivedIds.flatMap(current).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const isOwn = (tx: Transaction) => tx.isInternalTransfer || tx.isHiddenFromReports || tx.type === 'TRANSFER';
  const counted = arrived.filter((tx) => !isOwn(tx) && tx.date <= today);
  const incoming = counted.filter((tx) => tx.type === 'INCOME');
  const outgoing = counted.filter((tx) => tx.type === 'EXPENSE');

  // More than one change to the same field: from the first value to the last
  const changes = new Map<string, Map<HistoryField, FieldChange>>();
  for (const event of [...events].sort((a, b) => a.id - b.id)) {
    if (event.kind !== 'BANK' || arrivedIds.includes(event.txId)) continue;
    const fields = changes.get(event.txId) ?? new Map<HistoryField, FieldChange>();
    for (const c of event.changes) fields.set(c.field, { ...c, from: fields.get(c.field)?.from ?? c.from });
    changes.set(event.txId, fields);
  }
  const sum = (list: Transaction[]) => round2(list.reduce((acc, tx) => acc + tx.amount, 0));
  return {
    incoming,
    outgoing,
    own: arrived.filter(isOwn),
    future: arrived.filter((tx) => !isOwn(tx) && tx.date > today),
    changed: [...changes].flatMap(([id, fields]) => {
      const tx = byId.get(id);
      return tx ? [{ tx, changes: [...fields.values()] }] : [];
    }),
    gone: arrivedIds.filter((id) => current(id).length === 0).length,
    arrived: arrivedIds.length,
    incomingSum: sum(incoming),
    outgoingSum: sum(outgoing),
  };
}

/** Transactions that arrived and transactions the bank changed. */
export function countNews(update: SyncUpdate): number {
  return new Set(update.events.filter((e) => e.kind === 'ARRIVED' || e.kind === 'BANK').map((e) => e.txId)).size;
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

export function getNewsHeadline({ arrived, changed }: Pick<UpdateNews, 'arrived' | 'changed'>): string {
  if (arrived > 0) return arrived === 1 ? 'Entrou 1 lançamento novo' : `Entraram ${arrived} lançamentos novos`;
  if (changed.length > 0) {
    return `Nada novo, e o banco mudou ${count(changed.length, '1 lançamento', 'lançamentos')}`;
  }
  return 'Nada novo';
}

/** One line for an older update. */
export function getNewsSummary(update: SyncUpdate): string {
  const ids = (kind: HistoryEvent['kind']) => new Set(update.events.filter((e) => e.kind === kind).map((e) => e.txId));
  const arrived = ids('ARRIVED');
  const changed = [...ids('BANK')].filter((id) => !arrived.has(id)).length;
  const facts = [
    arrived.size > 0 && count(arrived.size, '1 novo', 'novos'),
    changed > 0 && count(changed, '1 mudou no banco', 'mudaram no banco'),
  ].filter(Boolean);
  return facts.length > 0 ? facts.join(', ') : 'nada novo';
}

const TYPES: Record<string, string> = { INCOME: 'entrada', EXPENSE: 'saída', TRANSFER: 'transferência' };

export function formatChangeValue({ field }: FieldChange, value: FieldChange['to'], masked: boolean): string {
  if (typeof value === 'number') return formatBRL(value, { decimals: 2, masked });
  if (typeof value !== 'string') return 'vazio';
  if (field === 'date') return formatDateBR(value);
  if (field === 'invoice') return formatMonthShort(value);
  if (field === 'type') return TYPES[value] ?? value;
  return value;
}

const FIELD_NAMES: Record<HistoryField, string> = {
  description: 'o nome',
  amount: 'o valor',
  date: 'a data',
  type: 'o tipo',
  account: 'a conta',
  invoice: 'a fatura',
  bucket: 'a meta',
  tags: 'a tag',
  transfer: '',
  hidden: '',
  reserve: '',
  notes: '',
};

const RESERVE: Record<string, string> = {
  SPENDING: 'marcou como gasto seu',
  DEBT: 'marcou como dívida paga',
  TRANSFER: 'marcou como só transferência',
};

function describeChange(change: FieldChange, masked: boolean): string {
  const { field, from, to } = change;
  if (field === 'transfer') return to ? 'marcou como transferência interna' : 'desmarcou a transferência interna';
  if (field === 'hidden') return to ? 'ocultou dos relatórios' : 'voltou a mostrar nos relatórios';
  if (field === 'reserve') return typeof to === 'string' ? RESERVE[to] : 'tirou o motivo da reserva';
  if (field === 'notes') return 'mudou a anotação';
  const name = FIELD_NAMES[field];
  if (from === null) return `pôs ${name} ${formatChangeValue(change, to, masked)}`;
  if (to === null) return `tirou ${name} ${formatChangeValue(change, from, masked)}`;
  return `mudou ${name} de ${formatChangeValue(change, from, masked)} para ${formatChangeValue(change, to, masked)}`;
}

/** One thing that happened to a transaction, in a few words. */
export function describeEvent(event: HistoryEvent, masked: boolean): string {
  const { kind, changes } = event;
  const said = (who: string) => `${who} ${changes.map((c) => describeChange(c, masked)).join(', ')}`;
  switch (kind) {
    case 'ARRIVED': {
      const given = (['bucket', 'tags'] as const).flatMap((field) => {
        const value = changes.find((c) => c.field === field)?.to;
        return value ? [`${field === 'bucket' ? 'meta' : 'tag'} ${value}`] : [];
      });
      return `Chegou do banco${given.length > 0 ? `, já com ${given.join(' e ')}` : ''}`;
    }
    case 'CREATED':
      return 'Criado no app';
    case 'SPLIT':
      return `Virou uma parte de ${event.code.split('.')[0]}`;
    case 'DELETED':
      return 'Excluído';
    case 'RESTORED':
      return 'Exclusão desfeita';
    case 'BANK':
      return said('O banco');
    case 'APP':
      return said('O app');
    default:
      return said('Você');
  }
}
