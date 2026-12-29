import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { replacePrimaryTag } from '../../domain/replacePrimaryTag';
import type { ReserveUse, Transaction } from '../../domain/types';
import { getThirdPartyDeposits, round2 } from '../../domain/calculations';
import { getBucketsFor, getDirection, getTagsFor, getTransactionDirection } from '../../domain/classification';
import { useFinance, type SplitPartInput } from '../../store/FinanceContext';
import { cn, formatBRL } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Badge, Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';

const USES: Array<{ value: ReserveUse; label: string }> = [
  { value: 'SPENDING', label: 'Gasto meu' },
  { value: 'DEBT', label: 'Dívida paga' },
  { value: 'TRANSFER', label: 'Só transferência' },
];

export interface SplitTransactionModalProps {
  /** The transaction to split; null while closed. */
  transaction: Transaction | null;
  onClose: () => void;
}

export function SplitTransactionModal({ transaction: splittingTx, onClose }: SplitTransactionModalProps) {
  const { state, privacyMode, splitTransaction } = useFinance();
  const [splitParts, setSplitParts] = useState<
    Array<{ id: string; description: string; amount: string; bucketId: string | null; tagIds: string[]; use: ReserveUse }>
  >([]);
  const owner = useMemo(
    () => (splittingTx ? getThirdPartyDeposits(state).get(splittingTx.id) : undefined),
    [state, splittingTx]
  );
  const direction = splittingTx ? getTransactionDirection(splittingTx, state.accounts) : 'EXPENSE';
  // Income has no bucket, and money given to someone is spending, never an investment
  const buckets = getBucketsFor(state.buckets, splittingTx ? getDirection(splittingTx.type) : 'EXPENSE').filter(
    (b) => !owner || b.kind === 'EXPENSE'
  );
  /** With two parts, one amount settles the other. */
  const setAmount = (id: string, amount: string) =>
    setSplitParts((prev) => {
      const rest = splittingTx ? round2(splittingTx.amount - parseMoney(amount)) : NaN;
      return prev.map((p) =>
        p.id === id
          ? { ...p, amount }
          : prev.length === 2 && rest > 0 && rest < splittingTx!.amount
            ? { ...p, amount: rest.toFixed(2).replace('.', ',') }
            : p
      );
    });

  useLayoutEffect(() => {
    const tx = splittingTx;
    if (!tx) return;
    const half = round2(tx.amount / 2);
    const rest = round2(tx.amount - half);
    setSplitParts([
      {
        id: 'part-1',
        description: `${tx.description} · Parte 1`,
        amount: String(half).replace('.', ','),
        bucketId: tx.bucketId,
        tagIds: tx.tagIds,
        use: 'SPENDING',
      },
      {
        id: 'part-2',
        description: `${tx.description} · Parte 2`,
        amount: String(rest).replace('.', ','),
        bucketId: null,
        tagIds: [],
        use: 'DEBT',
      },
    ]);
  }, [splittingTx]);

  const splitSum = useMemo(() => {
    return round2(
      splitParts.reduce((acc, part) => {
        const val = parseMoney(part.amount);
        return acc + (Number.isFinite(val) && val > 0 ? val : 0);
      }, 0)
    );
  }, [splitParts]);

  const splitDiff = splittingTx ? round2(splittingTx.amount - splitSum) : 0;
  const splitValid =
    Boolean(splittingTx) &&
    splitParts.length >= 2 &&
    Math.abs(splitDiff) < 0.01 &&
    splitParts.every((p) => {
      const val = parseMoney(p.amount);
      return Number.isFinite(val) && val > 0 && p.description.trim().length > 0;
    });

  const handleConfirmSplit = () => {
    if (!splittingTx || !splitValid) return;
    const payload: SplitPartInput[] = splitParts.map((part) => ({
      description: part.description.trim(),
      amount: round2(parseMoney(part.amount)),
      bucketId: part.bucketId,
      tagIds: part.tagIds,
      ...(owner ? { reserveUse: part.use } : {}),
    }));
    splitTransaction(splittingTx.id, payload);
    onClose();
  };

  return (
    <Modal
      code="TRA-13"
      open={Boolean(splittingTx)}
      onClose={onClose}
      title="Dividir transação"
      subtitle={
        splittingTx
          ? `${splittingTx.description} · Original: ${formatBRL(splittingTx.amount, { decimals: 2,
              masked: privacyMode,
            })}`
          : undefined
      }
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            data-testid="split-confirm-btn"
            disabled={!splitValid}
            onClick={handleConfirmSplit}
          >
            Confirmar divisão
          </Button>
        </>
      }
    >
      {splittingTx && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs tabular-nums">
            <span>
              Soma das partes:{' '}
              <strong className="font-mono-num text-[var(--text-primary)]">
                {formatBRL(splitSum, { decimals: 2, masked: privacyMode })}
              </strong>
            </span>
            {Math.abs(splitDiff) < 0.01 ? (
              <Badge color="var(--semantic-income)" dot>
                Soma exata
              </Badge>
            ) : (
              <Badge color="var(--semantic-warning)" dot>
                {splitDiff > 0
                  ? `Faltam ${formatBRL(splitDiff, { decimals: 2, masked: privacyMode })}`
                  : `Excede ${formatBRL(Math.abs(splitDiff), { decimals: 2, masked: privacyMode })}`}
              </Badge>
            )}
          </div>

          <div className="space-y-3">
            {splitParts.map((part, idx) => (
              <div
                key={part.id}
                className="space-y-2.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-tertiary)]">
                    Parte {idx + 1}
                  </span>
                  {splitParts.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSplitParts((prev) => prev.filter((p) => p.id !== part.id))
                      }
                      className="text-xs text-[var(--semantic-expense)] hover:underline"
                    >
                      Remover
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    value={part.description}
                    onChange={(e) =>
                      setSplitParts((prev) =>
                        prev.map((p) =>
                          p.id === part.id ? { ...p, description: e.target.value } : p
                        )
                      )
                    }
                    placeholder="Descrição"
                    className="fh-input h-9 px-2.5 text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={part.amount}
                    aria-label={`Valor da parte ${idx + 1}`}
                    onChange={(e) => setAmount(part.id, e.target.value)}
                    placeholder="Valor"
                    className="fh-input h-9 px-2.5 font-mono-num text-xs"
                  />
                </div>

                {owner && (
                  <InlineSelect
                    value={part.use}
                    ariaLabel={`Para que foi a parte ${idx + 1}`}
                    onChange={(val) =>
                      setSplitParts((prev) =>
                        prev.map((p) => (p.id === part.id ? { ...p, use: val as ReserveUse } : p))
                      )
                    }
                    className="h-8 w-full"
                    options={USES}
                  />
                )}

                {(!owner || part.use === 'SPENDING') && (
                <div className={cn('grid grid-cols-1 gap-2.5', buckets.length > 0 && 'sm:grid-cols-2')}>
                  {buckets.length > 0 && (
                  <InlineSelect
                    value={part.bucketId ?? ''}
                    ariaLabel={`Meta da parte ${idx + 1}`}
                    onChange={(val) =>
                      setSplitParts((prev) =>
                        prev.map((p) =>
                          p.id === part.id ? { ...p, bucketId: val || null } : p
                        )
                      )
                    }
                    className="h-8 w-full"
                    options={[
                      { value: '', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
                      ...buckets.map((b) => ({
                        value: b.id,
                        label: b.name,
                        color: b.color,
                      })),
                    ]}
                  />
                  )}

                  <InlineSelect
                    value={part.tagIds[0] ?? ''}
                    ariaLabel={`Tag da parte ${idx + 1}`}
                    onChange={(val) =>
                      setSplitParts((prev) =>
                        prev.map((p) =>
                          p.id === part.id ? { ...p, tagIds: replacePrimaryTag(p.tagIds, val) } : p
                        )
                      )
                    }
                    className="h-8 w-full"
                    options={[
                      { value: '', label: 'Sem tag', color: 'var(--border-strong)', muted: true },
                      ...getTagsFor(state.tags, direction, part.tagIds).map((t) => ({
                        value: t.id,
                        label: t.name,
                        color: t.color,
                      })),
                    ]}
                  />
                </div>
                )}
              </div>
            ))}
          </div>

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() =>
              setSplitParts((prev) => [
                ...prev,
                {
                  id: `part-${Date.now()}`,
                  description: `${splittingTx.description} · Parte ${prev.length + 1}`,
                  amount: splitDiff > 0 ? String(splitDiff).replace('.', ',') : '0,00',
                  bucketId: null,
                  tagIds: [],
                  use: 'SPENDING',
                },
              ])
            }
          >
            Adicionar parte
          </Button>
        </div>
      )}
    </Modal>
  );
}
