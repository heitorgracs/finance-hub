import React from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { BucketProgressItem } from '../../domain/calculations';
import { getBucketStatus, type MonthPace } from '../../domain/stories/budget';
import type { BudgetBucket } from '../../domain/types';
import { cn, formatBRL } from '../../utils/format';
import { DropdownMenu } from '../ui/DataTableControls';

/** Name, bar and result share the same columns in every group. */
const COLUMNS =
  'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 text-left sm:grid-cols-[minmax(130px,190px)_minmax(0,1fr)_minmax(170px,auto)] sm:gap-x-7 lg:grid-cols-[210px_minmax(0,1fr)_210px]';

interface BarProps {
  /** Both are parts of the whole width, on the same scale in every row. */
  value: number;
  limit: number;
  color: string;
  /** Marks what is past the limit. */
  flagExcess: boolean;
  pace: MonthPace | null;
}

function LimitBar({ value, limit, color, flagExcess, pace }: BarProps) {
  const at = (part: number) => `${Math.max(0, part) * 100}%`;
  const inside = flagExcess ? Math.min(value, limit) : value;
  return (
    <span className="relative block h-6 w-full" aria-hidden="true">
      <span
        className="absolute inset-y-0 left-0 rounded-[3px] bg-[var(--bg-elevated)]"
        style={{ width: at(limit) }}
      />
      <span
        className="absolute inset-y-0 left-0 rounded-[3px]"
        style={{ width: at(inside), background: color }}
      />
      {flagExcess && value > limit && (
        <span
          className="absolute inset-y-0 rounded-r-[3px]"
          style={{
            left: at(limit),
            width: at(value - limit),
            background: `repeating-linear-gradient(135deg, ${color} 0 4px, color-mix(in srgb, ${color} 45%, var(--bg-canvas)) 4px 8px)`,
          }}
        />
      )}
      {limit > 0 && (
        <span
          className="absolute -inset-y-[5px] w-0.5 -translate-x-full bg-[var(--text-primary)]"
          style={{ left: at(limit) }}
        />
      )}
      {pace && limit > 0 && (
        <span className="absolute -bottom-[9px] -translate-x-1/2" style={{ left: at(limit * pace.fraction) }}>
          <PaceMark />
        </span>
      )}
    </span>
  );
}

function PaceMark() {
  return (
    <svg aria-hidden="true" width="9" height="7" viewBox="0 0 9 7" className="block fill-[var(--text-secondary)]">
      <path d="M4.5 0L9 7H0Z" />
    </svg>
  );
}

export function BarLegend({ pace }: { pace: MonthPace | null }) {
  return (
    <p data-ref="ORC-03.a" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-[var(--text-secondary)]">
      <span className="inline-flex items-center gap-2">
        <span className="h-3.5 w-0.5 bg-[var(--text-primary)]" aria-hidden="true" />
        limite
      </span>
      {pace && (
        <span className="inline-flex items-center gap-2">
          <PaceMark />
          mês até hoje, dia {pace.day} de {pace.days}
        </span>
      )}
    </p>
  );
}

type Explain = (id: string) => React.ButtonHTMLAttributes<HTMLButtonElement>;

export interface BucketRowProps {
  item: BucketProgressItem;
  /** Animated parts of the scale: `a:` spent or invested, `t:` limit. */
  values: ReadonlyMap<string, number>;
  closed: boolean;
  pace: MonthPace | null;
  masked: boolean;
  dimmed: boolean;
  canDelete: boolean;
  explain: Explain;
  onEdit: (bucket: BudgetBucket) => void;
  onDelete: (id: string) => void;
}

