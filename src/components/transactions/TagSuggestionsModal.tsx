import React, { useLayoutEffect, useState } from 'react';
import { countSuggested, type TagSuggestion } from '../../domain/bankCategories';
import { getTagsFor } from '../../domain/classification';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL } from '../../utils/format';
import { Checkbox } from '../ui/Checkbox';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';
import { useShortList } from '../ui/ShortList';

type Row = TagSuggestion & { on: boolean };

/** One row per tag: the user agrees, changes or leaves out. */
export function TagSuggestionsModal({
  open,
  onClose,
  suggestions,
}: {
  open: boolean;
  onClose: () => void;
  suggestions: TagSuggestion[];
}) {
  const { state, privacyMode, applyTagSuggestions } = useFinance();
  const [rows, setRows] = useState<Row[]>([]);

  // Only when it opens: a sync in the background must not undo what is being chosen
  useLayoutEffect(() => {
    if (open) setRows(suggestions.map((s) => ({ ...s, on: true })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const change = (index: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const chosen = rows.filter((row) => row.on);
  const count = countSuggested(chosen);
  const { shown, more } = useShortList(rows, 15, 'categorias');

  return (
    <Modal
      code="TRA-19"
      open={open}
      onClose={onClose}
      title="Tags pela categoria do banco"
      subtitle="Confira e ajuste. O que você já classificou não muda."
      maxWidth="max-w-3xl"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={count === 0}
            data-testid="tag-suggestions-confirm"
            onClick={() => {
              applyTagSuggestions(chosen);
              onClose();
            }}
          >
            {count === 1 ? 'Classificar 1 gasto' : `Classificar ${count} gastos`}
          </Button>
        </div>
      }
    >
      <ul data-testid="tag-suggestions" className="divide-y divide-[var(--border-subtle)]">
        {shown.map((row, index) => {
          const name = row.labels.join(', ');
          return (
            <li
              key={index}
              data-testid="tag-suggestion-row"
              className={cn('flex items-center gap-3 py-2 transition-opacity', !row.on && 'opacity-50')}
            >
              <Checkbox checked={row.on} onChange={() => change(index, { on: !row.on })} ariaLabel={`Incluir ${name}`} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={name}>
                  {name}
                </p>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  {row.transactionIds.length === 1 ? '1 gasto' : `${row.transactionIds.length} gastos`} ·{' '}
                  {formatBRL(row.total, { decimals: 2, masked: privacyMode })}
                </p>
              </div>
              <InlineSelect
                value={row.tagId}
                ariaLabel={`Tag de ${name}`}
                onChange={(tagId) => change(index, { tagId, on: true })}
                className="w-[160px]"
                options={getTagsFor(state.tags, 'EXPENSE').map((t) => ({ value: t.id, label: t.name, color: t.color }))}
              />
              <InlineSelect
                value={row.bucketId ?? ''}
                ariaLabel={`Meta de ${name}`}
                onChange={(id) => change(index, { bucketId: id || null, on: true })}
                className="w-[160px]"
                options={[
                  { value: '', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
                  ...state.buckets
                    .filter((b) => b.kind === 'EXPENSE')
                    .map((b) => ({ value: b.id, label: b.name, color: b.color })),
                ]}
              />
            </li>
          );
        })}
      </ul>
      {more}
    </Modal>
  );
}
