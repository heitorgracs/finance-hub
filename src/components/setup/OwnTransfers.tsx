import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { SetupTransfer } from '../../domain/setupTransfers';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

/** Money between the user's own accounts: neither income nor spending, unless the user says otherwise. */
export function OwnTransfers({ open, onClose, list, onFlip }: { open: boolean; onClose: () => void; list: SetupTransfer[]; onFlip: (transfer: SetupTransfer) => void }) {
  const { privacyMode: masked } = useFinance();
  return (
    <Modal
      code="GER-18.p"
      open={open}
      onClose={onClose}
      title="Entre as suas contas"
      subtitle="Não contam como renda nem como gasto. Clique no que não for transferência sua."
      maxWidth="max-w-2xl"
      footer={<Button variant="primary" onClick={onClose}>Pronto</Button>}
    >
      <ul>
        {list.map((t) => (
          <li key={t.id} data-testid="setup-transfer" className="border-t border-[var(--border-subtle)] first:border-t-0">
            <button type="button" aria-pressed={t.isOwn} onClick={() => onFlip(t)} className={cn('flex min-h-[44px] w-full items-center gap-5 text-left text-[15px] transition-opacity duration-300', !t.isOwn && 'opacity-45')}>
              <span className="w-20 shrink-0 tabular-nums text-[var(--text-secondary)]">{formatDateBR(t.date)}</span>
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <span className="min-w-0 truncate" title={t.from}>{t.from}</span>
                <ArrowRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                <span className="min-w-0 truncate" title={t.to}>{t.to}</span>
              </span>
              <span className="w-28 shrink-0 text-right tabular-nums">{formatBRL(t.amount, { decimals: 2, masked })}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
