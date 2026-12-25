import React, { useState } from 'react';
import { getDaysInMonth, shiftMonth } from '../../domain/calculations';
import { todayIso } from '../../domain/localDate';
import type { DebtContract } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { parseNumberInput } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';

/** Same day next month, clamped to that month's last day. */
function sameDayNextMonth(): string {
  const today = todayIso();
  const month = shiftMonth(today.slice(0, 7), 1);
  const day = Math.min(Number(today.slice(8, 10)), getDaysInMonth(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}

export function NewDebtModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addDebt } = useFinance();
  const [name, setName] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [category, setCategory] = useState<DebtContract['category']>('FINANCING');
  const [originalAmount, setOriginalAmount] = useState('');
  const [remainingBalance, setRemainingBalance] = useState('');
  const [monthlyInstallment, setMonthlyInstallment] = useState('');
  const [interestRateMonthly, setInterestRateMonthly] = useState('1.29');
  const [totalInstallments, setTotalInstallments] = useState('36');
  const [paidInstallments, setPaidInstallments] = useState('0');
  const [nextDueDate, setNextDueDate] = useState(() => sameDayNextMonth());
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = () => {
    setName('');
    setInstitutionName('');
    setCategory('FINANCING');
    setOriginalAmount('');
    setRemainingBalance('');
    setMonthlyInstallment('');
    setInterestRateMonthly('1.29');
    setTotalInstallments('36');
    setPaidInstallments('0');
    setNextDueDate(sameDayNextMonth());
    setNotes('');
    setFormError(null);
  };

  const handleCreateDebt = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanInstitution = institutionName.trim();
    if (!cleanName || !cleanInstitution) return;

    const orig = parseNumberInput(originalAmount);
    const remInput = remainingBalance.trim() ? parseNumberInput(remainingBalance) : orig;
    const installment = parseNumberInput(monthlyInstallment);
    const rate = parseNumberInput(interestRateMonthly);
    // NaN fails this comparison too
    if (![orig, remInput, installment, rate].every((value) => value >= 0)) {
      setFormError('Confira os valores e a taxa: use apenas números maiores ou iguais a zero.');
      return;
    }
    const totalInst = Math.max(1, Math.round(Number(totalInstallments) || 1));
    const paidInst = Math.max(0, Math.min(totalInst, Math.round(Number(paidInstallments) || 0)));

    const isPaidOff = remInput <= 0 || paidInst >= totalInst;

    addDebt({
      institutionName: cleanInstitution,
      name: cleanName,
      category,
      originalAmount: orig,
      remainingBalance: isPaidOff ? 0 : remInput,
      monthlyInstallment: installment,
      interestRateMonthly: rate,
      totalInstallments: totalInst,
      paidInstallments: isPaidOff ? totalInst : paidInst,
      startDate: todayIso(),
      nextDueDate: nextDueDate || sameDayNextMonth(),
      status: isPaidOff ? 'PAID_OFF' : 'ACTIVE',
      notes: notes.trim() || undefined,
    });

    resetForm();
    onClose();
  };

  return (
    <Modal
      code="DIV-06"
      open={open}
      onClose={onClose}
      title="Nova dívida"
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="new-debt-form">
            Salvar contrato
          </Button>
        </>
      }
    >
      <form id="new-debt-form" onSubmit={handleCreateDebt} className="space-y-4">
        {formError && (
          <div
            role="alert"
            className="rounded-[9px] border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-soft)] px-3 py-2 text-xs text-[var(--semantic-expense)]"
          >
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Nome do contrato
            </label>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Financiamento Apartamento"
              className="fh-input h-9 w-full px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Instituição financeira
            </label>
            <input
              required
              type="text"
              value={institutionName}
              onChange={(e) => setInstitutionName(e.target.value)}
              placeholder="Ex: Itaú, Caixa, Inter"
              className="fh-input h-9 w-full px-3 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Tipo de contrato
            </label>
            <InlineSelect
              size="md"
              ariaLabel="Tipo de contrato"
              value={category}
              onChange={(val) => setCategory(val as DebtContract['category'])}
              className="w-full"
              options={[
                { value: 'FINANCING', label: 'Financiamento' },
                { value: 'PERSONAL_LOAN', label: 'Empréstimo' },
                { value: 'OTHER', label: 'Cheque Especial' },
                { value: 'REAL_ESTATE', label: 'Financiamento Imobiliário' },
                { value: 'CONSIGNED', label: 'Consignado' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Taxa de juros (% a.m.)
            </label>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={interestRateMonthly}
              onChange={(e) => setInterestRateMonthly(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Valor original (R$)
            </label>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={originalAmount}
              onChange={(e) => setOriginalAmount(e.target.value)}
              placeholder="50000"
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Saldo devedor (R$)
            </label>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={remainingBalance}
              onChange={(e) => setRemainingBalance(e.target.value)}
              placeholder="32000"
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Parcela mensal (R$)
            </label>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={monthlyInstallment}
              onChange={(e) => setMonthlyInstallment(e.target.value)}
              placeholder="1450"
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Total de parcelas
            </label>
            <input
              required
              type="number"
              min="1"
              max="420"
              value={totalInstallments}
              onChange={(e) => setTotalInstallments(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Parcelas pagas
            </label>
            <input
              required
              type="number"
              min="0"
              max="420"
              value={paidInstallments}
              onChange={(e) => setPaidInstallments(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Próximo vencimento
            </label>
            <input
              required
              type="date"
              value={nextDueDate}
              onChange={(e) => setNextDueDate(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            Observações (opcional)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Condições de amortização, conta em débito automático..."
            className="fh-input w-full px-3 py-2 text-sm"
          />
        </div>
      </form>
    </Modal>
  );
}
