import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import type { BillKind } from '../../domain/setup';
import { getSetupBills, getTypedIndex, type SetupBill } from '../../domain/setupBills';
import { cn, formatMonthShort } from '../../utils/format';
import { Amount, EXPENSE, Label, QUIET, SplitFigure } from './bands';
import { BillEditor, type BillChange } from './BillEditor';
import { StepTitle, useMoney, type StepProps } from './parts';

const FLEX = 'var(--semantic-expense-light)';
const counted = (b: SetupBill) => (b.kind === 'NO' ? 0 : b.amount);
const sumOf = (list: SetupBill[]) => list.reduce((sum, b) => sum + counted(b), 0);

/** What leaves every month: the income of the step before splits into each bill, and what is left stays open. */
export function BillsStep({ state, data, answers, change, month, preview }: StepProps) {
  const money = useMoney();
  const bills = useMemo(() => getSetupBills(state, data, answers, month), [state, data, answers.kinds, answers.names, answers.added, month]);
  const hasKnown = bills.some((b) => b.from === 'KNOWN');
  const [editing, setEditing] = useState<SetupBill | 'NEW' | null>(null);
  // What each one was before leaving the list, to come back the same
  const [before, setBefore] = useState<Record<string, BillKind>>({});

  const update = (bill: SetupBill, patch: Partial<BillChange>) => {
    const at = getTypedIndex(bill.id);
    if (at >= 0) return change({ added: answers.added.map((b, i) => (i === at ? { ...b, ...patch } : b)) });
    return change({
      ...(patch.kind ? { kinds: { ...answers.kinds, [bill.id]: patch.kind } } : {}),
      ...(patch.name && patch.name !== bill.name ? { names: { ...answers.names, [bill.id]: patch.name } } : {}),
    });
  };
  const flip = (bill: SetupBill) => {
    if (bill.kind !== 'NO') setBefore((prev) => ({ ...prev, [bill.id]: bill.kind }));
    update(bill, { kind: bill.kind === 'NO' ? (before[bill.id] ?? bill.usualKind) : 'NO' });
  };
  const save = (next: BillChange) => {
    if (editing === 'NEW') change({ added: [...answers.added, { name: next.name, amount: next.amount ?? 0, kind: next.kind }] });
    else if (editing) update(editing, next);
    setEditing(null);
  };
  const noteOf = (b: SetupBill) => {
    const last = b.payments[0];
    return [
      b.from === 'TYPED' ? 'Digitada por você' : last ? [last.account, `dia ${Number(last.date.slice(8, 10))}`].filter(Boolean).join(', ') : 'Sem pagamento recente',
      ...(b.from === 'FOUND' && hasKnown ? ['nova'] : []),
      ...(b.kind === 'SHARED' ? ['dividida'] : []),
      ...(b.endsOn ? [`até ${formatMonthShort(b.endsOn)}`] : []),
    ].join(', ');
  };
  return (
    <div data-ref="GER-18.f">
      <StepTitle
        title={bills.length > 0 ? <span data-testid="setup-bills-total">Todo mês saem <b className="font-medium">{money(sumOf(bills))}</b>.</span> : 'O que se repete\ntodo mês.'}
        lead={bills.length === 0 ? 'Ainda não há meses suficientes para reconhecer as contas. Escreva as que você paga.' : bills.every((b) => b.kind !== 'NO') ? 'Clique no que não é conta fixa.' : 'Clique para tirar ou incluir.'}
      />
      {bills.length > 0 && <BillBands bills={bills} income={preview.room.income} renderRow={(b) => <Row bill={b} note={noteOf(b)} onFlip={() => flip(b)} onEdit={() => setEditing(b)} />} />}
      <button type="button" data-testid="setup-add-bill" className={`mt-3 ${QUIET}`} onClick={() => setEditing('NEW')}>
        <Plus className="h-4 w-4" />Outra conta
      </button>
      {editing && (
        <BillEditor
          bill={editing === 'NEW' ? null : editing}
          typedAmount={editing === 'NEW' ? undefined : answers.added[getTypedIndex(editing.id)]?.amount}
          onClose={() => setEditing(null)}
          onSave={save}
        />
      )}
    </div>
  );
}

/** Title, lead, the button under the figure and the footer of the step. */
const AROUND = 410;

function BillBands({ bills, income, renderRow }: { bills: SetupBill[]; income: number; renderRow: (bill: SetupBill) => React.ReactNode }) {
  const money = useMoney();
  const byId = new Map(bills.map((b) => [b.id, b]));
  const parts = [
    { label: 'Essencial', color: EXPENSE, value: sumOf(bills.filter((b) => b.isEssential)) },
    { label: 'Não essencial', color: FLEX, value: sumOf(bills.filter((b) => !b.isEssential)) },
  ];
  return (
    <SplitFigure
      around={AROUND}
      start={income}
      color={income > 0 ? undefined : 'var(--text-primary)'}
      lines={bills.map((b) => ({ id: b.id, value: counted(b), color: b.isEssential ? EXPENSE : FLEX }))}
      renderRow={(id) => renderRow(byId.get(id)!)}
      end={{ left: 'Você decide nos próximos passos.', short: 'As contas passam da sua renda.', testId: 'setup-bills-left' }}
      aside={
        <>
          <span className="text-[15px] text-[var(--text-secondary)]">{income > 0 ? 'Sua renda' : 'Contas fixas'}</span>
          <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(income > 0 ? income : sumOf(bills))}</span>
          <span className="mt-5 space-y-1.5 text-[13px] text-[var(--text-secondary)]">
            {parts.map((p) => (
              <span key={p.label} className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
                <span className="flex-1">{p.label}</span>
                <span className="tabular-nums text-[var(--text-primary)]">{money(p.value)}</span>
              </span>
            ))}
          </span>
        </>
      }
    />
  );
}

function Row({ bill, note, onFlip, onEdit }: { bill: SetupBill; note: string; onFlip: () => void; onEdit: () => void }) {
  const money = useMoney();
  return (
    <span data-testid="setup-bill" className="flex h-full min-w-0 flex-1 items-center">
      <button
        type="button"
        aria-pressed={bill.kind !== 'NO'}
        onClick={onFlip}
        className={cn('flex h-full min-w-0 flex-1 items-center gap-5 text-left transition-opacity duration-300', bill.kind === 'NO' && 'opacity-45')}
      >
        <Label name={bill.name} note={note} />
        <Amount>{money(bill.amount)}</Amount>
      </button>
      <button
        type="button"
        aria-label={`Ajustar ${bill.name}`}
        onClick={onEdit}
        className="ml-3 flex h-full max-h-10 w-10 shrink-0 items-center justify-center text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
      >
        <Pencil className="h-4 w-4" />
      </button>
    </span>
  );
}
