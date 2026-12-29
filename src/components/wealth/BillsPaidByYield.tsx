import React from 'react';
import type { Coverage } from '../../domain/ahead';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

/** The bills of the month side by side, the smallest first, painted as far as the yield goes. */
export function BillsPaidByYield({ coverage, amount }: { coverage: Coverage; amount: number }) {
  const { privacyMode: masked, setActiveRoute } = useFinance();
  const { bind, hide } = useHoverTip();
  const { bills, total } = coverage;
  const next = bills.find((b) => b.share < 1);
  const reach = Math.min(1, amount / total);
  const paid = bills.filter((b) => b.share >= 1);
  const small = paid.filter((b) => b.amount / total <= 0.09);
  return (
    <section data-ref="REN-09" data-testid="yield-coverage" aria-label="Contas que o rendimento paga">
      <p className="mb-2 text-[15px]" style={reach > 0.6 ? { textAlign: 'right', paddingRight: `${(1 - reach) * 100}%` } : { paddingLeft: `${reach * 100}%` }}>
        <b className="font-semibold">chega até aqui</b>
        {next && next.share > 0.01 && <span className="text-[var(--text-secondary)]">, {Math.round(next.share * 100)}% de {next.name}</span>}
      </p>
      <div className="relative flex h-[92px] gap-[2px]">
        {bills.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-label={`${b.name}: ${formatBRL(b.amount, { masked })}, ${Math.round(b.share * 100)}% pago pelo rendimento`}
            onClick={() => {
              hide();
              setActiveRoute('bills');
            }}
            className="relative min-w-0 overflow-hidden rounded-[3px] border border-[var(--border-default)] text-left"
            style={{ flex: `${b.amount} 1 0%` }}
            {...bind(<TipContent masked={masked} title={b.name} amount={b.amount} facts={[b.share >= 1 ? 'pago pelo rendimento' : b.share > 0 ? `${Math.round(b.share * 100)}% pago pelo rendimento` : 'ainda sai da sua renda']} action="Clique para ver as contas fixas." />)}
          >
            <span className="fh-grow absolute inset-y-0 left-0 bg-[var(--semantic-income)]" style={{ width: `${b.share * 100}%`, opacity: 0.6 }} />
            {b.amount / total > 0.09 && (b.share === 0 || b.share >= 1) && (
              <span className="relative block p-3 text-[13px] leading-snug">
                <span className="block truncate font-semibold">{b.name}</span>
                <span className="block tabular-nums">{formatBRL(b.amount, { masked, decimals: 0 })}</span>
              </span>
            )}
          </button>
        ))}
        <span aria-hidden className="pointer-events-none absolute -inset-y-2 w-[3px] bg-[var(--text-primary)]" style={{ left: `${reach * 100}%` }} />
      </div>
      {small.length > 0 && <p className="mt-3 text-[13px] text-[var(--text-secondary)]">As menores, já pagas: {small.map((b) => b.name).join(', ')}.</p>}
    </section>
  );
}
