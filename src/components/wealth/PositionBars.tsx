import React, { useState } from 'react';
import { ASSET_CLASS_LABELS, type EnrichedB3Position } from '../../domain/calculations';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { TipContent } from '../ui/HoverTip';
import { percent, useGrown, usePressTip } from './hooks';

export interface PositionBarsProps {
  positions: EnrichedB3Position[];
  /** Kept lit while a class or a broker is under the pointer. Null means no emphasis. */
  lit: ((position: EnrichedB3Position) => boolean) | null;
  dividends: ReadonlyMap<string, number>;
  /** Shown under the rows while a filter is on. */
  total?: { label: string; value: number; difference: number | null; /** In reais, of the ones with the price paid. */ gain: number | null };
  masked: boolean;
}

const ROW =
  'grid grid-cols-[minmax(0,1fr)_auto_64px] items-center gap-x-3 md:grid-cols-[minmax(0,250px)_minmax(0,1fr)_120px_120px_64px] md:gap-x-6';

/** Two decimals, or as many as a small quantity needs to show four digits. */
export function formatQuantity(quantity: number): string {
  if (Number.isInteger(quantity)) return quantity.toLocaleString('pt-BR');
  const needed = 3 - Math.floor(Math.log10(Math.abs(quantity)));
  return quantity.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(quantity) < 1 ? Math.min(12, needed) : 2,
  });
}

/** Sizes of the bar and of the mark. A sold position is owed: same bar, by its size. */
export function getPositionBar(p: Pick<EnrichedB3Position, 'netValue' | 'investedCost' | 'hasCostBasis'>) {
  return { value: Math.abs(p.netValue), cost: p.hasCostBasis ? Math.abs(p.investedCost) : 0 };
}

