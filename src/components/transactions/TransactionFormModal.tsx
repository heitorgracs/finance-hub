import React, { useLayoutEffect, useMemo, useState } from 'react';
import type { Transaction, TransactionType } from '../../domain/types';
import { getInvoiceMonthForDate, round2 } from '../../domain/calculations';
import { getDirection, getTagsFor } from '../../domain/classification';
import { getCofrinhoAccountId, getPaidFrom, getPayingCofrinhos } from '../../domain/cofrinhoPayments';
import { todayIso } from '../../domain/localDate';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { resolveInstitutionDisplay } from '../ui/InstitutionBadge';
import { Modal, SegmentedControl } from '../ui/MotionPrimitives';

/** Marks a choice of the account list that is a cofrinho. */
const COFRINHO = 'cofrinho:';

function defaultDateInMonth(month: string): string {
  const today = todayIso();
  if (today.startsWith(month)) return today;
  return `${month}-15`;
}

export interface TransactionFormModalProps {
  /** The transaction to edit, 'new' for a manual entry, null while closed. */
  target: Transaction | 'new' | null;
  /** A new entry already set to be paid from this cofrinho. */
  fromCofrinhoId?: string;
  onClose: () => void;
}

export function TransactionFormModal({ target, fromCofrinhoId, onClose }: TransactionFormModalProps) {
  const { state, selectedMonth, addTransaction, updateTransaction } = useFinance();
  const editingTx = target === 'new' ? null : target;
  const accountMap = useMemo(() => new Map(state.accounts.map((a) => [a.id, a])), [state.accounts]);

  const [formType, setFormType] = useState<TransactionType>('EXPENSE');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState(() => defaultDateInMonth(selectedMonth));
  const [formDescription, setFormDescription] = useState('');
  const [formBucketId, setFormBucketId] = useState<string | null>(null);
  const [formAccountId, setFormAccountId] = useState<string>(() => state.accounts[0]?.id ?? '');
  const cofrinhos = useMemo(() => getPayingCofrinhos(state), [state]);
  const paidFrom = editingTx ? getPaidFrom(state, editingTx) : null;
  const [formTagIds, setFormTagIds] = useState<string[]>([]);
  const [formInstallments, setFormInstallments] = useState(1);
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  /** Money back on a card is a refund, which carries the tags of a purchase. */
  const directionOf = (type: TransactionType) =>
    type === 'INCOME' && accountMap.get(formAccountId)?.type === 'CREDIT_CARD' ? 'EXPENSE' : getDirection(type);

  useLayoutEffect(() => {
    if (!target) return;
    const tx = target === 'new' ? null : target;
    setFormType(tx?.type ?? 'EXPENSE');
    setFormAmount(tx ? String(tx.amount).replace('.', ',') : '');
    setFormDate(tx?.date ?? defaultDateInMonth(selectedMonth));
    setFormDescription(tx?.description ?? '');
    setFormBucketId(tx?.bucketId ?? null);
    setFormAccountId(tx?.accountId ?? (fromCofrinhoId ? COFRINHO + fromCofrinhoId : (state.accounts[0]?.id ?? '')));
    setFormTagIds(tx ? [...tx.tagIds] : []);
    setFormInstallments(1);
    setFormNotes(tx?.notes ?? '');
    setFormError(null);
    // Only when it opens: a sync in the background must not undo what is being typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const handleSaveTransaction = (keepOpen: boolean) => {
    const parsedAmount = parseMoney(formAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Informe um valor válido maior que zero.');
      return;
    }
    if (!formDescription.trim()) {
      setFormError('Informe uma descrição para o lançamento.');
      return;
    }
    if (!formDate) {
      setFormError('Informe a data do lançamento.');
      return;
    }
    const cofrinho = formAccountId.startsWith(COFRINHO)
      ? cofrinhos.find((c) => c.id === formAccountId.slice(COFRINHO.length))
      : undefined;
    if (cofrinho && formType !== 'EXPENSE') {
      setFormError('Um cofrinho só pode pagar uma saída. Para outros casos, escolha a conta.');
      return;
    }
    const targetAccountId = (cofrinho ? getCofrinhoAccountId(state, cofrinho) : formAccountId) || state.accounts[0]?.id || '';
    if (!targetAccountId) {
      setFormError('Selecione uma conta.');
      return;
    }

    const isTransfer = formType === 'TRANSFER';

    if (editingTx) {
      const nextValues = {
        type: formType,
        amount: round2(parsedAmount),
        date: formDate,
        description: formDescription.trim(),
        bucketId: formType === 'EXPENSE' ? formBucketId : null,
        accountId: targetAccountId,
        tagIds: formTagIds,
        isInternalTransfer:
          isTransfer || (editingTx.type !== 'TRANSFER' && editingTx.isInternalTransfer),
        notes: formNotes.trim(),
      };
      const previousValues: typeof nextValues = { ...editingTx, notes: editingTx.notes ?? '' };
      // Send only what changed: sent fields count as choices made by hand
      const changes = Object.fromEntries(
        Object.entries(nextValues).filter(
          ([key, value]) =>
            JSON.stringify(value) !==
            JSON.stringify(previousValues[key as keyof typeof nextValues])
        )
      ) as Partial<typeof nextValues>;
      const targetAccount = accountMap.get(targetAccountId);
      const movesBill =
        targetAccount?.type === 'CREDIT_CARD' && ('date' in changes || 'accountId' in changes);
      if (Object.keys(changes).length > 0) {
        updateTransaction(editingTx.id, {
          ...changes,
          ...(movesBill
            ? { invoiceMonth: getInvoiceMonthForDate(formDate, targetAccount) }
            : {}),
          ...(targetAccount?.type !== 'CREDIT_CARD' && editingTx.invoiceMonth
            ? { invoiceMonth: undefined }
            : {}),
        });
      }
      onClose();
      return;
    }

    const account = accountMap.get(targetAccountId);
    const isCard = account?.type === 'CREDIT_CARD';

    addTransaction(
      {
        accountId: targetAccountId,
        description: formDescription.trim(),
        amount: round2(parsedAmount),
        type: formType,
        date: formDate,
        invoiceMonth: isCard ? getInvoiceMonthForDate(formDate, account) : undefined,
        bucketId: isTransfer ? null : formBucketId,
        tagIds: formTagIds,
        isInternalTransfer: isTransfer,
        isHiddenFromReports: false,
        notes: formNotes.trim() || undefined,
      },
      {
        installmentsCount: isTransfer || cofrinho ? 1 : formInstallments,
        fromCofrinhoId: cofrinho?.id,
      }
    );

    if (keepOpen) {
      setFormAmount('');
      setFormDescription('');
      setFormNotes('');
      setFormError(null);
    } else {
      onClose();
    }
  };

  return (
    <Modal
      code="TRA-12"
      open={target !== null}
      onClose={onClose}
      title={editingTx ? 'Editar lançamento' : 'Novo lançamento manual'}
      maxWidth="max-w-xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          {!editingTx && (
            <Button
              variant="secondary"
              onClick={() => handleSaveTransaction(true)}
            >
              Salvar e adicionar outra
            </Button>
          )}
          <Button
            variant="primary"
            data-testid="tx-save-btn"
            onClick={() => handleSaveTransaction(false)}
          >
            Salvar
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <SegmentedControl<TransactionType>
          layoutId="tx-modal-type"
          fullWidth
          value={formType}
          onChange={(type) => {
            // What was chosen for the other direction does not serve this one
            const allowed = getTagsFor(state.tags, directionOf(type)).map((tag) => tag.id);
            setFormTagIds((prev) => prev.filter((id) => allowed.includes(id)));
            if (type !== 'EXPENSE') setFormBucketId(null);
            if (type !== 'EXPENSE' && formAccountId.startsWith(COFRINHO)) setFormAccountId(state.accounts[0]?.id ?? '');
            setFormType(type);
          }}
          options={[
            { value: 'EXPENSE', label: 'Saída' },
            { value: 'INCOME', label: 'Entrada' },
            { value: 'TRANSFER', label: 'Transferência' },
          ]}
        />

        {formError && (
          <div className="rounded-[9px] border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-soft)] px-3 py-2 text-xs text-[var(--semantic-expense)]">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Valor (R$)
            </label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={formAmount}
              onChange={(e) => setFormAmount(e.target.value)}
              data-testid="tx-amount-input"
              className="fh-input h-10 w-full px-3 font-mono-num text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Data
            </label>
            <input
              type="date"
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
              data-testid="tx-date-input"
              className="fh-input h-10 w-full px-3 font-mono-num text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Descrição
          </label>
          <input
            type="text"
            placeholder="Ex: Supermercado Pão de Açúcar, Aporte Tesouro IPCA+"
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            data-testid="tx-description-input"
            className="fh-input h-10 w-full px-3 text-sm"
          />
        </div>

        {/* Meta Chips (EXPENSE only; INCOME is always "Entrada") */}
        {formType === 'INCOME' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Meta / Balde
            </label>
            <span className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--semantic-income)]/25 bg-[var(--semantic-income-soft)] px-3 text-xs font-medium text-[var(--semantic-income)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--semantic-income)]" />
              Entradas não usam meta de gasto
            </span>
          </div>
        ) : formType === 'EXPENSE' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Meta / Balde
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFormBucketId(null)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  formBucketId === null
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                Sem meta
              </button>
              {state.buckets.map((bucket) => {
                const selected = formBucketId === bucket.id;
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    onClick={() => setFormBucketId(bucket.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                      selected
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: bucket.color }}
                    />
                    <span>{bucket.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Account & Installments */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              {formType === 'EXPENSE' ? 'Pago com' : 'Conta / Cartão'}
            </label>
            <InlineSelect
              size="md"
              value={formAccountId}
              onChange={setFormAccountId}
              ariaLabel="Conta ou cartão"
              data-testid="tx-account-select"
              className="h-10 w-full"
              disabled={paidFrom !== null}
              options={(paidFrom !== null ? [] : state.accounts).map((acc) => {
                const resolved = resolveInstitutionDisplay(
                  acc.institutionName,
                  acc.name,
                  acc.type,
                  acc.accentColor
                );
                return {
                  value: acc.id,
                  label:
                    resolved.accountLabel !== resolved.institution
                      ? `${resolved.institution} · ${resolved.accountLabel}`
                      : resolved.accountLabel,
                  color: resolved.color,
                };
              }).concat(
                paidFrom !== null
                  ? [{ value: formAccountId, label: `Cofrinho ${paidFrom}`, color: 'var(--semantic-save)' }]
                  : editingTx || formType !== 'EXPENSE'
                    ? []
                    : cofrinhos.map((c) => ({ value: COFRINHO + c.id, label: `Cofrinho ${c.name}`, color: 'var(--semantic-save)' }))
              )}
            />
          </div>

          {!editingTx && formType !== 'TRANSFER' && !formAccountId.startsWith(COFRINHO) && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Parcelas
              </label>
              <InlineSelect
                size="md"
                value={String(formInstallments)}
                onChange={(val) => setFormInstallments(Number(val))}
                ariaLabel="Parcelas"
                className="h-10 w-full font-mono-num"
                options={Array.from({ length: 24 }, (_, idx) => idx + 1).map((n) => ({
                  value: String(n),
                  label: n === 1 ? 'À vista (1x)' : `${n}x mensais`,
                }))}
              />
            </div>
          )}
        </div>

        {/* Tag Chips */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Tags
          </label>
          <div className="flex flex-wrap gap-1.5">
            {getTagsFor(state.tags, directionOf(formType), formTagIds).map((tag) => {
              const active = formTagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() =>
                    setFormTagIds((prev) =>
                      prev.includes(tag.id)
                        ? prev.filter((id) => id !== tag.id)
                        : [...prev, tag.id]
                    )
                  }
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span>{tag.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Observações (opcional)
          </label>
          <textarea
            rows={2}
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
            placeholder="Detalhes adicionais sobre este lançamento…"
            className="fh-input w-full px-3 py-2 text-xs"
          />
        </div>
      </div>
    </Modal>
  );
}
