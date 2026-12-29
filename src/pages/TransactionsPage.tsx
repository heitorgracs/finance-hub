import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowDown, ArrowRight, ArrowUp, Plus, Trash2, Wand2 } from 'lucide-react';
import type { Transaction, TransactionFlowScope } from '../domain/types';
import {
  classifyMonthTransactions,
  getCofrinhoMovement,
  getCoverSuggestions,
  getCoveredAmounts,
  getPendingTransactions,
  getThirdPartyDeposits,
  getMonthlySummary,
  splitPutAside,
  getMonthTransactions,
  getTransactionEffectiveMonth,
  round2,
} from '../domain/calculations';
import { DEFAULT_FILTERS, getFacets, matchesFilters, type TxFilters } from '../domain/transactionFacets';
import { todayIso } from '../domain/localDate';
import { getMonthName, getMonthTitle } from '../domain/narrative';
import { countSuggested, getTagSuggestions } from '../domain/bankCategories';
import { matchesCode, parseCodeSearch } from '../domain/transactionCodes';
import { getReviewSentence, getTransactionsStory, sumFlows } from '../domain/stories/accounts';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatMonthList } from '../utils/format';
import { Story, type StoryFigure } from '../components/accounts/Story';
import { useInfoTip } from '../components/accounts/useInfoTip';
import { PropagationReviewModal } from '../components/transactions/PropagationReviewModal';
import { getPayee, getRecurringShares } from '../domain/recurrences';
import { DayBars } from '../components/transactions/DayBars';
import { TransactionDetail } from '../components/transactions/TransactionDetail';
import { SplitTransactionModal } from '../components/transactions/SplitTransactionModal';
import { TagSuggestionsModal } from '../components/transactions/TagSuggestionsModal';
import { TransactionFilters } from '../components/transactions/TransactionFilters';
import { TransactionFormModal } from '../components/transactions/TransactionFormModal';
import { TransactionRow } from '../components/transactions/TransactionRow';
import { Checkbox } from '../components/ui/Checkbox';
import { Button } from '../components/ui/DataTableControls';
import { TipContent } from '../components/ui/HoverTip';
import { InlineSelect } from '../components/ui/InlineSelect';
import { SegmentedControl } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';

type Grouping = 'day' | 'tag' | 'place' | 'account';
type SortField = 'date' | 'description' | 'amount';

const STEP = 60;

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** "terça, 22", with the month when more than one can be on screen. */
function getDayLabel(date: string, withMonth: boolean): string {
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const day = Number(date.slice(8, 10));
  return `${weekday}, ${day}${withMonth ? ` de ${getMonthTitle(date.slice(0, 7), todayIso().slice(0, 4))}` : ''}`;
}

