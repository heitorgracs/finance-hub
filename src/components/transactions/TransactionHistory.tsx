import React, { useEffect, useState } from 'react';
import { fetchTransactionHistory } from '../../data/updates';
import { describeEvent } from '../../domain/stories/updates';
import type { HistoryEvent } from '../../domain/transactionHistory';
import type { Transaction } from '../../domain/types';
import { formatWhenBR } from '../../utils/format';

const SHOWN = 6;
const HAS_BEGINNING = ['ARRIVED', 'CREATED', 'SPLIT'];

/** What happened to a transaction since it came in. Goes inside a hover tip. */
export function TransactionHistory({ tx, masked }: { tx: Transaction; masked: boolean }) {
  const [events, setEvents] = useState<HistoryEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    fetchTransactionHistory(tx.id)
      .then((list) => current && setEvents(list))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [tx]);

  if (!events && !failed) return null;
  const shown = events?.slice(-SHOWN) ?? [];
  const before = (events?.length ?? 0) - shown.length;
  return (
    <div data-testid="tx-history" className="mt-2.5 space-y-1 border-t border-current/25 pt-2.5">
      <p className="font-medium">Histórico</p>
      {failed && <p className="opacity-75">Não foi possível ler o histórico agora.</p>}
      {events && !HAS_BEGINNING.includes(events[0]?.kind) && (
        <p className="opacity-75">Já estava no app quando o histórico começou.</p>
      )}
      {before > 0 && <p className="opacity-75">{before === 1 ? '1 mudança antes destas' : `${before} mudanças antes destas`}</p>}
      {shown.map((event) => (
        <p key={event.id} className="break-words opacity-75">
          <span className="tabular-nums">{formatWhenBR(event.createdAt)}</span>: {describeEvent(event, masked)}
        </p>
      ))}
    </div>
  );
}
