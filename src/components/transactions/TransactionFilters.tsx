import React, { useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  CircleDashed,
  CircleHelp,
  EyeOff,
  Landmark,
  Layers,
  ListFilter,
  Search,
  SlidersHorizontal,
  Tag,
  Target,
  X,
  type LucideIcon,
} from 'lucide-react';
import { getBucketsFor, getDirection, getTagsFor, type Direction } from '../../domain/classification';
import type { FacetId, Facets, TxFilters } from '../../domain/transactionFacets';
import type { Transaction, TransactionFlowScope, TransactionType } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatDateBR } from '../../utils/format';
import { getAccountName } from '../ui/accountName';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { InstitutionBadge } from '../ui/InstitutionBadge';
import { EASE_OUT_EXPO, SegmentedControl } from '../ui/MotionPrimitives';

/** Direction the filters already settle; null while both are on the list. */
function getFilterDirection({ type, flowScope }: Pick<TxFilters, 'type' | 'flowScope'>): Direction | null {
  if (type !== 'ALL') return getDirection(type);
  if (flowScope === 'ALL') return null;
  return flowScope === 'INCOME' ? 'INCOME' : 'EXPENSE';
}

const SCOPE_LABELS: Record<Exclude<TransactionFlowScope, 'ALL'>, string> = {
  INCOME: 'Só receitas',
  EXPENSE: 'Só despesas',
  INVESTMENTS: 'Só investimentos',
};
const TYPES: { value: TxFilters['type']; label: string; icon: LucideIcon; color?: string }[] = [
  { value: 'ALL', label: 'Tudo', icon: Layers },
  { value: 'INCOME', label: 'Entradas', icon: ArrowDownLeft, color: 'var(--semantic-income)' },
  { value: 'EXPENSE', label: 'Saídas', icon: ArrowUpRight, color: 'var(--semantic-expense)' },
  { value: 'TRANSFER', label: 'Transferências', icon: ArrowLeftRight },
];

interface Option {
  value: string;
  label: string;
  mark: React.ReactNode;
}

const countText = (count: number) => (count === 1 ? '1 lançamento' : `${count} lançamentos`);
const dot = (color: string) => (
  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
);
const icon = (Icon: LucideIcon) => <Icon aria-hidden="true" className="h-4 w-4 text-[var(--text-tertiary)]" />;

export interface TransactionFiltersProps {
  filters: TxFilters;
  onChange: (patch: Partial<TxFilters>) => void;
  onClear: () => void;
  open: boolean;
  onToggleOpen: () => void;
  facets: Facets;
  /** How many the list has now. */
  count: number;
  /** Waiting for an answer in any month, and left out of the month unless asked for. */
  extras: { review: number; internal: number; hidden: number };
  sumOf: (list: Transaction[]) => { income: number; spent: number };
  /** Actions at the end of the line. */
  children?: React.ReactNode;
}

