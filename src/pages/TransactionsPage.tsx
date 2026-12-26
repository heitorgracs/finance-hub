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
  getMonthTransactions,
  getTransactionEffectiveMonth,
  round2,
  type CashFlowKind,
} from '../domain/calculations';
import { DEFAULT_FILTERS, getFacets, matchesFilters, type TxFilters } from '../domain/transactionFacets';
import { todayIso } from '../domain/localDate';
import { getMonthName, getMonthTitle } from '../domain/narrative';
import { countSuggested, getTagSuggestions } from '../domain/bankCategories';
import { matchesCode, parseCodeSearch } from '../domain/transactionCodes';
import { getReviewSentence, getTransactionsStory, sumFlows, type StoryPart } from '../domain/stories/accounts';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatMonthShort } from '../utils/format';
import { Story, type StoryFigure } from '../components/accounts/Story';
import { useInfoTip } from '../components/accounts/useInfoTip';
import { PropagationReviewModal } from '../components/transactions/PropagationReviewModal';
import { RecurrenceFormModal, type RecurrenceTarget } from '../components/transactions/RecurrenceFormModal';
import { getRecurrenceSuggestions, getRecurrenceSummary, getRecurrenceViews } from '../domain/recurrences';
import { RecurrencePanel } from '../components/transactions/RecurrencePanel';
import { SplitTransactionModal } from '../components/transactions/SplitTransactionModal';
import { TagSuggestionsModal } from '../components/transactions/TagSuggestionsModal';
import { TransactionFilters } from '../components/transactions/TransactionFilters';
import { TransactionFormModal } from '../components/transactions/TransactionFormModal';
import { ROW_GRID, TransactionRow } from '../components/transactions/TransactionRow';
import { Checkbox } from '../components/ui/Checkbox';
import { Button } from '../components/ui/DataTableControls';
import { TipContent } from '../components/ui/HoverTip';
import { InlineSelect } from '../components/ui/InlineSelect';
import { SegmentedControl } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';

type TxTab = 'history' | 'recurrence';
type SortField = 'date' | 'description' | 'amount';

