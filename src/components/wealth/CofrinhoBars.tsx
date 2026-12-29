import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import type { CofrinhoYieldSummary } from '../../domain/calculations';
import type { CofrinhoPurpose, CofrinhoSnapshot } from '../../domain/types';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { TipContent } from '../ui/HoverTip';
import { useGrown, usePressTip } from './hooks';

export interface CofrinhoBarsProps {
  cofrinhos: CofrinhoYieldSummary[];
  snapshots: ReadonlyMap<string, CofrinhoSnapshot>;
  /** Estimated yield of the selected month, by cofrinho of the user. */
  monthYield: ReadonlyMap<string, number>;
  monthName: string;
  /** Bank ids of the cofrinhos listed now; null when the bank lists none. */
  reported?: ReadonlySet<string> | null;
  /** New cofrinho -> name of the one it seems to continue. */
  continues?: ReadonlyMap<string, string>;
  /** The least that left each cofrinho without a record. */
  gaps?: ReadonlyMap<string, number>;
  onExplainGap?: (id: string) => void;
  onIgnoreGap?: (id: string, gap: number) => void;
  /** Absent when there is nothing saved to edit. */
  onEdit?: (cofrinho: CofrinhoYieldSummary) => void;
  masked: boolean;
}

const ROW =
  'grid grid-cols-[minmax(0,1fr)_auto_36px] items-center gap-x-3 md:grid-cols-[minmax(0,250px)_minmax(0,1fr)_120px_130px_36px] md:gap-x-6';

const KINDS: Record<CofrinhoPurpose, string> = {
  INVESTMENT: 'conta na meta de investimento',
  SAVINGS: 'fora das metas',
};
const COLOR = 'var(--semantic-save)';

const balanceOf = (c: CofrinhoYieldSummary) => c.currentBalance ?? c.netFlow;
const rate = (value: number) => `${String(value).replace('.', ',')}%`;

