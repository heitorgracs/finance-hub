import React, { useMemo } from 'react';
import { tryPurchase } from '../../domain/ahead';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { TrialLine } from '../goals/TrialLine';
import { AmountPicker, QuickPicks } from '../ui/AmountPicker';

const ROW = 'grid min-h-[54px] grid-cols-[110px_minmax(0,1fr)] items-center gap-6 border-t border-[var(--border-subtle)] py-[7px]';
const COUNTS = [1, 2, 3, 6, 10, 12, 18, 24];

/** The weight of a purchase in installments before making it. */
export function PurchaseTrial({ price, count, onChange, today }: { price: number; count: number; onChange: (price: number, count: number) => void; today: string }) {
  const { state, privacyMode: masked } = useFinance();
  const installment = price / count;
  const trial = useMemo(() => tryPurchase(state, installment, count, today), [state, installment, count, today]);
  return (
    <section data-ref="FAT-07" data-testid="purchase-trial" className="mt-6">
      <div className="mb-2 flex items-baseline justify-between gap-6">
        <h2 className="text-xl font-normal tracking-tight">Antes de comprar</h2>
        <span className="text-[13px] text-[var(--text-secondary)]">{price > 0 ? 'no topo das barras, a compra que ainda não existe' : 'digite o preço e veja o peso de uma compra parcelada'}</span>
      </div>
      <div className={ROW}>
        <span>Preço</span>
        <AmountPicker label="Preço da compra" value={price} step={100} adds={[100, 500, 1000]} masked={masked} onChange={(v) => onChange(v, count)} fieldClassName="text-2xl font-medium tracking-[-0.02em]" data-testid="trial-price" />
      </div>
      <div className={ROW}>
        <span>Parcelas</span>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <QuickPicks
            label="Parcelas prontas"
            value={count}
            onChange={(v) => onChange(price, v)}
            picks={COUNTS.map((n) => ({
              value: n,
              name: `${n} ${n === 1 ? 'vez' : 'vezes'}`,
              label: `${n}x`,
            }))}
          />
          <AmountPicker label="Parcelas" prefix="" suffix="x" value={count} min={1} max={99} step={1} onChange={(v) => onChange(price, v)} />
          {price > 0 && (
            <span data-testid="trial-installment" className="ml-auto text-right tabular-nums">
              <b className="font-semibold">{formatBRL(installment, { decimals: 2, masked })}</b>
              <span className="text-[13px] text-[var(--text-secondary)]"> por mês</span>
            </span>
          )}
        </div>
      </div>
      <div className="border-t border-[var(--border-subtle)]">
        {price > 0 && (
          <TrialLine data-ref="FAT-07.a" trial={trial} note="se a parcela sair do que iria para os destinos">
            <button type="button" className="text-[15px] text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]" onClick={() => onChange(0, count)}>Tirar</button>
          </TrialLine>
        )}
      </div>
    </section>
  );
}
