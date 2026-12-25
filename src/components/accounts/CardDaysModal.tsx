import React, { useLayoutEffect, useState } from 'react';
import type { FinancialAccount } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { parseNumberInput } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

export interface CardDaysModalProps {
  /** The card whose closing and due days are being set; null while closed. */
  card: FinancialAccount | null;
  onClose: () => void;
}

export function CardDaysModal({ card: closingCard, onClose }: CardDaysModalProps) {
  const { updateCardClosingDay } = useFinance();
  const [closingDayInput, setClosingDayInput] = useState('');
  const [dueDayInput, setDueDayInput] = useState('');

  useLayoutEffect(() => {
    const card = closingCard;
    if (!card) return;
    setClosingDayInput(String(card.closingDay ?? ''));
    setDueDayInput(String(card.dueDay ?? ''));
  }, [closingCard]);

  const handleSaveClosingDays = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingCard) return;
    // The form requires both days, between 1 and 28
    const cDay = parseNumberInput(closingDayInput);
    const dDay = parseNumberInput(dueDayInput);
    if (Number.isNaN(cDay) || Number.isNaN(dDay)) return;
    updateCardClosingDay(closingCard.id, cDay, dDay);
    onClose();
  };

  return (
    <Modal
      code="CON-11"
      open={Boolean(closingCard)}
      onClose={onClose}
      title="Fechamento e vencimento"
      subtitle={
        closingCard
          ? `${closingCard.name} · ${closingCard.maskedNumber}`
          : undefined
      }
      maxWidth="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="closing-day-form">
            Atualizar datas
          </Button>
        </>
      }
    >
      <form
        id="closing-day-form"
        onSubmit={handleSaveClosingDays}
        className="space-y-4"
      >
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Use os dias que aparecem na fatura do banco. Eles decidem em que mês cada compra vence. Um
          vencimento em fim de semana ou feriado passa para o próximo dia útil.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Dia de fechamento (1–28)
            </label>
            <input
              required
              type="number"
              min="1"
              max="28"
              value={closingDayInput}
              onChange={(e) => setClosingDayInput(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Dia de vencimento (1–28)
            </label>
            <input
              required
              type="number"
              min="1"
              max="28"
              value={dueDayInput}
              onChange={(e) => setDueDayInput(e.target.value)}
              className="fh-input h-9 w-full px-3 font-mono-num text-sm"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
