import React from 'react';
import type { LooseReceipt } from '../../domain/incomes';
import type { IncomeAnswer } from '../../domain/setupAnswers';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR } from '../../utils/format';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';

const NEW = 'new';

/** What came in out of the pattern: it can join an income, when the bank used another name, or be one of its own. */
export function LooseReceipts({ open, onClose, receipts, list, onChange }: {
  open: boolean;
  onClose: () => void;
  receipts: LooseReceipt[];
  list: IncomeAnswer[];
  onChange: (list: IncomeAnswer[]) => void;
}) {
  const { privacyMode: masked } = useFinance();
  const ownId = (key: string) => `income-loose-${key}`;
  const choose = (r: LooseReceipt, to: string) => {
    const without = list
      .filter((i) => i.id !== ownId(r.key))
      .map((i) => (i.keys.includes(r.key) ? { ...i, keys: i.keys.filter((k) => k !== r.key) } : i));
    if (to === NEW) {
      onChange([...without, { id: ownId(r.key), name: r.name, keys: [r.key], rhythm: 'MONTH', payments: [{ amount: r.amount, day: Number(r.date.slice(8, 10)), isBusiness: false }], isOn: true }]);
    } else {
      onChange(without.map((i) => (i.id === to ? { ...i, keys: [...i.keys, r.key] } : i)));
    }
  };
  return (
    <Modal code="GER-18.m" open={open} onClose={onClose} title="Entradas avulsas" subtitle="Não contam na renda do mês." maxWidth="max-w-2xl">
      <ul>
        {receipts.map((r) => {
          const owner = list.find((i) => i.keys.includes(r.key));
          const isOwn = owner?.id === ownId(r.key);
          const others = list.filter((i) => i.id !== ownId(r.key));
          return (
            <li key={r.id} data-testid="setup-loose" className="flex min-h-[60px] items-center gap-5 border-t border-[var(--border-subtle)] first:border-t-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]" title={r.name}>{r.name}</span>
                <span className="block text-[13px] text-[var(--text-secondary)]">{formatDateBR(r.date)}{r.isExtra && ', além dos dias de sempre'}</span>
              </span>
              <span className="text-[17px] font-light tabular-nums">{formatBRL(r.amount, { decimals: 2, masked })}</span>
              {r.isExtra ? (
                <span className="w-[190px] shrink-0 text-right text-[13px] text-[var(--text-secondary)]">Pagamento a mais</span>
              ) : (
                <InlineSelect
                  size="md"
                  className="w-[190px] shrink-0"
                  ariaLabel={`O que é ${r.name}`}
                  value={isOwn ? NEW : (owner?.id ?? '')}
                  options={[
                    { value: '', label: 'Não é renda', muted: true },
                    ...others.map((i) => ({ value: i.id, label: `Faz parte de ${i.name}` })),
                    { value: NEW, label: 'É outra renda' },
                  ]}
                  onChange={(v) => choose(r, v)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
