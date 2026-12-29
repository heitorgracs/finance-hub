import React from 'react';
import { shiftMonth } from '../../domain/calculations';
import { todayIso } from '../../domain/localDate';
import { formatShare } from '../../domain/stories/budget';
import type { BudgetBucket } from '../../domain/types';
import { formatBRL, formatMonthShort } from '../../utils/format';
import { useExplain } from '../budget/useExplain';
import { TipContent } from '../ui/HoverTip';

const GAP = 3;
/** Room for the two lines of a result. */
const ROW = 60;
const DAYS = 30;

interface Slice {
  id: string;
  name: string;
  percent: number;
  color: string;
  amount: number;
  result: string;
  note: string;
}

/** Each slice of the income goes to what it becomes: money for each day, or what it adds up to in a year. */
export function IncomeFlow({
  groups,
  total,
  amountOf,
  active,
  onActive,
  masked,
}: {
  groups: { kind: BudgetBucket['kind']; color: string; buckets: BudgetBucket[] }[];
  total: number;
  amountOf: (bucket: BudgetBucket) => number;
  active: string | null;
  onActive: (id: string | null) => void;
  masked: boolean;
}) {
  const explain = useExplain();
  const until = formatMonthShort(shiftMonth(todayIso().slice(0, 7), 12));
  const slices = groups.flatMap(({ kind, color, buckets }) =>
    buckets
      .filter((b) => b.targetPercent > 0)
      .map((b): Slice => {
        const amount = amountOf(b);
        return kind === 'EXPENSE'
          ? { id: b.id, name: b.name, percent: b.targetPercent, color, amount, result: `${formatBRL(amount / DAYS, { masked, decimals: 0 })} por dia`, note: 'para gastar' }
          : { id: b.id, name: b.name, percent: b.targetPercent, color, amount, result: formatBRL(amount * 12, { masked, decimals: 0, showSign: true }), note: `até ${until}` };
      })
  );
  if (slices.length === 0) return <div className="h-12 rounded-[4px] bg-[var(--bg-elevated)]" />;

  const scale = Math.max(total, 100);
  const height = Math.max(380, slices.length * ROW);
  let top = 0;
  const placed = slices.map((slice) => {
    const size = Math.max(3, (slice.percent / scale) * height);
    const from = top;
    top += size;
    return { ...slice, from, size: Math.max(2, size - GAP), end: 0 };
  });
  // Each result in front of its slice, pushed down, then up, until every name has room
  placed.forEach((p, i) => (p.end = Math.max(p.from + p.size / 2, i ? placed[i - 1].end + ROW : ROW / 2)));
  for (let i = placed.length - 1; i >= 0; i -= 1) {
    placed[i].end = Math.min(placed[i].end, i === placed.length - 1 ? height - ROW / 2 : placed[i + 1].end - ROW);
  }

  return (
    <div className="relative" style={{ height }}>
      <div className="absolute inset-y-0 left-0 w-[18%] rounded-[4px] bg-[var(--bg-elevated)]" />
      <svg aria-hidden="true" className="absolute inset-y-0 left-[18%] w-[34%]" width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ width: '34%' }}>
        {placed.map((p) => {
          const half = Math.min(p.size, ROW - 16) / 2;
          return (
            <path
              key={p.id}
              d={`M0,${p.from} C50,${p.from} 50,${p.end - half} 100,${p.end - half} L100,${p.end + half} C50,${p.end + half} 50,${p.from + p.size} 0,${p.from + p.size} Z`}
              fill={p.color}
              opacity={active === null ? 0.22 : active === p.id ? 0.45 : 0.07}
              className="transition-opacity duration-200"
            />
          );
        })}
      </svg>
      {placed.map((p) => {
        const dim = active !== null && active !== p.id ? 0.35 : 1;
        const half = Math.min(p.size, ROW - 16) / 2;
        return (
          <React.Fragment key={p.id}>
            <button
              type="button"
              aria-label={`${p.name}: ${formatShare(p.percent)} da renda`}
              className="absolute left-0 w-[18%] overflow-hidden rounded-[3px] px-3 text-left text-[13px] font-semibold text-[var(--bg-canvas)] transition-opacity duration-200"
              style={{ top: p.from, height: p.size, background: p.color, opacity: dim }}
              {...explain(
                p.id,
                () => <TipContent masked={masked} amount={p.amount} title={`por mês em ${p.name}`} facts={[`${formatShare(p.percent)} da renda`]} />,
                { onActive }
              )}
            >
              {p.size >= 22 && <span className="block truncate">{formatShare(p.percent)}</span>}
            </button>
            <span aria-hidden="true" className="absolute left-[52%] w-1.5 rounded-[2px]" style={{ top: p.end - half, height: half * 2, background: p.color, opacity: dim }} />
            <div className="absolute left-[55%] right-0 flex -translate-y-1/2 items-center justify-between gap-6 transition-opacity duration-200" style={{ top: p.end, opacity: dim }}>
              <span className="min-w-0">
                <span className="block truncate text-xl leading-tight tracking-tight tabular-nums">{p.result}</span>
                <span className="block truncate text-[13px] text-[var(--text-secondary)]">{p.name}, {p.note}</span>
              </span>
              <span className="shrink-0 text-[15px] tabular-nums text-[var(--text-secondary)]">{formatBRL(p.amount, { masked, decimals: 0 })} por mês</span>
            </div>
          </React.Fragment>
        );
      })}
      {total > 100.05 && (
        <span className="absolute left-0 w-[20%] border-t-2 border-[var(--text-primary)]" style={{ top: (100 / scale) * height }}>
          <span className="sr-only">Fim da renda</span>
        </span>
      )}
    </div>
  );
}
