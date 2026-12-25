import React, { useLayoutEffect, useState } from 'react';
import type { FinancialAccount } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { parseNumberInput } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

export interface EditAccountModalProps {
  /** The account or card to edit; null while closed. */
  account: FinancialAccount | null;
  onClose: () => void;
}

export function EditAccountModal({ account: editingAccount, onClose }: EditAccountModalProps) {
  const { updateAccount } = useFinance();
  const [editName, setEditName] = useState('');
  const [editAvailable, setEditAvailable] = useState('');
  const [editReserves, setEditReserves] = useState('');
  const [editReservesCount, setEditReservesCount] = useState('');
  const [editCreditLimit, setEditCreditLimit] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const account = editingAccount;
    if (!account) return;
    setEditName(account.name);
    setEditAvailable(String(account.availableBalance));
    setEditReserves(String(account.reservesBalance));
    setEditReservesCount(String(account.reservesCount));
    setEditCreditLimit(account.creditLimit !== undefined ? String(account.creditLimit) : '');
    setEditError(null);
  }, [editingAccount]);

  const handleSaveEditAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    if (editingAccount.type === 'CREDIT_CARD') {
      const creditLimit = parseNumberInput(editCreditLimit);
      if (!(creditLimit >= 0)) {
        setEditError('Informe um limite válido (maior ou igual a zero).');
        return;
      }
      updateAccount(editingAccount.id, {
        name: editName.trim() || editingAccount.name,
        creditLimit,
      });
    } else {
      const nextAvailable = parseNumberInput(editAvailable);
      const nextReserves = parseNumberInput(editReserves);
      if (Number.isNaN(nextAvailable) || !(nextReserves >= 0)) {
        setEditError('Informe um saldo e um valor em reservas válidos.');
        return;
      }
      const parsedCount = Math.max(0, Math.round(Number(editReservesCount) || 0));
      updateAccount(editingAccount.id, {
        name: editName.trim() || editingAccount.name,
        availableBalance: nextAvailable,
        reservesBalance: nextReserves,
        reservesCount: nextReserves > 0 ? Math.max(1, parsedCount) : 0,
      });
    }
    onClose();
  };

  return (
    <Modal
      code="CON-10"
      open={Boolean(editingAccount)}
      onClose={onClose}
      title={
        editingAccount?.type === 'CREDIT_CARD'
          ? 'Editar cartão'
          : 'Editar saldo e reservas'
      }
      subtitle={
        editingAccount
          ? `${editingAccount.institutionName} · ${editingAccount.maskedNumber}`
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="edit-account-form">
            Salvar alterações
          </Button>
        </>
      }
    >
      <form
        id="edit-account-form"
        onSubmit={handleSaveEditAccount}
        className="space-y-4"
      >
        {editError && (
          <div
            role="alert"
            className="rounded-[9px] border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-soft)] px-3 py-2 text-xs text-[var(--semantic-expense)]"
          >
            {editError}
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Nome de exibição
          </label>
          <input
            required
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            className="fh-input h-9 w-full px-3 text-sm"
          />
        </div>

        {editingAccount?.type === 'CREDIT_CARD' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Limite de crédito (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={editCreditLimit}
              onChange={(e) => setEditCreditLimit(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Saldo disponível (R$)
              </label>
              <input
                type="number"
                step="0.01"
                value={editAvailable}
                onChange={(e) => setEditAvailable(e.target.value)}
                className="fh-input h-9 w-full px-3 font-mono-num text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Guardado em reservas (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editReserves}
                  onChange={(e) => setEditReserves(e.target.value)}
                  className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Nº de reservas / caixinhas
                </label>
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={editReservesCount}
                  onChange={(e) => setEditReservesCount(e.target.value)}
                  className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                />
              </div>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}
