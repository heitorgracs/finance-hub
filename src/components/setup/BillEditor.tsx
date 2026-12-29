import React, { useState } from 'react';
import type { BillKind } from '../../domain/setup';
import type { SetupBill } from '../../domain/setupBills';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthShort } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

const KINDS: { id: BillKind; label: string }[] = [
  { id: 'ESSENTIAL', label: 'Essencial' },
  { id: 'FLEX', label: 'Não essencial' },
  { id: 'SHARED', label: 'Dividida' },
  { id: 'NO', label: 'Não é fixa' },
];
const toText = (amount: number) => (amount ? amount.toLocaleString('pt-BR', { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }) : '');

export interface BillChange {
  name: string;
  kind: BillKind;
  /** Only of a typed one: the bank tells the others. */
  amount?: number;
}

/** Name, kind, and every payment it was recognised from. Nothing changes before "Pronto". */
export function BillEditor({ bill, typedAmount, onClose, onSave }: { bill: SetupBill | null; typedAmount?: number; onClose: () => void; onSave: (change: BillChange) => void }) {
  const { privacyMode: masked } = useFinance();
  const [name, setName] = useState(bill?.name ?? '');
  const [kind, setKind] = useState<BillKind>(bill?.kind ?? 'ESSENTIAL');
  const [text, setText] = useState(toText(typedAmount ?? 0));
  const isTyped = bill === null || bill.from === 'TYPED';
  const amount = Math.max(0, parseMoney(text));
  const isReady = name.trim() !== '' && (!isTyped || amount > 0);
  const payments = bill?.payments ?? [];
  const money = (value: number) => formatBRL(value, { masked, decimals: 0 });

  return (
    <Modal
      code="GER-18.n"
      open
      onClose={onClose}
      title={bill ? 'Ajustar conta' : 'Outra conta'}
      maxWidth={payments.length > 0 ? 'max-w-2xl' : undefined}
      footer={<Button variant="primary" data-testid="bill-done" disabled={!isReady} onClick={() => onSave({ name: name.trim(), kind, ...(isTyped ? { amount } : {}) })}>Pronto</Button>}
    >
      <input
        aria-label="Nome da conta"
        placeholder="Nome da conta"
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        className="w-full bg-transparent text-[22px] font-light tracking-[-0.02em] !shadow-none outline-none placeholder:text-[var(--text-tertiary)]"
      />
      <div role="group" aria-label="O que é esta conta" className="mt-3 flex gap-6 text-[15px]">
        {KINDS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={kind === id}
            onClick={() => setKind(id)}
            className={cn('h-10 transition-colors', kind === id ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}
          >
            {label}
          </button>
        ))}
      </div>
      {isTyped && (
        <label className="mt-2 flex min-h-[68px] cursor-text items-center gap-2 border-y border-[var(--border-subtle)] text-[26px] font-light tracking-[-0.02em]">
          R$
          <input
            aria-label="Valor da conta"
            type={masked ? 'password' : 'text'}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ''))}
            onBlur={() => setText(toText(amount))}
            className="w-full min-w-0 bg-transparent !shadow-none outline-none placeholder:text-[var(--text-tertiary)]"
          />
          <span className="shrink-0 text-[15px] tracking-normal text-[var(--text-secondary)]">por mês</span>
        </label>
      )}
      {bill && !isTyped && (
        <>
          <p className="mt-4 text-[13px] text-[var(--text-secondary)]">
            {payments.length === 0
              ? 'Nenhum pagamento nos últimos meses'
              : `${payments.length === 1 ? '1 pagamento' : `${payments.length} pagamentos`} nos últimos meses, ${bill.high - bill.low > bill.high * 0.05 ? `de ${money(bill.low)} a ${money(bill.high)}` : `de ${money(bill.high)}`}`}
            {bill.endsOn && `. Acaba em ${formatMonthShort(bill.endsOn)}`}
          </p>
          <ul className="mt-1">
            {payments.map((p) => (
              <li key={p.id} data-testid="bill-payment" className="flex min-h-[44px] items-center gap-5 border-t border-[var(--border-subtle)] text-[15px] first:border-t-0">
                <span className="w-20 shrink-0 tabular-nums text-[var(--text-secondary)]">{formatDateBR(p.date)}</span>
                <span className="min-w-0 flex-1 truncate" title={p.text}>{p.text}</span>
                <span className="max-w-[180px] truncate text-[13px] text-[var(--text-secondary)]">{p.account}</span>
                <span className="w-24 shrink-0 text-right tabular-nums">{formatBRL(p.amount, { decimals: 2, masked })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
