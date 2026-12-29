import React, { useMemo } from 'react';
import type { BucketProgressResult } from '../../domain/calculations';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR } from '../../utils/format';
import { useShortList } from '../ui/ShortList';
import { InlineSelect } from '../ui/InlineSelect';

/** Spending of the month without a bucket, each one with its own picker. */
export function UnassignedList({ progress }: { progress: BucketProgressResult }) {
  const { state, privacyMode: masked, updateTransaction, navigateToTransactions, pushToast } = useFinance();
  const accounts = useMemo(() => new Map(state.accounts.map((a) => [a.id, a])), [state.accounts]);
  const options = state.buckets.map((b) => ({ value: b.id, label: b.name, color: b.color }));
  const list = progress.uncategorizedTransactions;
  const { shown, more } = useShortList(list, 10, 'gastos');
  if (list.length === 0) return null;

  return (
    <section aria-labelledby="uncategorized-heading" data-ref="ORC-06" className="mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-[var(--border-subtle)] pb-3">
        <h2 id="uncategorized-heading" className="text-lg font-medium text-[var(--text-primary)]">
          {list.length === 1 ? 'Um gasto sem meta' : `${list.length} gastos sem meta`}
        </h2>
        <button
          type="button"
          onClick={() => navigateToTransactions({ bucketId: 'UNCATEGORIZED' })}
          className="text-sm text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
        >
          Abrir em Transações
        </button>
      </div>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {shown.map((tx) => {
          const account = accounts.get(tx.accountId);
          return (
            <li
              key={tx.id}
              data-testid="uncategorized-tx-row" data-ref="ORC-06.a"
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2.5 py-2 sm:grid-cols-[minmax(0,1fr)_auto_210px]"
            >
              <div className="min-w-0">
                <p className="truncate text-base text-[var(--text-primary)]">{tx.description}</p>
                <p className="truncate text-sm text-[var(--text-secondary)]">
                  {formatDateBR(tx.date)}
                  {account && ` · ${account.institutionName}${account.name.includes(account.institutionName) ? '' : `, ${account.name}`}`}
                </p>
              </div>
              <span className="text-base font-medium text-[var(--text-primary)] tabular-nums">
                {formatBRL(tx.amount, { decimals: 2, masked })}
              </span>
              <InlineSelect
                value=""
                size="md"
                placeholder="Escolher meta"
                ariaLabel={`Atribuir meta para ${tx.description}`}
                className="col-span-2 w-full sm:col-span-1"
                options={options}
                onChange={(bucketId) => {
                  if (!bucketId) return;
                  updateTransaction(tx.id, { bucketId });
                  pushToast({
                    title: 'Meta atribuída',
                    description: `${tx.description}: ${state.buckets.find((b) => b.id === bucketId)?.name ?? 'Meta'}`,
                    variant: 'success',
                  });
                }}
              />
            </li>
          );
        })}
      </ul>
      {more}
    </section>
  );
}
