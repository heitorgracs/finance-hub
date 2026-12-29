import React, { useMemo, useState } from 'react';
import { tryDebtExtra, withDebtExtra } from '../../domain/ahead';
import { getPath, payDebt } from '../../domain/goals';
import { getInstallmentsLeft } from '../../domain/stories/accounts';
import type { DebtContract } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL } from '../../utils/format';
import { TrialLine } from '../goals/TrialLine';
import { Button } from '../ui/DataTableControls';
import { AmountPicker, getQuickAdds } from '../ui/AmountPicker';
import { hatch } from '../ui/hatch';

const MOST = 120;
const ROW = 28;

/** One square for each installment: paid, still to pay, and no longer there. Long contracts go by the year. */
export function Installments({ debt, gone }: { debt: DebtContract; gone: number }) {
  const total = debt.totalInstallments;
  const per = total > MOST ? 12 : 1;
  const count = Math.ceil(total / per);
  const paid = Math.round((total - getInstallmentsLeft(debt)) / per);
  const until = Math.ceil((total - gone) / per);
  return (
    <span className="grid w-full gap-[3px]" style={{ gridTemplateColumns: `repeat(${Math.min(ROW, Math.max(count, 12))}, minmax(0, 1fr))` }}>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cn('h-9 rounded-[4px]', i < paid ? 'bg-[var(--flow-other)] opacity-60' : i < until ? 'bg-[var(--semantic-expense)]' : 'border border-[var(--semantic-expense)]')}
          style={i >= until ? { background: hatch('var(--semantic-expense)'), opacity: 0.55 } : undefined}
        />
      ))}
    </span>
  );
}

/** Paying more every month: the last installments go away, and the goals wait. */
export function DebtExtra({ debt, extra, onChange, today }: { debt: DebtContract; extra: number; onChange: (extra: number) => void; today: string }) {
  const { state, privacyMode: masked, savePath } = useFinance();
  const [isSaving, setSaving] = useState(false);
  const left = getInstallmentsLeft(debt);
  const contract = { installment: debt.monthlyInstallment, left, rate: debt.interestRateMonthly };
  const alone = payDebt(contract, 0);
  const faster = payDebt(contract, extra);
  const trial = useMemo(() => tryDebtExtra(state, debt, extra, today), [state, debt, extra, today]);
  const cut = Math.max(0, alone.months - faster.months);
  const saved = Math.max(0, alone.paid - faster.paid);
  const save = async () => {
    setSaving(true);
    if (await savePath(withDebtExtra(getPath(state), debt, extra), 'Pagamento extra nos destinos')) onChange(0);
    setSaving(false);
  };
  return (
    <div data-ref="DIV-04.b" data-testid="debt-extra" className="mt-6">
      <div className="grid min-h-[54px] grid-cols-[170px_minmax(0,1fr)] items-center gap-6 border-t border-[var(--border-subtle)]">
        <span>Pagar a mais por mês</span>
        <AmountPicker label={`Pagar a mais por mês em ${debt.name}`} value={extra} step={50} adds={getQuickAdds(debt.monthlyInstallment)} masked={masked} onChange={onChange} fieldClassName="text-xl" />
      </div>
      {extra > 0 && (
        <>
          <p aria-live="polite" className="text-[15px] text-[var(--text-secondary)]">
            {cut === 0 ? 'Ainda não tira nenhuma parcela.' : `${cut === 1 ? 'Some 1 parcela' : `Somem ${cut} parcelas`} do fim${saved >= 1 ? `, com ${formatBRL(saved, { masked, decimals: 0 })} a menos de juros` : ''}.`}
          </p>
          <TrialLine trial={trial} note="porque o extra sai do que iria para lá">
            <Button variant="ghost" onClick={() => onChange(0)}>Desfazer</Button>
            <Button variant="primary" loading={isSaving} data-testid="debt-extra-save" onClick={() => void save()}>Levar para os destinos</Button>
          </TrialLine>
        </>
      )}
    </div>
  );
}
