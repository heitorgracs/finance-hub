import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchUpdates, sendUpdatesSeen } from '../data/updates';
import type { SyncUpdate } from '../domain/transactionHistory';

export interface UpdatesApi {
  /** Newest first. */
  updates: SyncUpdate[];
  /** Arrived in an update the user has not opened yet. */
  newTransactionIds: ReadonlySet<string>;
  markUpdatesSeen: () => void;
}

/** What each update brought. Only the server keeps it, so there is none while it is off. */
export function useUpdates(online: boolean, isSyncing: boolean): UpdatesApi {
  const [updates, setUpdates] = useState<SyncUpdate[]>([]);

  const refreshUpdates = useCallback(async () => {
    try {
      setUpdates(await fetchUpdates());
    } catch (err) {
      console.warn('[FinanceHub] Não foi possível ler as atualizações:', err);
    }
  }, []);

  useEffect(() => {
    // Also right after a sync, even one that failed halfway
    if (online && !isSyncing) void refreshUpdates();
  }, [online, isSyncing, refreshUpdates]);

  const markUpdatesSeen = useCallback(() => {
    const ids = updates.filter((u) => !u.seen).map((u) => u.id);
    if (ids.length === 0) return;
    setUpdates((prev) => prev.map((u) => (ids.includes(u.id) ? { ...u, seen: true } : u)));
    sendUpdatesSeen(ids).catch((err: unknown) => {
      console.warn('[FinanceHub] As novidades vão aparecer de novo como não vistas:', err);
    });
  }, [updates]);

  const newTransactionIds = useMemo(
    () =>
      new Set(
        updates.flatMap((u) => (u.seen ? [] : u.events.filter((e) => e.kind === 'ARRIVED').map((e) => e.txId)))
      ),
    [updates]
  );
  return useMemo(
    () => ({ updates, newTransactionIds, markUpdatesSeen }),
    [updates, newTransactionIds, markUpdatesSeen]
  );
}
