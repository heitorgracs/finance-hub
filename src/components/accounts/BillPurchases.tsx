import React from 'react';
import type { CreditCardBillWithPayments } from '../../domain/calculations';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { Button } from '../ui/DataTableControls';

export interface BillPurchasesProps {
  bill: CreditCardBillWithPayments;
  includeIgnored: boolean;
  onToggleIgnored: () => void;
}

/** What makes up a bill, largest column on the right. */
export function BillPurchases({ bill, includeIgnored, onToggleIgnored }: BillPurchasesProps) {
  const { state, privacyMode: masked, navigateToTransactions } = useFinance();
  const shown = bill.transactions.filter(
    (tx) => includeIgnored || (!tx.isHiddenFromReports && !tx.isInternalTransfer)
  );

  return (
    <div data-ref="FAT-05.b" className="pb-4 pt-1 sm:pl-[44px]">
      {shown.length === 0 ? (
        <p className="py-[7px] text-sm text-[var(--text-secondary)]">Nenhuma compra nesta fatura.</p>
      ) : (
        <table className="w-full table-fixed text-left text-sm">
          {/* The hidden header gives the columns no width */}
          <colgroup>
            <col className="w-16" />
            <col />
            <col className="w-[170px] max-sm:hidden" />
            <col className="w-[170px] max-sm:hidden" />
            <col className="w-28 sm:w-32" />
          </colgroup>
          <thead className="sr-only">
            <tr>
              <th>Data</th>
              <th>Compra</th>
              <th className="max-sm:hidden">Meta</th>
              <th className="max-sm:hidden">Tag</th>
              <th>Valor</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((tx) => {
              const ignored = tx.isHiddenFromReports || tx.isInternalTransfer;
              const bucket = state.buckets.find((b) => b.id === tx.bucketId);
              const tags = tx.tagIds.flatMap((id) => state.tags.find((t) => t.id === id)?.name ?? []);
              const facts = [
                tx.installment && `Parcela ${tx.installment.current} de ${tx.installment.total}`,
                tx.isHiddenFromReports && 'Ignorada',
                tx.isInternalTransfer && 'Transferência interna',
                tx.notes,
              ].filter(Boolean);
              return (
                <tr
                  key={tx.id}
                  className={cn(
                    'align-baseline transition-colors hover:bg-[var(--bg-subtle)]',
                    ignored && 'text-[var(--text-tertiary)]'
                  )}
                >
                  <td className="whitespace-nowrap py-2 text-xs text-[var(--text-tertiary)] tabular-nums">
                    {formatDateBR(tx.date)}
                  </td>
                  <td className="py-2 pr-3">
                    <p className="truncate" title={tx.description}>
                      {tx.description}
                    </p>
                    {facts.length > 0 && (
                      <p className="truncate text-xs text-[var(--text-tertiary)]">{facts.join(' · ')}</p>
                    )}
                  </td>
                  <td className="truncate py-2 pr-3 text-xs text-[var(--text-secondary)] max-sm:hidden">
                    {bucket?.name ?? 'Sem meta'}
                  </td>
                  <td className="truncate py-2 pr-3 text-xs text-[var(--text-secondary)] max-sm:hidden">
                    {tags.join(', ')}
                  </td>
                  <td
                    className={cn(
                      'whitespace-nowrap py-2 text-right tabular-nums',
                      tx.type === 'INCOME' && !ignored && 'text-[var(--semantic-income)]'
                    )}
                  >
                    {formatBRL(tx.type === 'INCOME' ? -tx.amount : tx.amount, { decimals: 2, masked })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {bill.ignoredCount > 0 ? (
          <button
            type="button"
            role="switch"
            aria-checked={includeIgnored}
            onClick={onToggleIgnored}
            data-testid="invoice-toggle-ignored"
            className="inline-flex items-center gap-2.5 rounded-[6px] text-left text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span
              className={cn(
                'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
                includeIgnored ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
              )}
            >
              <span
                className={cn(
                  'inline-block h-3 w-3 rounded-full bg-[var(--bg-canvas)] transition-transform',
                  includeIgnored ? 'translate-x-3.5' : 'translate-x-0.5'
                )}
              />
            </span>
            Mostrar {bill.ignoredCount} fora da soma, {formatBRL(bill.ignoredAmount, { decimals: 2, masked })}
          </button>
        ) : (
          <span />
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigateToTransactions({ accountId: bill.accountId, includeHidden: includeIgnored })}
        >
          Ver em Transações
        </Button>
      </div>
    </div>
  );
}
