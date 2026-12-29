import React from 'react';
import type { ExtraReceipt } from '../../domain/setupLeft';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

/** What came in besides the confirmed income. A loan, or money given back, is not money that was left. */
export function ExtraReceipts({ open, onClose, list, onFlip }: { open: boolean; onClose: () => void; list: ExtraReceipt[]; onFlip: (receipt: ExtraReceipt) => void }) {
  const { privacyMode: masked } = useFinance();
  return (
    <Modal
      code="GER-18.r"
      open={open}
      onClose={onClose}
      title="Entradas extras"
      subtitle="Clique no que não foi ganho, como um empréstimo ou um Pix devolvido. Isso muda só a conta deste passo."
      maxWidth="max-w-2xl"
      footer={<Button variant="primary" onClick={onClose}>Pronto</Button>}
    >
      <ul>
        {list.map((r) => (
          <li key={r.id} className="border-t border-[var(--border-subtle)] first:border-t-0">
            <button type="button" data-testid="setup-extra" aria-pressed={!r.isOut} onClick={() => onFlip(r)} className={cn('flex min-h-[44px] w-full items-center gap-5 text-left text-[15px] transition-opacity duration-300', r.isOut && 'opacity-45')}>
              <span className="w-20 shrink-0 tabular-nums text-[var(--text-secondary)]">{formatDateBR(r.date)}</span>
              <span className="min-w-0 flex-1 truncate" title={r.name}>{r.name}</span>
              {r.isOut && <span className="shrink-0 text-[13px] text-[var(--text-secondary)]">Fora da conta</span>}
              <span className="w-28 shrink-0 text-right tabular-nums">{formatBRL(r.amount, { decimals: 2, masked })}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