export function TransactionsPage() {
  const {
    state,
    selectedMonth,
    privacyMode: masked,
    txFilterPreset,
    clearTxFilterPreset,
    bulkUpdateTransactions,
    bulkDeleteTransactions,
    runRulesBatch,
    pendingMemorySuggestion,
    dismissMemorySuggestion,
  } = useFinance();
  const reduced = useReducedMotion();
  const { info } = useInfoTip();
  const currentYear = todayIso().slice(0, 4);

  const [grouping, setGrouping] = useState<Grouping>('day');
  /** The one in the panel beside the table. */
  const [openId, setOpenId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<TxFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<{ field: SortField; dir: 'asc' | 'desc' }>({ field: 'date', dir: 'desc' });
  const [limit, setLimit] = useState(STEP);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [formTarget, setFormTarget] = useState<Transaction | 'new' | null>(null);
  const [splitting, setSplitting] = useState<Transaction | null>(null);
  const [propagationOpen, setPropagationOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const tagSuggestions = useMemo(() => getTagSuggestions(state), [state]);
  const suggestedCount = countSuggested(tagSuggestions);
  const tableTop = useRef<HTMLDivElement>(null);

  const patchFilters = useCallback(
    (patch: Partial<TxFilters>) => setFilters((prev) => ({ ...prev, ...patch })),
    []
  );

  // Pending confirmations and the items of Home span months, so choosing one leaves them
  const shownMonth = useRef(selectedMonth);
  useEffect(() => {
    if (shownMonth.current === selectedMonth) return;
    shownMonth.current = selectedMonth;
    patchFilters({ needsReview: false, only: null });
    // Changed from the menu, deep in the list: the new month starts at its first row
    const top = tableTop.current;
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [selectedMonth, patchFilters]);

  useEffect(() => {
    if (!txFilterPreset) return;
    const preset = Object.fromEntries(
      Object.entries(txFilterPreset).filter(([key, value]) => key in DEFAULT_FILTERS && value !== undefined)
    ) as Partial<TxFilters>;
    setFilters({ ...DEFAULT_FILTERS, ...preset });
    clearTxFilterPreset();
  }, [txFilterPreset, clearTxFilterPreset]);

  useEffect(() => {
    setLimit(STEP);
    setOpenId(null);
    setSelectedIds(new Set());
  }, [selectedMonth, filters]);

  const bucketMap = useMemo(() => new Map(state.buckets.map((b) => [b.id, b])), [state.buckets]);
  const coverSuggestions = useMemo(() => getCoverSuggestions(state), [state]);
  const pending = useMemo(() => getPendingTransactions(state), [state]);
  const deposits = useMemo(() => getThirdPartyDeposits(state), [state]);

  const covered = useMemo(() => getCoveredAmounts(state), [state]);

  const listed = useMemo(() => {
    if (!filters.only) return null;
    const ids = new Set(filters.only.ids);
    return state.transactions.filter((tx) => ids.has(tx.id));
  }, [state.transactions, filters.only]);
  /** A code typed in the search finds its transaction in any month. */
  const coded = useMemo(() => {
    const code = parseCodeSearch(filters.search);
    const found = code ? state.transactions.filter((tx) => matchesCode(tx, code)) : [];
    return found.length > 0 ? found : null;
  }, [state.transactions, filters.search]);
  /** Rows that may be of other months; null while the list is the month's. */
  const across = coded ?? (filters.needsReview ? pending : listed);

  const candidates = useMemo(
    () =>
      across ??
      getMonthTransactions(state, selectedMonth, {
        // Choosing transfers has to show them
        includeInternal: filters.includeInternal || filters.type === 'TRANSFER',
        includeHidden: filters.includeHidden,
      }),
    [state, selectedMonth, across, filters.includeInternal, filters.includeHidden, filters.type]
  );

  // Same classification as Home. Home also adds the cofrinhos, which are not rows here.
  const flowById = useMemo(() => {
    const mode = state.preferences.creditCardReferenceMode;
    const months = across
      ? [...new Set(across.map((tx) => getTransactionEffectiveMonth(tx, mode)))]
      : [selectedMonth];
    const known = new Map(
      months.flatMap((month) => classifyMonthTransactions(state, month)).map((item) => [item.tx.id, item])
    );
    // Money put in a cofrinho or taken out is no income nor spending, but here it is the subject
    if (filters.only?.put) {
      for (const tx of across ?? []) {
        const movement = known.has(tx.id) ? null : getCofrinhoMovement(tx);
        if (!movement) continue;
        const kind = movement.flow > 0 ? 'APORTE' : 'RESGATE';
        known.set(tx.id, { tx, kind, amount: Math.abs(movement.flow), bucketId: null, tagIds: tx.tagIds });
      }
    }
    return known;
  }, [state, selectedMonth, across, filters.only]);

  const context = useMemo(
    () => ({ kindOf: (tx: Transaction) => flowById.get(tx.id)?.kind, isCode: coded !== null }),
    [flowById, coded]
  );
  const filtered = useMemo(
    () => candidates.filter((tx) => matchesFilters(tx, filters, context)),
    [candidates, filters, context]
  );
  const facets = useMemo(() => getFacets(candidates, filters, context), [candidates, filters, context]);
  const extras = useMemo(() => {
    const all = getMonthTransactions(state, selectedMonth, { includeInternal: true, includeHidden: true });
    return {
      review: pending.length,
      internal: all.filter((tx) => tx.isInternalTransfer).length,
      hidden: all.filter((tx) => tx.isHiddenFromReports).length,
    };
  }, [state, selectedMonth, pending]);

  const flowsOf = useCallback(
    (list: Transaction[]) => sumFlows(list.flatMap((tx) => flowById.get(tx.id) ?? [])),
    [flowById]
  );
  const totals = useMemo(() => flowsOf(filtered), [filtered, flowsOf]);

  const sorted = useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.field === 'date') return (a.date.localeCompare(b.date) || a.id.localeCompare(b.id)) * dir;
      if (sort.field === 'description') return a.description.localeCompare(b.description, 'pt-BR') * dir;
      return (a.amount - b.amount) * dir;
    });
  }, [filtered, sort]);

  /** Every group of the list, whole: the totals do not depend on how much of it is on screen. */
  const allGroups = useMemo(() => {
    const isByDay = grouping === 'day';
    if (isByDay && sort.field !== 'date') return [{ key: 'all', label: '', list: sorted, totals: null, date: '' }];
    const names = new Map(state.tags.map((tag) => [tag.id, tag.name]));
    const accounts = new Map(state.accounts.map((a) => [a.id, a.name]));
    const keyOf = (tx: Transaction): [string, string] => {
      if (isByDay) return [tx.date, ''];
      if (grouping === 'tag') return [names.has(tx.tagIds[0]) ? tx.tagIds[0] : '', names.get(tx.tagIds[0]) ?? 'Sem tag'];
      if (grouping === 'account') return [tx.accountId, accounts.get(tx.accountId) ?? 'Conta'];
      const { key, name } = getPayee(tx);
      return [`${tx.type === 'INCOME' ? 'in' : 'out'}|${key || tx.description}`, name || tx.description];
    };
    const byKey = new Map<string, { label: string; list: Transaction[] }>();
    for (const tx of sorted) {
      const [key, label] = keyOf(tx);
      const group = byKey.get(key);
      if (group) group.list.push(tx);
      else byKey.set(key, { label, list: [tx] });
    }
    const groups = [...byKey].map(([key, { label, list }]) => ({ key, label, list, totals: flowsOf(list), date: isByDay ? key : '' }));
    const size = (g: (typeof groups)[number]) => Math.abs(g.totals.result - g.totals.invested);
    return isByDay ? groups : groups.sort((a, b) => size(b) - size(a) || b.list.length - a.list.length);
  }, [sorted, sort.field, grouping, state.tags, state.accounts, flowsOf]);
  const groups = useMemo(() => {
    let room = limit;
    return allGroups.flatMap((g) => {
      const rows = g.list.slice(0, Math.max(0, room));
      room -= rows.length;
      return rows.length > 0 ? [{ ...g, rows }] : [];
    });
  }, [allGroups, limit]);
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const opened = openId ? rows.find((tx) => tx.id === openId) : undefined;
  const untagged = facets.tagId.get('UNTAGGED')?.length ?? 0;

  /** The spending of each day of the month, whatever day is chosen. */
  const days = useMemo(() => {
    if (across) return null;
    const recurring = getRecurringShares(state, [selectedMonth]);
    const [year, month] = selectedMonth.split('-').map(Number);
    const list = Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, i) => ({ date: `${selectedMonth}-${String(i + 1).padStart(2, '0')}`, spent: 0, count: 0 }));
    for (const tx of candidates) {
      if (!tx.date.startsWith(selectedMonth) || !matchesFilters(tx, { ...filters, date: '' }, context)) continue;
      const day = list[Number(tx.date.slice(8, 10)) - 1];
      const flow = flowById.get(tx.id);
      day.count += 1;
      if (flow?.kind === 'EXPENSE' && !recurring?.has(tx.id)) day.spent = round2(day.spent + flow.amount);
    }
    return list;
  }, [state, across, candidates, filters, context, flowById, selectedMonth]);

  const table = useRef<HTMLTableElement>(null);
  const names = () => [...(table.current?.querySelectorAll<HTMLButtonElement>('[data-testid="tx-origin"]') ?? [])];
  const close = () => {
    const at = rows.findIndex((tx) => tx.id === openId);
    setOpenId(null);
    names()[at]?.focus();
  };
  /** On the name of a row: the arrows change the row and space marks it. */
  const onKeys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && openId) return close();
    const list = names();
    const at = list.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    if (e.key === ' ') toggleIds([rows[at].id], !selectedIds.has(rows[at].id));
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = at + (e.key === 'ArrowDown' ? 1 : -1);
      if (!list[next]) return;
      list[next].focus();
      list[next].scrollIntoView({ block: 'nearest' });
      if (openId) setOpenId(rows[next].id);
    } else return;
    e.preventDefault();
  };

  const { includeInternal: _i, includeHidden: _h, ...narrowing } = filters;
  const isFiltered = (Object.keys(narrowing) as (keyof typeof narrowing)[]).some(
    (key) => filters[key] !== DEFAULT_FILTERS[key]
  );
  // Only while the whole item is on screen: searching in it breaks the sum
  const put = filters.only?.put;
  const sumKind = (kind: 'APORTE' | 'RESGATE') =>
    round2(filtered.reduce((sum, tx) => sum + (flowById.get(tx.id)?.kind === kind ? flowById.get(tx.id)!.amount : 0), 0));
  const story = getTransactionsStory({
    put:
      put && listed && !coded && filtered.length === listed.length
        ? { kind: put.kind, more: sumKind('APORTE'), less: sumKind('RESGATE'), yielded: put.yielded }
        : undefined,
    count: filtered.length,
    totals,
    month: filters.needsReview || across?.some((tx) => !tx.date.startsWith(selectedMonth)) ? null : selectedMonth,
    filtered: isFiltered,
    currentYear,
  });

  // What Home adds to these totals
  const homeOnly = useMemo(() => {
    const summary = getMonthlySummary(state, selectedMonth);
    return [
      { label: 'Rendimento dos cofrinhos, estimado', amount: summary.cofrinhosYieldIncome },
      { label: 'Guardado em cofrinhos', amount: splitPutAside(summary).saved },
    ].filter((row) => row.amount !== 0);
  }, [state, selectedMonth]);

  const scopeFigure = (scope: Exclude<TransactionFlowScope, 'ALL'>, color: string): StoryFigure => {
    const active = filters.flowScope === scope;
    return { color, active, onClick: () => patchFilters({ flowScope: active ? 'ALL' : scope }) };
  };
  const figures: Partial<Record<string, StoryFigure>> = {
    income: scopeFigure('INCOME', 'var(--semantic-income)'),
    spent: scopeFigure('EXPENSE', 'var(--semantic-expense)'),
    invested: scopeFigure('INVESTMENTS', 'var(--semantic-invest)'),
    result: {
      color: 'var(--flow-other)',
      tip: (
        <>
          <TipContent
            masked={masked}
            title="Entradas menos saídas"
            rows={[
              { label: 'Entrou', amount: totals.income },
              { label: 'Saiu', amount: -totals.spent },
              { label: 'Diferença', amount: totals.result, total: true },
            ]}
          />
          {homeOnly.length > 0 && !isFiltered && (
            <div className="mt-3">
              <TipContent masked={masked} title="O Mês também conta" rows={homeOnly} />
            </div>
          )}
        </>
      ),
    },
  };

  // Income has no bucket
  const selectedExits = state.transactions.flatMap((tx) =>
    selectedIds.has(tx.id) && tx.type !== 'INCOME' ? [tx.id] : []
  );
  const allSelected = rows.length > 0 && rows.every((tx) => selectedIds.has(tx.id));
  const toggleIds = (ids: string[], on: boolean) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const sortButton = (field: SortField, label: string) => {
    const on = sort.field === field;
    const Icon = sort.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() =>
          setSort(
            on
              ? { field, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
              : { field, dir: field === 'description' ? 'asc' : 'desc' }
          )
        }
        className={cn(
          'inline-flex items-center gap-1 rounded-[4px] hover:text-[var(--text-primary)]',
          on && 'font-medium text-[var(--text-primary)]'
        )}
      >
        {label}
        {on && <Icon className="h-3 w-3" />}
      </button>
    );
  };

  const reviewing = filters.needsReview;

  return (
    <div>
      <PageHeader
        title="Transações"
        code="TRA"
        headline={<Story headline masked={masked} parts={story.headline} />}
        detail={story.detail.length > 0 && <Story masked={masked} parts={story.detail} figures={figures} />}
        aside={
          <Button variant="primary" data-testid="add-tx-btn" data-ref="TRA-03" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setFormTarget('new')}>
            Novo lançamento
          </Button>
        }
      />

        <div className="mt-5">
          {(pending.length > 0 || reviewing) && (
            <button
              type="button"
              data-testid="tx-review-line" data-ref="TRA-05"
              aria-pressed={reviewing}
              onClick={() => setFilters(reviewing ? DEFAULT_FILTERS : { ...DEFAULT_FILTERS, needsReview: true })}
              className="group mb-5 flex w-full items-center gap-3 border-y border-[var(--border-subtle)] py-2 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[var(--semantic-warning)]" />
              <span className="font-medium">
                {pending.length > 0 ? getReviewSentence(pending.length) : 'Nada mais espera a sua confirmação'}
              </span>
              <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                {reviewing ? `Voltar a ${getMonthName(selectedMonth)}` : 'Ver'}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          )}

          {suggestedCount > 0 && !reviewing && (
            <button
              type="button"
              data-testid="tx-suggestions-line" data-ref="TRA-18"
              onClick={() => setSuggestionsOpen(true)}
              className="group mb-5 flex w-full items-center gap-3 border-y border-[var(--border-subtle)] py-2 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[var(--semantic-expense)]" />
              <span className="font-medium">
                {suggestedCount === 1
                  ? '1 gasto sem tag tem a categoria do banco'
                  : `${suggestedCount} gastos sem tag têm a categoria do banco`}
              </span>
              <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                Ver tags sugeridas
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          )}

          <AnimatePresence>
            {pendingMemorySuggestion && (
              <motion.div
                initial={reduced ? { opacity: 1 } : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
                data-testid="merchant-memory-banner" data-ref="TRA-06"
                className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-[var(--bg-elevated)] px-4 py-[7px] text-sm"
              >
                <span>
                  {pendingMemorySuggestion.siblingCount === 1
                    ? 'Há 1 lançamento parecido com '
                    : `Há ${pendingMemorySuggestion.siblingCount} lançamentos parecidos com `}
                  <strong className="font-medium">{pendingMemorySuggestion.label}</strong>
                  {pendingMemorySuggestion.months.length > 0 &&
                    ` ${pendingMemorySuggestion.months.length > 3 ? 'de' : 'em'} ${formatMonthList(pendingMemorySuggestion.months)}`}
                  .
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setPropagationOpen(true)}
                    data-testid="open-propagation-review-btn"
                  >
                    Classificar igual ({pendingMemorySuggestion.siblingCount})
                  </Button>
                  <Button variant="ghost" size="sm" onClick={dismissMemorySuggestion}>
                    Ignorar
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {days && days.some((d) => d.count > 0) && <DayBars days={days} chosen={filters.date} onPick={(date) => patchFilters({ date })} />}

          <div ref={tableTop} data-ref="TRA-07" className="scroll-mt-28">
            <TransactionFilters
              filters={filters}
              onChange={patchFilters}
              onClear={() => setFilters(DEFAULT_FILTERS)}
              open={filtersOpen}
              onToggleOpen={() => setFiltersOpen((prev) => !prev)}
              facets={facets}
              count={filtered.length}
              extras={extras}
              sumOf={flowsOf}
            >
              <Button
                variant="ghost"
                size="sm"
                data-testid="apply-rules-btn" data-ref="TRA-07.c"
                title="Classifica os lançamentos com as regras de Configurações"
                leftIcon={<Wand2 className="h-3.5 w-3.5" />}
                onClick={() => runRulesBatch()}
                className="h-9"
              >
                Aplicar regras
              </Button>
            </TransactionFilters>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span id="tx-group" className="text-[13px] text-[var(--text-secondary)]">Agrupar por</span>
            <SegmentedControl<Grouping>
              data-ref="TRA-07.g"
              layoutId="tx-group"
              size="sm"
              value={grouping}
              onChange={(next) => {
                setGrouping(next);
                setLimit(STEP);
              }}
              options={[
                { value: 'day', label: 'Dia' },
                { value: 'tag', label: 'Tag' },
                { value: 'place', label: 'Lugar' },
                { value: 'account', label: 'Conta' },
              ]}
            />
            {(untagged > 0 || filters.tagId === 'UNTAGGED') && (
              <button
                type="button"
                data-ref="TRA-07.h"
                data-testid="tx-untagged"
                aria-pressed={filters.tagId === 'UNTAGGED'}
                onClick={() => patchFilters({ tagId: filters.tagId === 'UNTAGGED' ? 'ALL' : 'UNTAGGED' })}
                className={cn(
                  'ml-auto h-9 rounded-full border px-4 text-sm font-medium transition-colors',
                  filters.tagId === 'UNTAGGED' ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-text)]' : 'border-[var(--border-strong)] hover:border-[var(--text-primary)]'
                )}
              >
                {untagged} sem tag
              </button>
            )}
          </div>

          {rows.length === 0 ? (
            <div data-ref="TRA-16" className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--border-subtle)] py-5 text-sm text-[var(--text-secondary)]">
              {isFiltered ? (
                <>
                  Nada para mostrar aqui.
                  <Button size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
                    Ver o mês inteiro
                  </Button>
                </>
              ) : (
                'Troque o mês ou registre um lançamento manual.'
              )}
            </div>
          ) : (
            <div className={cn('mt-3 grid gap-x-10', opened ? 'grid-cols-[minmax(0,1fr)_320px]' : 'grid-cols-[minmax(0,1fr)]')}>
            <table ref={table} data-ref="TRA-08" onKeyDown={onKeys} className="w-full table-fixed border-separate border-spacing-0 self-start text-left">
              <thead>
                <tr className="h-10 text-[13px] [&>th]:border-b [&>th]:border-[var(--border-strong)] text-[var(--text-secondary)]">
                  <th className="w-9 pl-2 font-normal">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={selectedIds.size > 0 && !allSelected}
                      onChange={() => toggleIds(rows.map((tx) => tx.id), !allSelected)}
                      ariaLabel="Selecionar todas as linhas mostradas"
                      className="flex"
                    />
                  </th>
                  <th className="font-normal">
                    <span className="inline-flex gap-4">
                      {sortButton('date', 'Data')}
                      {sortButton('description', 'Descrição')}
                    </span>
                  </th>
                  <th className={cn('font-normal', opened ? 'w-[170px]' : 'w-[230px]')}>Tag</th>
                  <th className={cn('font-normal', opened ? 'w-[120px]' : 'w-[210px]')}>Conta</th>
                  <th className="w-[132px] text-right font-normal">{sortButton('amount', 'Valor')}</th>
                  <th className="w-11">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              {groups.map((group) => {
                const net = group.totals && round2(group.totals.result - group.totals.invested);
                return (
                  <tbody key={group.key}>
                    {group.totals && !(grouping === 'place' && group.list.length === 1) && (
                      <tr data-ref="TRA-08.a" data-testid="tx-group-row" className="text-[13px] text-[var(--text-secondary)]">
                        <th scope="rowgroup" colSpan={4} className="sticky top-[68px] z-10 bg-[var(--bg-canvas)] pb-2 pl-2 pt-5 font-normal">
                          <span className="font-medium text-[var(--text-primary)]">
                            {group.date ? getDayLabel(group.date, reviewing || !group.date.startsWith(selectedMonth)) : group.label}
                          </span>
                          {group.list.length > 1 && <span className="ml-3">{group.list.length} lançamentos</span>}
                        </th>
                        <td className="sticky top-[68px] z-10 whitespace-nowrap bg-[var(--bg-canvas)] pb-2 pt-5 text-right tabular-nums">
                          {net !== null && group.totals.counted > 1 && (
                            <button
                              type="button"
                              className="rounded-[4px] hover:text-[var(--text-primary)]"
                              aria-label={`Total${group.date ? ' do dia' : ` de ${group.label}`}: ${formatBRL(net, { decimals: 2, masked, showSign: true })}`}
                              {...info(
                                <TipContent
                                  masked={masked}
                                  title={group.date ? 'Total do dia' : group.label}
                                  rows={[
                                    ...(group.totals.income ? [{ label: 'Entrou', amount: group.totals.income }] : []),
                                    ...(group.totals.spent ? [{ label: 'Saiu', amount: -group.totals.spent }] : []),
                                    ...(group.totals.invested
                                      ? [{ label: put?.kind === 'SAVED' ? 'Guardado' : 'Investido', amount: -group.totals.invested }]
                                      : []),
                                    ...([group.totals.income, group.totals.spent, group.totals.invested].filter(Boolean).length > 1
                                      ? [{ label: 'Total', amount: net, total: true }]
                                      : []),
                                  ]}
                                />
                              )}
                            >
                              {formatBRL(net, { decimals: 2, masked, showSign: true })}
                            </button>
                          )}
                        </td>
                        <td className="sticky top-[68px] z-10 bg-[var(--bg-canvas)]" />
                      </tr>
                    )}
                    {group.rows.map((tx) => (
                      <TransactionRow
                        key={tx.id}
                        tx={tx}
                        bucketMap={bucketMap}
                        showDate={!group.date}
                        showAccount={grouping !== 'account'}
                        open={openId === tx.id}
                        onOpen={() => setOpenId(openId === tx.id ? null : tx.id)}
                        coverSuggestion={coverSuggestions.get(tx.id)}
                        reservedFor={deposits.get(tx.id)}
                        covered={covered.get(tx.id) ?? 0}
                        selected={selectedIds.has(tx.id)}
                        onToggleSelected={() => toggleIds([tx.id], !selectedIds.has(tx.id))}
                        onEdit={() => setFormTarget(tx)}
                        onSplit={() => setSplitting(tx)}
                      />
                    ))}
                  </tbody>
                );
              })}
            </table>
            {opened && <TransactionDetail tx={opened} onClose={close} onEdit={() => setFormTarget(opened)} onSplit={() => setSplitting(opened)} />}
            </div>
          )}

          {rows.length < sorted.length && (
            <div data-ref="TRA-22" className="mt-6 flex items-center justify-center gap-4 text-[13px] text-[var(--text-secondary)]">
              <span className="tabular-nums">{rows.length} de {sorted.length}</span>
              <Button size="sm" data-testid="tx-more" onClick={() => setLimit(limit + STEP)}>Mostrar mais</Button>
            </div>
          )}

          <AnimatePresence>
            {selectedIds.size > 0 && (
              <motion.div
                initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
                data-ref="TRA-10"
                className="sticky bottom-4 z-20 mx-auto mt-6 flex w-fit max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-[16px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 shadow-[var(--shadow-popover)]"
              >
                <span className="text-sm font-medium tabular-nums">
                  {selectedIds.size} {selectedIds.size === 1 ? 'selecionado' : 'selecionados'}
                </span>
                {selectedExits.length > 0 && (
                <InlineSelect
                  ariaLabel="Atribuir meta em lote"
                  value=""
                  onChange={(val) => {
                    if (!val) return;
                    bulkUpdateTransactions(selectedExits, { bucketId: val === '__none__' ? null : val });
                    setSelectedIds(new Set());
                  }}
                  className="h-8 min-w-[150px] rounded-full bg-transparent px-3"
                  options={[
                    { value: '', label: 'Atribuir meta', muted: true },
                    { value: '__none__', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
                    ...state.buckets.map((b) => ({ value: b.id, label: b.name, color: b.color })),
                  ]}
                />
                )}
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    bulkDeleteTransactions([...selectedIds]);
                    setSelectedIds(new Set());
                  }}
                >
                  Excluir
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
                  Cancelar
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

      <TransactionFormModal target={formTarget} onClose={() => setFormTarget(null)} />
      <SplitTransactionModal transaction={splitting} onClose={() => setSplitting(null)} />
      <TagSuggestionsModal
        open={suggestionsOpen}
        onClose={() => setSuggestionsOpen(false)}
        suggestions={tagSuggestions}
      />
      <PropagationReviewModal
        open={propagationOpen}
        onClose={() => setPropagationOpen(false)}
        suggestion={pendingMemorySuggestion}
      />
    </div>
  );
}
