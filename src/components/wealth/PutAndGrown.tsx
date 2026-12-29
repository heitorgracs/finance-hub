import React from 'react';
import type { EnrichedB3Position } from '../../domain/calculations';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';

/** For each kind of investment, what was put in and what it became. Only where the price paid is known. */
export function PutAndGrown({ positions, classes }: { positions: readonly EnrichedB3Position[]; classes: readonly { assetClass: string; label: string }[] }) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const rows = classes
    .map(({ assetClass, label }) => {
      const list = positions.filter((p) => p.assetClass === assetClass && p.hasCostBasis);
      const grown = list.reduce((sum, p) => sum + p.profitLoss, 0);
      const now = list.reduce((sum, p) => sum + p.netValue, 0);
      return { label, now, grown, put: now - grown };
    })
    .filter((r) => r.now > 0)
    .sort((a, b) => b.now - a.now);
  if (rows.length === 0) return null;
  const top = Math.max(...rows.map((r) => Math.max(r.now, r.put)));
  const at = (v: number) => `${(Math.max(0, v) / top) * 100}%`;
  return (
    <section data-ref="INV-10" data-testid="put-and-grown" data-ledger aria-label="O que você colocou e o que cresceu">
      <p className="mb-3 flex gap-6 text-[13px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-[3px] bg-[var(--semantic-invest)] opacity-40" />o que você colocou</span>
        <span className="inline-flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-[3px] bg-[var(--semantic-invest)]" />o que cresceu</span>
      </p>
      <ul className="border-b border-[var(--border-subtle)]">
        {rows.map((r) => (
          <li
            key={r.label}
            tabIndex={0}
            className="grid min-h-[46px] grid-cols-[180px_minmax(0,1fr)_130px_110px] items-center gap-6 border-t border-[var(--border-subtle)]"
            {...bind(<TipContent masked={masked} title={r.label} rows={[{ label: 'Você colocou', amount: r.put }, { label: r.grown >= 0 ? 'Cresceu' : 'Perdeu', amount: r.grown }, { label: 'Vale hoje', amount: r.now, total: true }]} />)}
          >
            <span className="truncate">{r.label}</span>
            <span aria-hidden className="relative h-4">
              <span className="fh-grow absolute inset-y-0 left-0 rounded-[3px] bg-[var(--semantic-invest)] opacity-40" style={{ width: at(Math.min(r.put, r.now)) }} />
              {r.grown > 0 && <span className="absolute inset-y-0 rounded-r-[3px] bg-[var(--semantic-invest)]" style={{ left: at(r.put), width: at(r.grown) }} />}
              {r.grown < 0 && <span className="absolute inset-y-0 rounded-r-[3px] border border-dashed border-[var(--semantic-invest)]" style={{ left: at(r.now), width: at(-r.grown) }} />}
            </span>
            <span className="text-right font-medium tabular-nums">{formatBRL(r.now, { masked, decimals: 0 })}</span>
            <span className="text-right text-[15px] tabular-nums text-[var(--text-secondary)]">{formatBRL(r.grown, { masked, decimals: 0, showSign: true })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
