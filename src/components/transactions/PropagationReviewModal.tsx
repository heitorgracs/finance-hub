import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Sparkles } from 'lucide-react';
import {
  useFinance,
  type PendingMemorySuggestion,
  type PropagationRowOverride,
} from '../../store/FinanceContext';
import { replacePrimaryTag } from '../../domain/replacePrimaryTag';
import { getTagsFor, getTransactionDirection } from '../../domain/classification';
import type { Transaction } from '../../domain/types';
import { Modal } from '../ui/MotionPrimitives';
import { Badge, Button } from '../ui/DataTableControls';
import { Checkbox } from '../ui/Checkbox';
import { InlineSelect } from '../ui/InlineSelect';
import { InstitutionBadge } from '../ui/InstitutionBadge';
import {
  cn,
  formatBRL,
  formatDateBR,
  formatMonthList,
  formatMonthShort,
  MASKED_CURRENCY,
} from '../../utils/format';

const PAGE_SIZE = 50;

export interface PropagationReviewModalProps {
  open: boolean;
  onClose: () => void;
  suggestion: PendingMemorySuggestion | null;
}

export function PropagationReviewModal({
  open,
  onClose,
  suggestion,
}: PropagationReviewModalProps) {
  const { state, privacyMode, applyMerchantMemoryToSiblings } = useFinance();

  const bucketMap = useMemo(
    () => new Map(state.buckets.map((b) => [b.id, b])),
    [state.buckets]
  );
  const tagMap = useMemo(
    () => new Map(state.tags.map((t) => [t.id, t])),
    [state.tags]
  );
  const accountMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  const siblings = useMemo(() => {
    if (!suggestion) return [];
    const idSet = new Set(suggestion.siblingIds);
    return state.transactions
      .filter((tx) => idSet.has(tx.id))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }, [suggestion, state.transactions]);

  const [page, setPage] = useState(0);
  const first = page * PAGE_SIZE;
  const list = useRef<HTMLDivElement>(null);
  const goTo = (next: number) => {
    setPage(next);
    list.current?.scrollTo({ top: 0 });
  };
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rowOverrides, setRowOverrides] = useState<
    Record<string, PropagationRowOverride>
  >({});

  useEffect(() => {
    if (open && suggestion) {
      setSelectedIds(new Set(suggestion.siblingIds));
      setRowOverrides({});
      setPage(0);
    }
  }, [open, suggestion]);

  if (!suggestion) return null;

  const allSelected =
    siblings.length > 0 && siblings.every((tx) => selectedIds.has(tx.id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const targetBucket = suggestion.bucketId
    ? bucketMap.get(suggestion.bucketId) ?? null
    : null;
  const targetPrimaryTag =
    suggestion.tagIds.length > 0 ? tagMap.get(suggestion.tagIds[0]) ?? null : null;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(siblings.map((tx) => tx.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleRowBucketChange = (txId: string, nextVal: string) => {
    setRowOverrides((prev) => ({
      ...prev,
      [txId]: {
        ...prev[txId],
        bucketId: nextVal || null,
      },
    }));
    // Ensure edited row stays checked so the user's explicit choice is applied
    setSelectedIds((prev) => {
      if (prev.has(txId)) return prev;
      const next = new Set(prev);
      next.add(txId);
      return next;
    });
  };

  const handleRowTagChange = (tx: Transaction, nextVal: string) => {
    const txId = tx.id;
    setRowOverrides((prev) => ({
      ...prev,
      [txId]: {
        ...prev[txId],
        tagIds: replacePrimaryTag(tx.tagIds, nextVal),
      },
    }));
    setSelectedIds((prev) => {
      if (prev.has(txId)) return prev;
      const next = new Set(prev);
      next.add(txId);
      return next;
    });
  };

  const handleConfirm = () => {
    if (selectedIds.size === 0) return;
    applyMerchantMemoryToSiblings(
      suggestion.merchantKey,
      suggestion.bucketId,
      suggestion.tagIds,
      Array.from(selectedIds),
      rowOverrides,
      suggestion.sourceType
    );
    onClose();
  };

  const bucketOptions = [
    { value: '', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
    ...state.buckets.map((b) => ({
      value: b.id,
      label: b.name,
      color: b.color,
    })),
  ];

  return (
    <Modal
      code="TRA-15"
      open={open}
      onClose={onClose}
      title="Classificar os parecidos"
      subtitle="Desmarque o que não deve mudar, ou ajuste a meta e a tag de cada linha."
      maxWidth="max-w-5xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="font-mono-num text-xs text-[var(--text-secondary)]">
            {selectedIds.size} de {siblings.length}{' '}
            {siblings.length === 1 ? 'selecionada' : 'selecionadas'}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={selectedIds.size === 0}
              onClick={handleConfirm}
              data-testid="propagation-confirm-btn"
            >
              Aplicar às {selectedIds.size}{' '}
              {selectedIds.size === 1 ? 'selecionada' : 'selecionadas'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4" data-testid="propagation-review-modal">
        {/* Header Summary */}
        <div className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent)]">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {suggestion.label}
                </p>
                <p className="font-mono-num text-xs text-[var(--text-tertiary)]">
                  Chave: {suggestion.merchantKey}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {suggestion.sourceType === 'INCOME' ? (
                <Badge color="var(--semantic-income)" dot size="sm">
                  Entrada
                </Badge>
              ) : targetBucket ? (
                <Badge color={targetBucket.color} dot size="sm">
                  {targetBucket.name}
                </Badge>
              ) : null}

              {targetPrimaryTag && (
                <Badge color={targetPrimaryTag.color} dot size="sm">
                  {targetPrimaryTag.name}
                </Badge>
              )}
            </div>
          </div>

          {suggestion.months.length > 0 && (
            <p className="flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
              <Calendar className="h-3 w-3" />
              {suggestion.months.length > 3 ? 'De' : 'Em'} {formatMonthList(suggestion.months)}
            </p>
          )}
        </div>

        {/* Sibling Transactions Table (fits comfortably in max-w-5xl without horizontal scroll on desktop) */}
        <div ref={list} className="max-h-[52vh] overflow-y-auto overflow-x-auto rounded-[12px] border border-[var(--border-subtle)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-tertiary)]">
              <tr>
                <th className="w-10 px-2.5 py-2.5 text-center">
                  <div className="inline-flex items-center justify-center">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={someSelected}
                      onChange={toggleAll}
                      ariaLabel="Selecionar todas as transações similares"
                      data-testid="propagation-select-all"
                    />
                  </div>
                </th>
                <th className="whitespace-nowrap px-2.5 py-2.5">Data</th>
                <th className="px-2.5 py-2.5">Descrição</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">Valor</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">Conta</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">Nova Meta</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">Nova Tag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {siblings.slice(first, first + PAGE_SIZE).map((tx) => {
                const isChecked = selectedIds.has(tx.id);
                const isIncome = tx.type === 'INCOME';
                const account = accountMap.get(tx.accountId);
                const override = rowOverrides[tx.id];

                const effectiveBucketId = isIncome
                  ? ''
                  : override && 'bucketId' in override
                    ? (override.bucketId ?? '')
                    : (suggestion.bucketId ?? tx.bucketId ?? '');

                const effectiveTagId =
                  override && override.tagIds !== undefined
                    ? (override.tagIds[0] ?? '')
                    : (suggestion.tagIds[0] ?? tx.tagIds[0] ?? '');

                const scopedTagOptions = [
                  { value: '', label: 'Sem tag', color: 'var(--border-strong)', muted: true },
                  ...getTagsFor(state.tags, getTransactionDirection(tx, state.accounts), [effectiveTagId]).map(
                    (tag) => ({ value: tag.id, label: tag.name, color: tag.color })
                  ),
                ];

                const monthKey = tx.date.slice(0, 7);

                return (
                  <tr
                    key={tx.id}
                    data-testid="propagation-row"
                    data-tx-id={tx.id}
                    className={cn(
                      'transition-colors hover:bg-[var(--bg-subtle)]/80',
                      isChecked && 'bg-[var(--accent-soft)]/25'
                    )}
                  >
                    <td className="px-2.5 py-2.5 text-center">
                      <div className="inline-flex items-center justify-center">
                        <Checkbox
                          checked={isChecked}
                          onChange={() => toggleOne(tx.id)}
                          ariaLabel={`Incluir ${tx.description} de ${formatDateBR(tx.date)}`}
                        />
                      </div>
                    </td>
                    <td
                      className="cursor-pointer whitespace-nowrap px-2.5 py-2.5"
                      onClick={() => toggleOne(tx.id)}
                    >
                      <div className="flex items-center gap-1.5 font-mono-num">
                        <span className="text-[var(--text-primary)]">
                          {formatDateBR(tx.date)}
                        </span>
                        <Badge variant="subtle" size="sm" className="px-1.5 py-0.5 text-xs">
                          {formatMonthShort(monthKey)}
                        </Badge>
                      </div>
                    </td>
                    <td
                      className="max-w-[190px] cursor-pointer truncate px-2.5 py-2.5 font-medium text-[var(--text-primary)]"
                      title={tx.description}
                      onClick={() => toggleOne(tx.id)}
                    >
                      {tx.description}
                    </td>
                    <td
                      className="cursor-pointer whitespace-nowrap px-2.5 py-2.5 text-right font-mono-num font-semibold"
                      onClick={() => toggleOne(tx.id)}
                    >
                      <span
                        className={
                          isIncome
                            ? 'text-[var(--semantic-income)]'
                            : 'text-[var(--semantic-expense)]'
                        }
                      >
                        {privacyMode
                          ? MASKED_CURRENCY
                          : `${isIncome ? '+' : '-'}${formatBRL(tx.amount, { decimals: 2 })}`}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5">
                      <InstitutionBadge
                        name={account?.institutionName ?? 'Conta'}
                        accountName={account?.name}
                        accountType={account?.type}
                        color={account?.accentColor}
                        size="xs"
                        showLabel
                      />
                    </td>
                    <td
                      className="whitespace-nowrap px-2.5 py-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isIncome ? (
                        <span className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--semantic-income)]/25 bg-[var(--semantic-income-soft)] px-2.5 text-xs font-medium text-[var(--semantic-income)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--semantic-income)]" />
                          Entrada
                        </span>
                      ) : (
                        <InlineSelect
                          value={effectiveBucketId}
                          ariaLabel={`Nova meta para ${tx.description} (${formatDateBR(tx.date)})`}
                          data-testid={`propagation-row-bucket-${tx.id}`}
                          onChange={(val) => handleRowBucketChange(tx.id, val)}
                          className="w-[152px]"
                          options={bucketOptions}
                        />
                      )}
                    </td>
                    <td
                      className="whitespace-nowrap px-2.5 py-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <InlineSelect
                        value={effectiveTagId}
                        ariaLabel={`Nova tag para ${tx.description} (${formatDateBR(tx.date)})`}
                        data-testid={`propagation-row-tag-${tx.id}`}
                        onChange={(val) => handleRowTagChange(tx, val)}
                        className="w-[146px]"
                        options={scopedTagOptions}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {siblings.length > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
            <span>
              {first + 1} a {Math.min(first + PAGE_SIZE, siblings.length)} de {siblings.length}. A seleção vale para todas.
            </span>
            <span className="flex gap-2">
              <Button size="sm" disabled={page === 0} onClick={() => goTo(page - 1)}>
                Anteriores
              </Button>
              <Button size="sm" disabled={first + PAGE_SIZE >= siblings.length} onClick={() => goTo(page + 1)}>
                Próximas
              </Button>
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
}
