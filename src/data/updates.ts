import type { HistoryEvent, SyncUpdate } from '../domain/transactionHistory';

async function readJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** An answer without the list, as from an older server, is a failure and not an empty list. */
function asList<T>(value: T[] | undefined): T[] {
  if (!Array.isArray(value)) throw new Error('Resposta sem a lista esperada.');
  return value;
}

/** What arrived comes only by id, and becomes events again here. */
type ListedUpdate = SyncUpdate & { arrived?: string[] };
const withArrived = ({ arrived = [], ...update }: ListedUpdate): SyncUpdate => ({
  ...update,
  events: [
    ...arrived.map(
      (txId): HistoryEvent => ({ id: 0, txId, code: '', kind: 'ARRIVED', updateId: update.id, changes: [], createdAt: update.createdAt })
    ),
    ...update.events,
  ],
});

export const fetchUpdates = async (): Promise<SyncUpdate[]> =>
  asList((await readJson<{ updates?: ListedUpdate[] }>('/api/updates?arrived=ids')).updates).map(withArrived);

export const fetchTransactionHistory = async (id: string): Promise<HistoryEvent[]> =>
  asList((await readJson<{ events?: HistoryEvent[] }>(`/api/transactions/${encodeURIComponent(id)}/history`)).events);

export const sendUpdatesSeen = (ids: string[]): Promise<unknown> =>
  readJson('/api/updates/seen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