export function TransactionFilters({
  filters,
  onChange,
  onClear,
  open,
  onToggleOpen,
  facets,
  count,
  extras,
  sumOf,
  children,
}: TransactionFiltersProps) {
  const { state, privacyMode: masked } = useFinance();
  const { bind, hide } = useHoverTip();
  const reduced = useReducedMotion();
  const direction = getFilterDirection(filters);
  const buckets = getBucketsFor(state.buckets, direction);
  const tags = getTagsFor(state.tags, direction, [filters.tagId]);

  /** A bucket or tag of the other direction would leave the list empty without saying why. */
  const pickType = (type: TxFilters['type']) => {
    const next = getFilterDirection({ ...filters, type });
    const hasBucket = getBucketsFor(state.buckets, next).length > 0;
    const hasTag = filters.tagId === 'UNTAGGED' || getTagsFor(state.tags, next).some((t) => t.id === filters.tagId);
    onChange({ type, ...(hasBucket ? {} : { bucketId: 'ALL' }), ...(hasTag ? {} : { tagId: 'ALL' }) });
  };

  const accountName = (id: string) => {
    const account = state.accounts.find((a) => a.id === id);
    return account ? getAccountName(state.accounts, account) : id;
  };

  const chips = useMemo(() => {
    const list: { key: string; label: string; clear: Partial<TxFilters>; mark: React.ReactNode }[] = [];
    const add = (on: boolean, key: string, label: () => string, clear: Partial<TxFilters>, mark: () => React.ReactNode) => {
      if (on) list.push({ key, label: label(), clear, mark: mark() });
    };
    const bucket = state.buckets.find((b) => b.id === filters.bucketId);
    const tag = state.tags.find((t) => t.id === filters.tagId);
    add(filters.flowScope !== 'ALL', 'flowScope', () => SCOPE_LABELS[filters.flowScope as keyof typeof SCOPE_LABELS], { flowScope: 'ALL' }, () => icon(ListFilter));
    add(filters.only !== null, 'only', () => filters.only!.label, { only: null }, () => icon(ListFilter));
    add(filters.date !== '', 'date', () => formatDateBR(filters.date), { date: '' }, () => icon(CalendarDays));
    add(filters.accountId !== 'ALL', 'account', () => accountName(filters.accountId), { accountId: 'ALL' }, () => icon(Landmark));
    add(filters.bucketId !== 'ALL', 'bucket', () => bucket?.name ?? 'Sem meta', { bucketId: 'ALL' }, () => (bucket ? dot(bucket.color) : icon(CircleDashed)));
    add(filters.tagId !== 'ALL', 'tag', () => tag?.name ?? 'Sem tag', { tagId: 'ALL' }, () => (tag ? dot(tag.color) : icon(CircleDashed)));
    add(filters.needsReview, 'review', () => 'A confirmar', { needsReview: false }, () => icon(CircleHelp));
    add(filters.includeInternal, 'internal', () => 'Com transferências internas', { includeInternal: false }, () => icon(ArrowLeftRight));
    add(filters.includeHidden, 'hidden', () => 'Com ocultas', { includeHidden: false }, () => icon(EyeOff));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, state.accounts, state.buckets, state.tags]);
  const isOn = chips.length > 0 || filters.type !== 'ALL' || filters.search !== '';

  const row = (props: {
    id: string;
    label: string;
    mark: React.ReactNode;
    on: boolean;
    /** Null for a choice that has nothing to count. */
    count: number;
    share: number;
    tip?: React.ReactNode;
    testId?: string;
    onClick: () => void;
  }) => {
    const empty = props.count === 0 && !props.on;
    return (
      <li key={props.id}>
        <button
          type="button"
          data-testid={props.testId}
          aria-pressed={props.on}
          aria-label={`${props.label}, ${countText(props.count)}`}
          disabled={empty}
          {...(props.tip && !empty ? bind(props.tip) : {})}
          onClick={() => {
            hide();
            props.onClick();
          }}
          className={cn(
            'group relative flex h-9 w-full items-center gap-2.5 overflow-hidden rounded-[8px] px-2 text-left text-sm transition-colors',
            props.on
              ? 'bg-[var(--accent)] font-medium text-[var(--accent-text)]'
              : empty
                ? 'text-[var(--text-tertiary)] opacity-50'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          )}
        >
          {!props.on && (
            <span
              aria-hidden="true"
              className="fh-grow absolute inset-y-[3px] left-0 rounded-[6px] bg-[var(--bg-elevated)] opacity-60 group-hover:opacity-100"
              style={{ width: `${props.share * 100}%` }}
            />
          )}
          <span className="relative inline-flex w-6 shrink-0 justify-center">
            {props.on ? <Check aria-hidden="true" className="h-4 w-4" /> : props.mark}
          </span>
          <span className="relative min-w-0 flex-1 truncate">{props.label}</span>
          <span className="relative shrink-0 text-xs tabular-nums">{props.count}</span>
        </button>
      </li>
    );
  };

  /** One filter as a list: how much of the month each choice holds, the largest first. */
  const column = (id: Exclude<FacetId, 'type'>, title: string, Icon: LucideIcon, options: Option[]) => {
    const lists = facets[id];
    const most = Math.max(1, ...options.map((option) => lists.get(option.value)?.length ?? 0));
    const ordered = [...options].sort((a, b) => (lists.get(b.value)?.length ?? 0) - (lists.get(a.value)?.length ?? 0));
    return (
      <section aria-label={`Filtrar por ${title.toLowerCase()}`} className="min-w-0">
        <h3 className="mb-2 flex items-center gap-2 px-2 text-xs text-[var(--text-secondary)]">
          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          {title}
        </h3>
        <ul className="max-h-[234px] overflow-y-auto pr-1">
          {ordered.map(({ value, label, mark }) => {
            const list = lists.get(value) ?? [];
            const on = filters[id] === value;
            const { income, spent } = sumOf(list);
            return row({
              id: value,
              label,
              mark,
              on,
              count: list.length,
              share: list.length / most,
              tip: (
                <TipContent
                  masked={masked}
                  title={label}
                  facts={[countText(list.length)]}
                  rows={[
                    ...(income !== 0 ? [{ label: 'Entrou', amount: income }] : []),
                    ...(spent !== 0 ? [{ label: 'Saiu', amount: -spent }] : []),
                  ]}
                  action={on ? 'Clique para tirar o filtro.' : 'Clique para ver só estes.'}
                />
              ),
              onClick: () => onChange({ [id]: on ? 'ALL' : value }),
            });
          })}
        </ul>
      </section>
    );
  };

  return (
    <div
      className={cn(
        'rounded-[16px] border bg-[var(--bg-subtle)] transition-colors',
        open || isOn ? 'border-[var(--border-strong)]' : 'border-[var(--border-default)]'
      )}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) onToggleOpen();
      }}
    >
      <div className="flex flex-wrap items-center gap-3 p-3">
        <div className="relative w-64" data-ref="TRA-07.a">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ search: e.target.value })}
            placeholder="Buscar nome ou código"
            aria-label="Buscar por descrição ou código"
            data-testid="tx-search-input"
            className="fh-input h-10 w-full !rounded-[10px] !bg-[var(--bg-canvas)] pl-10 pr-9 text-sm"
          />
          {filters.search && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => onChange({ search: '' })}
              className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <SegmentedControl<TxFilters['type']>
          data-ref="TRA-07.e"
          layoutId="tx-type-filter"
          value={filters.type}
          onChange={pickType}
          className="!bg-[var(--bg-canvas)]"
          options={TYPES.map(({ value, label, icon: Icon, color }) => ({
            value,
            label,
            icon: <Icon aria-hidden="true" className="h-4 w-4" style={color ? { color } : undefined} />,
          }))}
        />

        <button
          type="button"
          data-testid="tx-filters-toggle" data-ref="TRA-07.b"
          aria-expanded={open}
          onClick={onToggleOpen}
          className={cn(
            'inline-flex h-10 items-center gap-2 rounded-[10px] border px-3.5 text-sm font-medium transition-colors',
            open
              ? 'border-[var(--accent)] text-[var(--text-primary)]'
              : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]'
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
          Filtros
          {chips.length > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-xs tabular-nums text-[var(--accent-text)]">
              {chips.length}
            </span>
          )}
          <ChevronDown aria-hidden="true" className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
        {children && <div className="ml-auto flex items-center">{children}</div>}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="panel"
            initial={reduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT_EXPO }}
            className="overflow-hidden"
          >
            <div
              data-ref="TRA-07.d"
              data-testid="tx-filters-panel"
              className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-[var(--border-subtle)] px-3 pb-4 pt-4 lg:grid-cols-4"
            >
              {column(
                'accountId',
                'Conta',
                Landmark,
                state.accounts.map((account) => ({
                  value: account.id,
                  label: getAccountName(state.accounts, account),
                  mark: (
                    <InstitutionBadge name={account.institutionName} accountName={account.name} accountType={account.type} size="xs" />
                  ),
                }))
              )}
              {buckets.length > 0 &&
                column('bucketId', 'Meta', Target, [
                  { value: 'UNCATEGORIZED', label: 'Sem meta', mark: icon(CircleDashed) },
                  ...buckets.map((b) => ({ value: b.id, label: b.name, mark: dot(b.color) })),
                ])}
              {column('tagId', 'Tag', Tag, [
                { value: 'UNTAGGED', label: 'Sem tag', mark: icon(CircleDashed) },
                ...tags.map((t) => ({ value: t.id, label: t.name, mark: dot(t.color) })),
              ])}
              <section aria-label="Outros filtros" className="min-w-0">
                <h3 className="mb-2 flex items-center gap-2 px-2 text-xs text-[var(--text-secondary)]">
                  <Layers aria-hidden="true" className="h-3.5 w-3.5" />
                  Mostrar também
                </h3>
                <ul>
                  {row({
                    id: 'internal',
                    label: 'Transferências internas',
                    mark: icon(ArrowLeftRight),
                    on: filters.includeInternal,
                    count: extras.internal,
                    share: 0,
                    onClick: () => onChange({ includeInternal: !filters.includeInternal }),
                  })}
                  {row({
                    id: 'hidden',
                    label: 'Ocultas',
                    mark: icon(EyeOff),
                    on: filters.includeHidden,
                    count: extras.hidden,
                    share: 0,
                    onClick: () => onChange({ includeHidden: !filters.includeHidden }),
                  })}
                </ul>
                <h3 className="mb-2 mt-4 flex items-center gap-2 px-2 text-xs text-[var(--text-secondary)]">
                  <CircleHelp aria-hidden="true" className="h-3.5 w-3.5" />
                  De qualquer mês
                </h3>
                <ul>
                  {row({
                    id: 'review',
                    testId: 'tx-filter-review',
                    label: 'A confirmar',
                    mark: icon(CircleHelp),
                    on: filters.needsReview,
                    count: extras.review,
                    share: 0,
                    onClick: () => onChange({ needsReview: !filters.needsReview }),
                  })}
                </ul>
              </section>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {isOn && (
        <div data-ref="TRA-07.f" className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] px-3 py-2.5">
          <AnimatePresence initial={false} mode="popLayout">
            {chips.map((chip) => (
              <motion.span
                key={chip.key}
                layout={!reduced}
                initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT_EXPO }}
                data-testid={`active-filter-chip-${chip.key}`}
                className="inline-flex h-8 items-center gap-2 rounded-full bg-[var(--bg-elevated)] pl-3 pr-1 text-xs font-medium"
              >
                {chip.mark}
                <span className="max-w-[260px] truncate">{chip.label}</span>
                <button
                  type="button"
                  onClick={() => onChange(chip.clear)}
                  aria-label={`Remover filtro ${chip.label}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-text)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
          <span className="ml-auto text-xs tabular-nums text-[var(--text-secondary)]">{countText(count)}</span>
          <button
            type="button"
            onClick={onClear}
            className="h-8 px-2 text-xs text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
          >
            Limpar tudo
          </button>
        </div>
      )}
    </div>
  );
}