/** Every asset on one scale: the bar is what it is worth, the mark is what was paid. */
export function PositionBars({ positions, lit, dividends, total, masked }: PositionBarsProps) {
  const { press, hide } = usePressTip();
  const grown = useGrown();
  const [on, setOn] = useState<string | null>(null);
  const max = Math.max(...positions.map(getPositionBar).map((bar) => Math.max(bar.value, bar.cost)), 0) || 1;
  const at = (value: number) => `${grown ? (Math.max(0, value) / max) * 100 : 0}%`;
  const money = (value: number, showSign = false) => formatBRL(value, { decimals: 2, masked, showSign });

  const describe = (p: EnrichedB3Position) => {
    const received = dividends.get(p.ticker) ?? 0;
    const hasQuote = p.assetClass !== 'RENDA_FIXA';
    const isCoin = p.assetClass === 'CRIPTO';
    return (
      <TipContent
        amount={p.netValue}
        title={p.name}
        facts={[
          p.netValue < 0 && 'Posição vendida: é o que você deve',
          p.hasCostBasis &&
            Math.abs(p.profitLoss) >= 0.01 &&
            `${money(Math.abs(p.profitLoss))} ${p.profitLoss > 0 ? 'acima' : 'abaixo'} do que você pagou`,
          p.rateLabel,
        ]}
        rows={[
          ...(hasQuote ? [{ label: 'Quantidade', text: formatQuantity(p.quantity) }] : []),
          ...(hasQuote
            ? [
                { label: 'Preço médio pago', text: p.hasCostBasis ? money(p.averagePrice) : 'não informado' },
                { label: 'Cotação', text: p.currentPrice > 0 ? money(p.currentPrice) : 'não informada' },
              ]
            : []),
          { label: 'Você pagou', text: p.hasCostBasis ? money(p.investedCost) : 'não informado' },
          ...(hasQuote && !isCoin ? [{ label: 'Dividendos em 12 meses', amount: received }] : []),
          ...(p.maturityDate ? [{ label: 'Vencimento', text: formatDateBR(p.maturityDate) }] : []),
          { label: 'Parte do total', text: percent(p.weightPercent) },
          { label: 'Corretora', text: p.brokerName },
          { label: 'Valor de', text: p.valuationDate
              ? `${formatDateBR(p.valuationDate)}${p.quoteSource === 'YAHOO' ? ', pelo Yahoo' : p.quoteSource === 'BINANCE' ? ', pela Binance' : ''}`
              : 'data não informada',
          },
        ]}
        masked={masked}
      />
    );
  };

  return (
    <table className="block w-full text-left text-sm" data-testid="b3-positions-table" data-ref="INV-04.d" role="table">
      <thead className="block" role="rowgroup">
        <tr className={cn(ROW, 'pb-2 text-xs text-[var(--text-secondary)]')} role="row">
          <th className="font-normal md:col-span-2" role="columnheader">
            <span className="sr-only">Ativo. </span>
            <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 md:ml-[274px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-[2px] bg-[var(--semantic-invest)]" /> quanto vale
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-[3px] bg-[var(--text-primary)]" /> quanto você pagou
              </span>
            </span>
          </th>
          <th className="hidden text-right font-normal md:block" role="columnheader">
            Vale hoje
          </th>
          <th className="hidden text-right font-normal md:block" role="columnheader">
            Diferença
          </th>
          <th className="col-start-3 text-right font-normal md:col-start-auto" role="columnheader">
            <span className="sr-only">Diferença </span>em %
          </th>
        </tr>
      </thead>
      <tbody className="block" role="rowgroup" onPointerLeave={() => setOn(null)}>
        {positions.map((p) => {
          const handlers = press(() => describe(p));
          const dim = on ? on !== p.id : lit ? !lit(p) : false;
          const bar = getPositionBar(p);
          const gap = p.hasCostBasis ? bar.cost - bar.value : 0;
          return (
            <tr
              key={p.id}
              role="row"
              tabIndex={0}
              {...handlers}
              onPointerEnter={() => setOn(p.id)}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) setOn(p.id);
                handlers.onFocus(e);
              }}
              onBlur={() => {
                setOn(null);
                hide();
              }}
              className={cn(
                ROW,
                'cursor-default gap-y-1.5 rounded-[6px] py-2.5 transition-opacity duration-150 focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none md:py-0'
              )}
              style={{ opacity: dim ? 0.22 : 1 }}
            >
              <td className="min-w-0 truncate md:py-[7px]" role="cell">
                {p.assetClass === 'RENDA_FIXA' ? (
                  <span className="font-semibold">{p.name}</span>
                ) : (
                  <>
                    <span className="font-semibold">{p.ticker}</span>
                    {p.name !== p.ticker && (
                      <span className="ml-2 text-[var(--text-secondary)]">{p.name}</span>
                    )}
                  </>
                )}
                <span className="sr-only">, {ASSET_CLASS_LABELS[p.assetClass]}</span>
              </td>
              <td className="order-last col-span-full md:order-none md:col-span-1" role="cell">
                <span className="relative block h-4 md:h-5" aria-hidden="true">
                  <span
                    className="absolute inset-y-0 left-0 rounded-r-[3px] bg-[var(--semantic-invest)] fh-grow"
                    style={{ width: at(bar.value), minWidth: bar.value > 0 ? 2 : 0 }}
                  />
                  {gap > 0 && (
                    <span
                      className="absolute inset-y-0 bg-[var(--semantic-invest)] opacity-20 fh-grow"
                      style={{ left: at(bar.value), width: at(gap) }}
                    />
                  )}
                  {p.hasCostBasis && (
                    <span
                      className="absolute -inset-y-1 -ml-px w-[3px] bg-[var(--text-primary)] shadow-[0_0_0_1px_var(--bg-canvas)] fh-grow"
                      style={{ left: at(bar.cost) }}
                    />
                  )}
                </span>
              </td>
              <td className="text-right font-medium tabular-nums" role="cell">
                {money(p.netValue)}
              </td>
              <td className="hidden text-right tabular-nums md:block" role="cell" data-testid="position-gain">
                {p.hasCostBasis ? money(p.profitLoss, true) : ''}
              </td>
              <td className="text-right tabular-nums text-[var(--text-secondary)]" role="cell">
                {p.hasCostBasis ? percent(p.profitLossPercent, { showSign: true, masked }) : 'sem custo'}
              </td>
            </tr>
          );
        })}
      </tbody>
      {total && positions.length > 0 && (
        <tfoot className="block border-t border-[var(--border-subtle)]" role="rowgroup">
          <tr className={cn(ROW, 'py-[7px] font-semibold')} role="row">
            <td className="md:col-span-2" role="cell">
              {total.label}
            </td>
            <td className="text-right tabular-nums" role="cell">
              {money(total.value)}
            </td>
            <td className="hidden text-right tabular-nums md:block" role="cell">
              {total.gain === null ? '' : money(total.gain, true)}
            </td>
            <td className="text-right tabular-nums" role="cell">
              {total.difference === null ? '' : percent(total.difference, { showSign: true, masked })}
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}