const PAGE_SIZE = 20;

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
    generateAllDueRecurrences,
    selectedMonth,
    setSelectedMonth,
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

  const [activeTab, setActiveTab] = useState<TxTab>('history');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<TxFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<{ field: SortField; dir: 'asc' | 'desc' }>({ field: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [formTarget, setFormTarget] = useState<Transaction | 'new' | null>(null);
  const [splitting, setSplitting] = useState<Transaction | null>(null);
  const [recurrenceOpen, setRecurrenceOpen] = useState<RecurrenceTarget | null>(null);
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
    setActiveTab(txFilterPreset.tab ?? 'history');
    setFilters({ ...DEFAULT_FILTERS, ...preset });
    clearTxFilterPreset();
  }, [txFilterPreset, clearTxFilterPreset]);

  useEffect(() => {
    setPage(1);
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

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const rows = useMemo(() => sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [sorted, safePage]);

  // By day while sorted by date; the total is the whole day's, even when it runs onto the next page
  const byDay = sort.field === 'date';
  const groups = useMemo(() => {
    if (!byDay) return [{ date: '', rows, totals: null }];
    return [...new Set(rows.map((tx) => tx.date))].map((date) => ({
      date,
      rows: rows.filter((tx) => tx.date === date),
      totals: flowsOf(filtered.filter((tx) => tx.date === date)),
    }));
  }, [byDay, rows, filtered, flowsOf]);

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
      { label: 'Investido em cofrinhos', amount: summary.investCofrinhos },
      { label: 'Guardado em cofrinhos', amount: summary.guardado },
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
              <TipContent masked={masked} title="O Início também conta" rows={homeOnly} />
            </div>
          )}
        </>
      ),
    },
  };

  const recurring = useMemo(() => {
    const views = getRecurrenceViews(state, selectedMonth);
    // Only accounts without a bank need the app to write their payments
    const manual = new Set(state.accounts.filter((a) => !a.itemId).map((a) => a.id));
    const toWrite = views.flatMap(({ rec, current }) =>
      rec.enabled && rec.frequency !== 'SOMETIMES' && manual.has(rec.accountId) && !current.payment ? [rec.id] : []
    );
    return { views, toWrite, summary: getRecurrenceSummary(views), suggestions: getRecurrenceSuggestions(state) };
  }, [state, selectedMonth]);
  const fixed = recurring.summary;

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
  const goToPage = (next: number) => {
    setPage(next);
    tableTop.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  };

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

  const fixedDetail: StoryPart[] = [];
  if (fixed.income > 0 && fixed.expense > 0) {
    fixedDetail.push('Entram ', { figure: 'fixedIn', amount: fixed.income }, ' que se repetem. ');
  }
  if (fixed.bills > 0 && fixed.left > 0) {
    fixedDetail.push(
      `${fixed.paid} de ${fixed.bills} contas já ${fixed.paid === 1 ? 'foi paga' : 'foram pagas'}. ${fixed.bills - fixed.paid === 1 ? 'Falta' : 'Faltam'} cerca de `,
      { figure: 'left', amount: fixed.left },
      '.'
    );
  } else if (fixed.bills > 0) {
    fixedDetail.push('Todas as contas já foram pagas.');
  }

  return (
    <div>
      <PageHeader
        title="Transações"
        code="TRA"
        headline={
          activeTab === 'history' ? (
            <Story headline masked={masked} parts={story.headline} />
          ) : state.recurrences.length === 0 ? (
            recurring.suggestions.length > 0 ? (
              recurring.suggestions.length === 1 ? '1 conta parece se repetir.' : `${recurring.suggestions.length} contas parecem se repetir.`
            ) : (
              'Nada se repete ainda.'
            )
          ) : (
            <Story
              headline
              masked={masked}
              parts={
                fixed.expense > 0
                  ? [`Em ${getMonthName(selectedMonth)} saem `, { figure: 'fixedOut', amount: fixed.expense }, '\nem contas que se repetem.']
                  : fixed.income > 0
                    ? [`Em ${getMonthName(selectedMonth)} entram `, { figure: 'fixedIn', amount: fixed.income }, '\nque se repetem.']
                    : ['Nada se repete\nneste mês.']
              }
            />
          )
        }
        detail={
          activeTab === 'history' ? (
            story.detail.length > 0 && <Story masked={masked} parts={story.detail} figures={figures} />
          ) : state.recurrences.length === 0 ? (
            recurring.suggestions.length > 0
              ? 'Confirme as que fazem parte do seu mês. Nada entra sem a sua resposta.'
              : 'O app avisa aqui quando algo se repete por três meses. Você também pode cadastrar.'
          ) : (
            fixedDetail.length > 0 && <Story masked={masked} parts={fixedDetail} />
          )
        }
        tools={
          <>
            <SegmentedControl<TxTab>
              data-ref="TRA-04"
              layoutId="tx-tab"
              size="sm"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                { value: 'history', label: 'Histórico' },
                {
                  value: 'recurrence',
                  label: 'Recorrência',
                  badge: recurring.suggestions.length > 0 ? recurring.suggestions.length : undefined,
                },
              ]}
            />
            {activeTab === 'history' ? (
              <Button
                className="ml-auto"
                variant="primary"
                data-testid="add-tx-btn" data-ref="TRA-03.a"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setFormTarget('new')}
              >
                Lançamento manual
              </Button>
            ) : (
              <div className="ml-auto flex flex-wrap gap-2">
                {recurring.toWrite.length > 1 && (
                  <Button
                    data-ref="TRA-03.b"
                    variant="secondary"
                    onClick={() => generateAllDueRecurrences(selectedMonth, recurring.toWrite)}
                  >
                    Lançar os pendentes
                  </Button>
                )}
                <Button
                  variant="primary"
                  data-testid="add-recurrence-btn" data-ref="TRA-03.c"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setRecurrenceOpen('new')}
                >
                  Nova recorrência
                </Button>
              </div>
            )}
          </>
        }
      />

      {activeTab === 'recurrence' && (
        <div className="mt-5">
          <RecurrencePanel views={recurring.views} suggestions={recurring.suggestions} onOpen={setRecurrenceOpen} />
        </div>
      )}

      {activeTab === 'history' && (
        <div className="mt-5">
          {(pending.length > 0 || reviewing) && (
            <button
              type="button"
              data-testid="tx-review-line" data-ref="TRA-05"
              aria-pressed={reviewing}
              onClick={() => setFilters(reviewing ? DEFAULT_FILTERS : { ...DEFAULT_FILTERS, needsReview: true })}
              className="group mb-5 flex w-full items-center gap-3 border-y border-[var(--border-subtle)] py-3.5 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)]"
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
              className="group mb-5 flex w-full items-center gap-3 border-y border-[var(--border-subtle)] py-3.5 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)]"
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
                className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-[var(--bg-elevated)] px-4 py-3 text-sm"
              >
                <span>
                  {pendingMemorySuggestion.siblingCount === 1
                    ? 'Há 1 lançamento parecido com '
                    : `Há ${pendingMemorySuggestion.siblingCount} lançamentos parecidos com `}
                  <strong className="font-medium">{pendingMemorySuggestion.label}</strong>
                  {pendingMemorySuggestion.months.length > 0 &&
                    ` em ${pendingMemorySuggestion.months.map((m) => formatMonthShort(m)).join(', ')}`}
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

          {rows.length === 0 ? (
            <div data-ref="TRA-16" className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--border-subtle)] py-8 text-sm text-[var(--text-secondary)]">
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
            <table data-ref="TRA-08" className="mt-4 w-full border-collapse text-left max-md:block md:table-fixed">
              <thead className="max-md:block">
                <tr
                  className={cn(
                    'h-10 border-b border-[var(--border-subtle)] text-xs text-[var(--text-tertiary)]',
                    ROW_GRID
                  )}
                >
                  <th className="font-normal max-md:justify-self-center md:w-8 md:pl-2">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={selectedIds.size > 0 && !allSelected}
                      onChange={() => toggleIds(rows.map((tx) => tx.id), !allSelected)}
                      ariaLabel="Selecionar todas da página"
                      className="flex"
                    />
                  </th>
                  <th className="font-normal max-md:hidden md:w-10">
                    <span className="sr-only">Conta</span>
                  </th>
                  <th className="font-normal max-md:col-span-2">
                    <span className="inline-flex gap-4">
                      {sortButton('date', 'Data')}
                      {sortButton('description', 'Descrição')}
                    </span>
                  </th>
                  <th className="font-normal max-md:hidden md:w-[132px] lg:w-[190px]">Meta</th>
                  <th className="font-normal max-md:hidden md:w-[132px] lg:w-[190px]">Tag</th>
                  <th className="text-right font-normal md:w-[132px]">{sortButton('amount', 'Valor')}</th>
                  <th className="md:w-11">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              {groups.map((group) => {
                const net = group.totals && round2(group.totals.result - group.totals.invested);
                return (
                  <tbody key={group.date || 'all'} className="max-md:block">
                    {group.totals && (
                      <tr data-ref="TRA-08.a" className="text-xs text-[var(--text-secondary)] max-md:flex max-md:items-baseline max-md:justify-between max-md:pr-10 max-md:pt-6">
                        <th scope="rowgroup" colSpan={5} className="pb-1.5 font-medium md:pl-2 md:pt-6">
                          {getDayLabel(group.date, reviewing || !group.date.startsWith(selectedMonth))}
                        </th>
                        <td className="whitespace-nowrap pb-1.5 text-right tabular-nums md:pt-6">
                          {net !== null && group.totals.counted > 1 && (
                            <button
                              type="button"
                              className="rounded-[4px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                              aria-label={`Total do dia: ${formatBRL(net, { masked, showSign: true })}`}
                              {...info(
                                <TipContent
                                  masked={masked}
                                  title="Total do dia"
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
                              {formatBRL(net, { masked, showSign: true })}
                            </button>
                          )}
                        </td>
                        <td className="max-md:hidden" />
                      </tr>
                    )}
                    {group.rows.map((tx) => (
                      <TransactionRow
                        key={tx.id}
                        tx={tx}
                        bucketMap={bucketMap}
                        showDate={!byDay}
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
          )}

          {totalPages > 1 && (
            <div data-ref="TRA-09" className="mt-8 flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)] tabular-nums sm:justify-end sm:gap-4">
              <Button size="sm" disabled={safePage <= 1} onClick={() => goToPage(safePage - 1)}>
                Anterior
              </Button>
              <span>
                Página {safePage} de {totalPages}
              </span>
              <Button size="sm" disabled={safePage >= totalPages} onClick={() => goToPage(safePage + 1)}>
                Próxima
              </Button>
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
      )}

      <TransactionFormModal target={formTarget} onClose={() => setFormTarget(null)} />
      <SplitTransactionModal transaction={splitting} onClose={() => setSplitting(null)} />
      <RecurrenceFormModal target={recurrenceOpen} onClose={() => setRecurrenceOpen(null)} />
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