/** Cofrinhos by balance on one scale. Someone else's comes after a rule, hollow and out of the sums. */
export function CofrinhoBars({ cofrinhos, snapshots, monthYield, monthName, reported, continues, gaps, onExplainGap, onIgnoreGap, onEdit, masked }: CofrinhoBarsProps) {
  const { press, hide } = usePressTip();
  const grown = useGrown();
  const [on, setOn] = useState<string | null>(null);
  const own = cofrinhos.filter((c) => !c.excludeFromTotals);
  const others = cofrinhos.filter((c) => c.excludeFromTotals);
  const kindOf = (c: CofrinhoYieldSummary) => snapshots.get(c.id)?.purpose ?? 'INVESTMENT';
  const max = Math.max(...cofrinhos.map(balanceOf), 0) || 1;
  const money = (value: number) => formatBRL(value, { masked });

  const describe = (c: CofrinhoYieldSummary) => (
    <TipContent
      amount={balanceOf(c)}
      title={c.name}
      facts={[
        c.cdiPercent > 0 ? c.rateLabel : 'taxa não informada',
        !c.excludeFromTotals &&
          snapshots.has(c.id) &&
          KINDS[kindOf(c)],
        c.currentBalance !== undefined
          ? c.lastUpdatedDate && `saldo de ${formatDateBR(c.lastUpdatedDate)}`
          : 'saldo pelas movimentações',
      ]}
      rows={[
        ...(c.cdiPercent > 0
          ? [
              { label: 'Por dia útil, estimado', amount: c.estimatedDailyNet },
              { label: 'Imposto sobre o rendimento', text: rate(c.irRatePercent) },
              ...(c.nextIrRatePercent !== null && c.daysToNextIrTier !== null
                ? [
                    {
                      label: `Cai para ${rate(c.nextIrRatePercent)} em`,
                      text: `${c.daysToNextIrTier} ${c.daysToNextIrTier === 1 ? 'dia' : 'dias'}`,
                    },
                  ]
                : []),
            ]
          : []),
        { label: 'Depósitos', amount: c.totalDeposited },
        { label: 'Retiradas', amount: c.totalWithdrawn },
        {
          label: 'Última retirada',
          text: c.lastWithdrawalDate
            ? `${formatDateBR(c.lastWithdrawalDate)}, há ${c.daysWithoutWithdrawal} ${c.daysWithoutWithdrawal === 1 ? 'dia' : 'dias'}`
            : 'nenhuma',
        },
        ...(c.lastMovementDate
          ? [{ label: `${c.movementCount} ${c.movementCount === 1 ? 'movimento' : 'movimentos'}, último em`, text: formatDateBR(c.lastMovementDate) }]
          : []),
      ]}
      masked={masked}
    />
  );

  const renderRow = (c: CofrinhoYieldSummary) => {
    const handlers = press(() => describe(c));
    const estimate = monthYield.get(c.id) ?? 0;
    const reserveId = snapshots.get(c.id)?.pluggyReserveId;
    const previous = continues?.get(c.id);
    const gap = gaps?.get(c.id);
    const question = previous
      ? `É o ${previous}?`
      : reported && reserveId && !reported.has(reserveId)
        ? 'O banco não informa mais: confira'
        : 'Novo: confira os dados';
    return (
      <div
        key={c.id}
        role="group"
        tabIndex={0}
        aria-label={`${c.name}: ${money(balanceOf(c))}`}
        data-testid={`cofrinho-card-${c.id}`} data-ref="REN-03.a"
        {...handlers}
        onPointerEnter={() => setOn(c.id)}
        onFocus={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.currentTarget.matches(':focus-visible')) setOn(c.id);
          handlers.onFocus(e);
        }}
        onBlur={() => {
          setOn(null);
          hide();
        }}
        className={cn(
          ROW,
          'gap-y-2 rounded-[6px] py-[7px] text-sm transition-opacity duration-150 focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none'
        )}
        style={{ opacity: on && on !== c.id ? 0.25 : 1 }}
      >
        <div className="min-w-0">
          <p className="truncate">
            <span className="font-semibold">{c.name}</span>
            <span className="ml-2 text-[var(--text-secondary)]">{c.cdiPercent > 0 ? c.rateLabel : 'sem taxa'}</span>
          </p>
          {onEdit && snapshots.get(c.id)?.needsReview && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hide();
                onEdit(c);
              }}
              className="text-left text-xs font-medium underline underline-offset-4"
            >
              {question}
            </button>
          )}
          {gap !== undefined && (
            <p data-ref="REN-03.d" data-testid={`cofrinho-gap-${c.id}`} className="text-xs text-[var(--text-secondary)]">
              Falta registrar uma saída de {money(gap)} ou mais.{' '}
              {[
                { label: 'Registrar', run: () => onExplainGap?.(c.id) },
                { label: 'Ignorar', run: () => onIgnoreGap?.(c.id, gap) },
              ].map(({ label, run }) => (
                <button
                  key={label}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    hide();
                    run();
                  }}
                  className="mr-2 font-medium text-[var(--text-primary)] underline underline-offset-4"
                >
                  {label}
                </button>
              ))}
            </p>
          )}
        </div>
        <div className="order-last col-span-full h-5 md:order-none md:col-span-1" aria-hidden="true">
          <div
            className={cn(
              'h-full rounded-r-[3px] fh-grow',
              c.excludeFromTotals && 'border border-dashed border-[var(--border-strong)]'
            )}
            style={{
              width: grown ? `${(Math.max(0, balanceOf(c)) / max) * 100}%` : 0,
              minWidth: 2,
              background: c.excludeFromTotals ? undefined : COLOR,
            }}
          />
        </div>
        <div className="text-right font-medium tabular-nums">
          {money(balanceOf(c))}
          {estimate >= 0.01 && (
            <span className="block text-xs font-normal text-[var(--text-secondary)] md:hidden">+{money(estimate)} est.</span>
          )}
        </div>
        <div className="hidden text-right tabular-nums text-[var(--text-secondary)] md:block">
          {estimate >= 0.01 ? `+${money(estimate)}` : ''}
        </div>
        {onEdit ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              hide();
              onEdit(c);
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              hide();
            }}
            aria-label={`Gerenciar ${c.name}`}
            data-testid={`edit-cofrinho-btn-${c.id}`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <Pencil className="h-4 w-4" />
          </button>
        ) : (
          <span />
        )}
      </div>
    );
  };

  return (
    <div onPointerLeave={() => setOn(null)}>
      <div className={cn(ROW, 'text-xs text-[var(--text-secondary)]')} aria-hidden="true">
        <span className="hidden text-right md:col-start-3 md:block">Saldo</span>
        <span className="hidden whitespace-nowrap text-right md:block">
          {monthYield.size > 0 && `${monthName}, estimado`}
        </span>
      </div>
      {own.map(renderRow)}
      {others.length > 0 && (
        <div className="mt-3 border-t border-[var(--border-subtle)] pt-4">
          <p className="text-xs text-[var(--text-secondary)]">
            {[...new Set(others.map((c) => c.ownerLabel || 'Terceiros'))].join(', ')}: não entra nas suas somas
          </p>
          {others.map(renderRow)}
        </div>
      )}
    </div>
  );
}