export function BucketRow({
  item,
  values,
  closed,
  pace,
  masked,
  dimmed,
  canDelete,
  explain,
  onEdit,
  onDelete,
}: BucketRowProps) {
  const { bucket } = item;
  const isSpending = bucket.kind === 'EXPENSE';
  const status = getBucketStatus(item, closed);
  return (
    <li
      data-testid={`bucket-card-${bucket.id}`} data-ref="ORC-03.b"
      className={cn('flex items-start gap-1 transition-opacity duration-150 sm:items-center', dimmed && 'opacity-30')}
    >
      <button
        type="button"
        data-testid={`bucket-tx-link-${bucket.id}`}
        aria-label={`${bucket.name}: ${formatBRL(item.actualAmount, { masked })} de ${formatBRL(item.targetAmount, { masked })}, ${status.text}${status.amount === null ? '' : ` ${formatBRL(status.amount, { masked })}`}. Ver lançamentos`}
        className={cn(COLUMNS, 'min-w-0 flex-1 rounded-[8px] py-3.5')}
        {...explain(bucket.id)}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: bucket.color }} />
          <span className="truncate text-base text-[var(--text-primary)]">{bucket.name}</span>
        </span>
        <span className="order-last col-span-2 sm:order-none sm:col-span-1">
          <LimitBar
            value={values.get(`a:${bucket.id}`) ?? 0}
            limit={values.get(`t:${bucket.id}`) ?? 0}
            color={isSpending ? 'var(--semantic-expense)' : 'var(--semantic-invest)'}
            flagExcess={isSpending}
            pace={isSpending ? pace : null}
          />
        </span>
        <RowResult text={status.text} amount={status.amount} strong={status.over} masked={masked} />
      </button>
      <DropdownMenu
        align="right"
        className="mt-2 sm:mt-0"
        trigger={
          <button
            type="button"
            aria-label={`Ações do balde ${bucket.name}`}
            data-testid={`bucket-actions-btn-${bucket.id}`} data-ref="ORC-03.d"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        }
        items={[
          { label: 'Editar balde', onClick: () => onEdit(bucket) },
          {
            label: 'Excluir balde',
            danger: true,
            dividerBefore: true,
            disabled: !canDelete,
            onClick: () => onDelete(bucket.id),
          },
        ]}
      />
    </li>
  );
}

function RowResult({
  text,
  amount,
  strong,
  masked,
}: {
  text: string;
  amount: number | null;
  strong?: boolean;
  masked: boolean;
}) {
  return (
    <span className="whitespace-nowrap text-right text-sm text-[var(--text-secondary)] tabular-nums">
      <span className={cn(strong && 'font-medium text-[var(--semantic-expense)]')}>{text}</span>
      {amount !== null && (
        <span className="ml-1.5 text-lg font-medium tracking-[-0.01em] text-[var(--text-primary)]">
          {formatBRL(amount, { masked })}
        </span>
      )}
    </span>
  );
}

/** Spending that belongs to no bucket: it counts in the total, so it is drawn with the others. */
export function UnassignedRow({
  amount,
  value,
  masked,
  dimmed,
  explain,
}: {
  amount: number;
  value: number;
  masked: boolean;
  dimmed: boolean;
  explain: Explain;
}) {
  return (
    <li className={cn('flex items-center gap-1 pr-10 transition-opacity duration-150', dimmed && 'opacity-30')}>
      <button
        type="button"
        data-testid="budget-unassigned-row" data-ref="ORC-03.c"
        aria-label={`Sem meta: ${formatBRL(amount, { masked })}. Ver lançamentos`}
        className={cn(COLUMNS, 'min-w-0 flex-1 rounded-[8px] py-3.5')}
        {...explain('none')}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="h-2 w-2 shrink-0 rounded-full border border-[var(--text-tertiary)]" />
          <span className="truncate text-base text-[var(--text-secondary)]">Sem meta</span>
        </span>
        <span className="order-last col-span-2 sm:order-none sm:col-span-1">
          <LimitBar value={value} limit={0} color="var(--semantic-expense)" flagExcess={false} pace={null} />
        </span>
        <RowResult text="gastos" amount={amount} masked={masked} />
      </button>
    </li>
  );
}
