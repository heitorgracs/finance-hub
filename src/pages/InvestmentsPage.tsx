import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, FileSpreadsheet, RefreshCw, Search } from 'lucide-react';
import { B3ImportModal } from '../components/integrations/B3ImportModal';
import {
  Amount,
  getDividendMonths,
  getDividendsByTicker,
  getHistoryQuality,
  getInvestmentsDifference,
  getInvestmentsHeadline,
  getOwnShare,
  getMovementSentence,
  getQuoteNotes,
  getFirstRecordMonth,
  getFixedIncomeTaxRate,
  getHistorySince,
  getYieldOnCostSeries,
  LineCompare,
  MonthBars,
  percent,
  PositionBars,
  Section,
  Sentence,
  usePressTip,
  type CompareLine,
} from '../components/wealth';
import { Button } from '../components/ui/DataTableControls';
import { TipContent, type TipRow } from '../components/ui/HoverTip';
import { InlineSelect } from '../components/ui/InlineSelect';
import { SegmentedControl } from '../components/ui/MotionPrimitives';
import { PutAndGrown } from '../components/wealth/PutAndGrown';
import { PageHeader } from '../components/ui/PageHeader';
import { useShortList } from '../components/ui/ShortList';
import { ASSET_CLASS_LABELS, getInvestmentsAnalytics, type EnrichedB3Position } from '../domain/calculations';
import { todayIso } from '../domain/localDate';
import { getMonthName, getMonthTitle, joinText } from '../domain/narrative';
import type { B3AssetClass } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../utils/format';

type Range = 'HELD' | '6M' | '1A';
type Mode = 'DIVIDENDS' | 'QUOTES';
type SortKey = 'netValue' | 'profitLoss' | 'ticker' | 'quantity' | 'averagePrice' | 'currentPrice' | 'assetClass' | 'brokerName';

const SORT_LABELS: Record<SortKey, string> = {
  profitLoss: 'Diferença em reais',
  netValue: 'Valor',
  ticker: 'Nome',
  quantity: 'Quantidade',
  averagePrice: 'Preço pago',
  currentPrice: 'Cotação',
  assetClass: 'Classe',
  brokerName: 'Corretora',
};

const compare = (key: SortKey) => (a: EnrichedB3Position, b: EnrichedB3Position) => {
  if (key === 'ticker' || key === 'brokerName') return a[key].localeCompare(b[key]);
  if (key === 'assetClass') return ASSET_CLASS_LABELS[a.assetClass].localeCompare(ASSET_CLASS_LABELS[b.assetClass]);
  return a[key] - b[key];
};

export function InvestmentsPage() {
  const {
    state,
    selectedMonth,
    setSelectedMonth,
    privacyMode: masked,
    isSyncing,
    syncB3,
    navigateToTransactions,
    setActiveRoute,
  } = useFinance();
  const { press, hide } = usePressTip();
  const [importOpen, setImportOpen] = useState(false);
  const today = todayIso();
  const currentYear = today.slice(0, 4);

  const analytics = useMemo(
    () => getInvestmentsAnalytics(state, selectedMonth, today),
    [state, selectedMonth, today]
  );
  const { positions, cashFlowBridge: bridge } = analytics;
  const headline = useMemo(() => getInvestmentsHeadline(analytics), [analytics]);
  const detail = useMemo(
    () => joinText([...getInvestmentsDifference(analytics), ...(analytics.positions.length > 0 ? [' '] : []), ...getMovementSentence(bridge, currentYear)]),
    [analytics, bridge, currentYear]
  );
  const dividendMonths = useMemo(() => getDividendMonths(analytics), [analytics]);
  const dividendsByTicker = useMemo(
    () => getDividendsByTicker(analytics.dividendsReceived, dividendMonths.map((d) => d.month)),
    [analytics.dividendsReceived, dividendMonths]
  );
  const received12m = dividendMonths.reduce((acc, d) => acc + d.received, 0);
  const upcoming = analytics.dividendsUpcoming;
  const money = (value: number) => formatBRL(value, { decimals: 2, masked });

  const valueFigure = {
          color: 'var(--semantic-invest)',
          testId: 'investments-value',
          tip: () => (
            <TipContent
              title="Como se forma"
              masked={masked}
              rows={analytics.byAssetClass.map((c) => ({ label: c.label, amount: c.value }))}
              note={
                analytics.byAssetClass.some((c) => c.assetClass === 'RENDA_FIXA')
                  ? 'Renda fixa já sem o imposto. O resto, pela cotação.'
                  : 'Pela cotação, sem descontar imposto.'
              }
            />
          ),
        };

  const movementTip = () => (
    <TipContent
      title={`Investimentos em ${getMonthTitle(selectedMonth, currentYear)}`}
      rows={[
        { label: 'Colocou na bolsa', amount: bridge.aportesBolsa },
        ...(bridge.aportesCofrinhos > 0
          ? [{ label: 'Colocou nos cofrinhos', amount: bridge.aportesCofrinhos }]
          : []),
        { label: 'Dividendos reinvestidos', amount: bridge.proventosReinvestidos },
        { label: 'Retirou', amount: -bridge.resgates },
        { label: 'No mês', amount: bridge.aporteLiquidoReal, total: true },
      ]}
      action="Clique para ver os lançamentos."
      masked={masked}
    />
  );
  const openMovements = (kind: keyof typeof bridge.ids, label: string) => () =>
    navigateToTransactions({ month: selectedMonth, only: { label, ids: bridge.ids[kind] }, includeInternal: true });

  return (
    <div className="space-y-7">
      <PageHeader
        title="Investimentos"
        code="INV"
        className="mb-4"
        headline={
          <Sentence
            plain
            masked={masked}
            parts={headline}
            figures={{
              value: valueFigure,
            }}
          />
        }
        detail={
          <span data-testid="b3-bridge-card">
            <Sentence
              masked={masked}
              parts={detail}
              figures={{
                value: valueFigure,
                difference: {
                  color: 'var(--semantic-invest)',
                  testId: 'investments-difference',
                  tip: () => (
                    <TipContent
                      title={`${percent(analytics.totalProfitLossPercent, { showSign: true, masked })} sobre o que você pagou`}
                      masked={masked}
                      rows={[
                        { label: 'Você pagou', amount: analytics.totalInvestedCost },
                        {
                          label: 'Vale hoje',
                          amount: analytics.totalInvestedCost + analytics.totalProfitLoss,
                        },
                        { label: 'Diferença', amount: analytics.totalProfitLoss, total: true },
                      ]}
                    />
                  ),
                },
                stocks: { color: 'var(--semantic-invest)', testId: 'investments-put', tip: movementTip, onClick: openMovements('stocks', 'Colocado na bolsa') },
                cofrinhos: { color: 'var(--semantic-invest)', tip: movementTip, onClick: openMovements('cofrinhos', 'Colocado nos cofrinhos') },
                withdrawn: { color: 'var(--flow-other)', tip: movementTip, onClick: openMovements('withdrawn', 'Retirado dos investimentos') },
              }}
            />
          </span>
        }
        tools={
          <>
            <Button
              className="ml-auto"
              leftIcon={<FileSpreadsheet className="h-4 w-4" />}
              onClick={() => setImportOpen(true)}
              data-testid="investments-import-b3-btn" data-ref="INV-03.a"
            >
              Importar B3
            </Button>
            <Button
              variant="primary"
              loading={isSyncing}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void syncB3()}
              data-testid="investments-sync-btn" data-ref="INV-03.b"
            >
              Atualizar cotações
            </Button>
          </>
        }
      />

      {getOwnShare(analytics) !== null && <PutAndGrown positions={positions} classes={analytics.byAssetClass} />}

      {positions.length > 0 ? (
        <Positions
          positions={positions}
          byClass={analytics.byAssetClass}
          byBroker={analytics.byBroker}
          dividends={dividendsByTicker}
          notes={getQuoteNotes(positions, today, (iso) => formatDateBR(iso))}
          masked={masked}
        />
      ) : (
        <div data-ref="INV-09" className="border-t border-[var(--border-subtle)] pt-4 text-[var(--text-secondary)]">
          <p className="max-w-[60ch]">
            Importe a planilha de posição da Área do Investidor da B3 ou conecte a sua corretora em Contas.
          </p>
        </div>
      )}

      {analytics.upcomingMaturities12m.length > 0 && (
        <Section data-ref="INV-05" title={`Renda fixa que vence até 12 meses depois de ${getMonthTitle(selectedMonth, currentYear)}`}>
          <ul className="divide-y divide-[var(--border-subtle)] text-sm">
            {analytics.upcomingMaturities12m.map((m) => (
              <li
                key={m.positionId}
                tabIndex={0}
                {...press(
                  <TipContent
                    amount={m.netValue}
                    title={m.name}
                    facts={[
                      m.rateLabel,
                      `vence ${m.daysUntilMaturity} dias depois do fim de ${getMonthName(selectedMonth)}`,
                    ]}
                    masked={masked}
                  />
                )}
                className="rounded-[6px] focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-0.5 py-[7px] sm:grid-cols-[120px_minmax(0,1fr)_auto]"
              >
                <span className="text-[var(--text-secondary)] tabular-nums max-sm:order-last">
                  {formatDateBR(m.maturityDate)}
                </span>
                <span className="min-w-0 sm:truncate">
                  <span className="mr-2 font-semibold">{m.name}</span>
                  <span className="text-[var(--text-secondary)]">
                    {[m.rateLabel, m.brokerName].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="font-medium tabular-nums">{money(m.netValue)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(positions.length > 0 || received12m > 0 || upcoming.length > 0) && (
        <div className="grid gap-x-14 gap-y-7 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
          <Performance dividends={dividendMonths} analytics={analytics} masked={masked} />

          {received12m > 0 || upcoming.length > 0 ? (
            <Section
              data-ref="INV-07"
              title={
                received12m > 0 ? (
                  <>
                    Em 12 meses, chegaram <Amount>{money(received12m)}</Amount> em dividendos.
                  </>
                ) : (
                  'Nenhum dividendo chegou em 12 meses.'
                )
              }
            >
              <MonthBars
                label="Dividendos por mês"
                masked={masked}
                bars={dividendMonths.map((d) => ({ month: d.month, amount: d.received, expected: d.expected }))}
                tip={(bar) => {
                  const d = dividendMonths.find((item) => item.month === bar.month)!;
                  const rows: TipRow[] = [
                    { label: 'Dividendos', amount: d.dividendo },
                    { label: 'Juros sobre capital', amount: d.jcp },
                    { label: 'Fundos imobiliários', amount: d.rendimentoFii },
                  ].filter((row) => row.amount > 0);
                  return (
                    <TipContent
                      amount={d.received + d.expected}
                      title={getMonthTitle(d.month, currentYear)}
                      facts={[d.expected > 0 && `${money(d.expected)} ainda a receber`]}
                      rows={rows.length > 1 || d.jcp > 0 || d.rendimentoFii > 0 ? rows : []}
                      masked={masked}
                    />
                  );
                }}
              />
              <button
                type="button"
                onClick={() => {
                  hide();
                  setActiveRoute('yields');
                }}
                className="mt-4 text-left text-sm text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
              >
                {upcoming.length > 0
                  ? `Ver cada pagamento e os ${money(analytics.dividendsUpcomingTotal)} a receber`
                  : 'Ver cada pagamento'}
              </button>
            </Section>
          ) : (
            <Section title="Nenhum dividendo em 12 meses.">
              <p className="text-sm text-[var(--text-secondary)]">
                Os pagamentos entram pela planilha de movimentação da B3.
              </p>
            </Section>
          )}
        </div>
      )}

      <B3ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

type Analytics = ReturnType<typeof getInvestmentsAnalytics>;

function Positions({
  positions,
  byClass,
  byBroker,
  dividends,
  notes,
  masked,
}: {
  positions: EnrichedB3Position[];
  byClass: Analytics['byAssetClass'];
  byBroker: Analytics['byBroker'];
  dividends: ReadonlyMap<string, number>;
  notes: string[];
  masked: boolean;
}) {
  const { press } = usePressTip();
  const [picked, setPicked] = useState<'ALL' | B3AssetClass>('ALL');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('profitLoss');
  const [ascending, setAscending] = useState(false);
  const [lit, setLit] = useState<{ assetClass?: B3AssetClass; brokerName?: string } | null>(null);

  const hasClasses = byClass.length > 1;
  // A class that left with the last sync cannot stay picked
  const classFilter = byClass.some((c) => c.assetClass === picked) ? picked : 'ALL';
  const query = search.trim().toLowerCase();
  const visible = useMemo(() => {
    const order = compare(sortKey);
    return positions
      .filter(
        (p) =>
          (classFilter === 'ALL' || p.assetClass === classFilter) &&
          `${p.ticker} ${p.name} ${p.brokerName}`.toLowerCase().includes(query)
      )
      .sort((a, b) => {
        // Without the price paid there is no difference to compare: always at the end, the largest first
        if (sortKey === 'profitLoss' && !(a.hasCostBasis && b.hasCostBasis)) {
          return Number(b.hasCostBasis) - Number(a.hasCostBasis) || b.netValue - a.netValue;
        }
        return ascending ? order(a, b) : order(b, a);
      });
  }, [positions, classFilter, query, sortKey, ascending]);

  const { shown, more } = useShortList(visible, 20, 'ativos');

  const total = useMemo(() => {
    if (visible.length === positions.length) return undefined;
    const withCost = visible.filter((p) => p.hasCostBasis);
    const cost = withCost.reduce((acc, p) => acc + Math.abs(p.investedCost), 0);
    const gain = withCost.reduce((acc, p) => acc + p.profitLoss, 0);
    return {
      label: `${visible.length} de ${positions.length} ativos`,
      value: visible.reduce((acc, p) => acc + p.netValue, 0),
      difference: cost > 0 ? (gain / cost) * 100 : null,
      gain: cost > 0 ? gain : null,
    };
  }, [visible, positions.length]);

  const sortOptions = (Object.keys(SORT_LABELS) as SortKey[])
    .filter((key) => (key !== 'assetClass' || hasClasses) && (key !== 'brokerName' || byBroker.length > 1))
    .map((value) => ({ value, label: SORT_LABELS[value] }));

  const tab = (value: 'ALL' | B3AssetClass, label: string, detail: string, tip?: React.ReactNode) => {
    const isOn = classFilter === value;
    const handlers = tip ? press(tip) : undefined;
    return (
      <button
        key={value}
        type="button"
        role="tab"
        aria-selected={isOn}
        data-testid={`b3-filter-${value}`}
        {...handlers}
        onClick={() => setPicked(value)}
        onPointerEnter={() => setLit(value === 'ALL' ? null : { assetClass: value })}
        onPointerLeave={() => {
          setLit(null);
          handlers?.onPointerLeave();
        }}
        className={cn(
          'h-8 text-[15px] transition-colors',
          isOn ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        )}
      >
        {label} <span className="font-normal tabular-nums text-[var(--text-tertiary)]">{detail}</span>
      </button>
    );
  };

  return (
    <section aria-label="Seus ativos" data-ref="INV-04">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-[var(--border-subtle)] pt-5">
        {hasClasses ? (
          <div
            role="tablist"
            aria-label="Filtrar por classe de ativo"
            data-testid="b3-class-filter" data-ref="INV-04.a"
            className="flex flex-wrap gap-x-5 gap-y-1"
          >
            {tab('ALL', 'Todos', String(positions.length))}
            {byClass.map((c) =>
              tab(
                c.assetClass,
                c.label,
                percent(c.percentage),
                <TipContent
                  amount={c.value}
                  title={`${c.label}, ${c.count} ${c.count === 1 ? 'ativo' : 'ativos'}`}
                  masked={masked}
                />
              )
            )}
          </div>
        ) : (
          <h2 className="text-[22px] font-normal tracking-[-0.02em]">
            {positions.length === 1 ? '1 ativo' : `${positions.length} ativos`}
          </h2>
        )}

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-48 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar ativo"
              aria-label="Buscar ticker ou ativo"
              data-testid="b3-ticker-search" data-ref="INV-04.b"
              className="fh-input h-9 w-full pl-9 pr-3 text-sm"
            />
          </div>
          <InlineSelect
            value={sortKey}
            options={sortOptions}
            onChange={(value) => {
              setSortKey(value as SortKey);
              setAscending(value === 'ticker' || value === 'brokerName' || value === 'assetClass');
            }}
            ariaLabel="Ordenar por"
            size="md"
            data-testid="b3-sort" data-ref="INV-04.c"
          />
          <button
            type="button"
            onClick={() => setAscending((prev) => !prev)}
            aria-label={ascending ? 'Ordem crescente. Inverter' : 'Ordem decrescente. Inverter'}
            title="Inverter a ordem"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {ascending ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <PositionBars
        positions={shown as typeof visible}
        dividends={dividends}
        total={total}
        masked={masked}
        lit={
          lit && ((p) => (lit.assetClass ? p.assetClass === lit.assetClass : p.brokerName === lit.brokerName))
        }
      />
      {more}
      {visible.length === 0 && (
        <p className="py-5 text-sm text-[var(--text-secondary)]">
          Nenhum ativo com esse nome.{' '}
          <button
            type="button"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4"
            onClick={() => {
              setPicked('ALL');
              setSearch('');
            }}
          >
            Mostrar todos
          </button>
        </p>
      )}

      <div className="mt-4 flex flex-wrap justify-between gap-x-10 gap-y-2 text-sm text-[var(--text-secondary)]">
        <p className="max-w-[80ch]" data-testid="quote-notes" data-ref="INV-04.e">
          {notes.join(' ')}
        </p>
        {byBroker.length > 1 && (
          <p className="flex flex-wrap gap-x-4">
            {byBroker.map((b) => {
              const own = positions.filter((p) => p.brokerName === b.brokerName);
              const date = own.map((p) => p.valuationDate).sort().pop();
              const handlers = press(
                <TipContent
                  amount={b.value}
                  title={`${b.brokerName}, ${b.count} ${b.count === 1 ? 'ativo' : 'ativos'}`}
                  facts={[date && `posição de ${formatDateBR(date)}`]}
                  masked={masked}
                />
              );
              return (
                <button
                  key={b.brokerName}
                  type="button"
                  {...handlers}
                  onPointerEnter={() => setLit({ brokerName: b.brokerName })}
                  onPointerLeave={() => {
                    setLit(null);
                    handlers.onPointerLeave();
                  }}
                  className="tabular-nums hover:text-[var(--text-primary)]"
                >
                  {b.brokerName} {percent(b.percentage)}
                </button>
              );
            })}
          </p>
        )}
      </div>
    </section>
  );
}

function Performance({
  analytics,
  dividends,
  masked,
}: {
  analytics: Analytics;
  dividends: ReturnType<typeof getDividendMonths>;
  masked: boolean;
}) {
  const { state, isSyncing, syncBenchmarks, backendStatus } = useFinance();
  // Comparing with months before the purchase would blame the assets for returns they never had
  const held = useMemo(
    () => getHistorySince(analytics.benchmarks1A, getFirstRecordMonth(state)),
    [analytics.benchmarks1A, state]
  );
  const [picked, setRange] = useState<Range | null>(null);
  const range = picked === 'HELD' && !held ? '1A' : (picked ?? (held ? 'HELD' : '1A'));
  const [mode, setMode] = useState<Mode>('DIVIDENDS');
  const [netCdi, setNetCdi] = useState(true);
  const benchmarks =
    range === 'HELD' && held ? held : range === '6M' ? analytics.benchmarks6M : analytics.benchmarks1A;
  const months = useMemo(() => benchmarks.map((b) => b.month), [benchmarks]);
  const quality = useMemo(() => getHistoryQuality(benchmarks), [benchmarks]);
  const taxRate = getFixedIncomeTaxRate(benchmarks.length);
  const cost = analytics.totalInvestedCost;
  const series = useMemo(
    () => getYieldOnCostSeries(benchmarks, dividends, cost, netCdi ? taxRate : 0),
    [benchmarks, dividends, cost, netCdi, taxRate]
  );
  const cdiLabel = netCdi ? 'CDI líquido' : 'CDI bruto';
  const lines = useMemo<CompareLine[]>(() => {
    const cdi = { key: 'cdi', color: 'var(--flow-other)' };
    if (mode === 'DIVIDENDS') {
      return [
        { ...cdi, label: cdiLabel, values: series.map((p) => p.cdi) },
        {
          key: 'reference',
          label: 'Meta Bazin',
          color: 'var(--text-primary)',
          dashed: true,
          values: series.map((p) => p.reference),
        },
        {
          key: 'mine',
          label: 'Dividendos',
          color: 'var(--semantic-invest)',
          strong: true,
          values: series.map((p) => p.dividends),
        },
      ];
    }
    return [
      { ...cdi, label: 'CDI', values: benchmarks.map((b) => b.cdiAccumulated) },
      ...(quality.ibov
        ? [{ key: 'ibov', label: 'Ibovespa', color: 'var(--text-primary)', values: benchmarks.map((b) => b.ibovAccumulated ?? 0) }]
        : []),
      ...(quality.portfolio
        ? [
            {
              key: 'mine',
              label: 'Carteira',
              color: 'var(--semantic-invest)',
              strong: true,
              values: benchmarks.map((b) => b.portfolioAccumulated ?? 0),
            },
          ]
        : []),
    ];
  }, [mode, series, benchmarks, quality, cdiLabel]);

  const refresh = backendStatus.online && (
    <button
      type="button"
      onClick={() => void syncBenchmarks()}
      disabled={isSyncing}
      aria-label="Atualizar CDI, Ibovespa e histórico da carteira"
      title="Atualizar CDI, Ibovespa e histórico da carteira"
      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-50"
    >
      <RefreshCw className={cn('h-4 w-4', isSyncing && 'animate-spin')} />
    </button>
  );

  if (benchmarks.length === 0) {
    return (
      <Section title="Ainda não há CDI nem cotações passadas para comparar.">
        {backendStatus.online && (
          <Button loading={isSyncing} onClick={() => void syncBenchmarks()} data-testid="sync-benchmarks-btn">
            Buscar CDI oficial
          </Button>
        )}
      </Section>
    );
  }

  const last = benchmarks.length - 1;
  const span =
    range === 'HELD'
      ? `Desde ${getMonthName(months[0])}`
      : benchmarks.length === 1
        ? 'Em 1 mês'
        : `Em ${benchmarks.length} meses`;
  const change = benchmarks[last].portfolioAccumulated ?? 0;
  const title =
    mode === 'DIVIDENDS'
      ? cost > 0
        ? `${span}, os dividendos somaram ${percent(series[last].dividends)} do que você pagou.`
        : 'Sem o preço de compra, não há como comparar os dividendos.'
      : !quality.portfolio
        ? 'Ainda não há cotações passadas da sua carteira.'
        : `${span}, as cotações da carteira ${change === 0 ? 'ficaram iguais' : `${change > 0 ? 'subiram' : 'caíram'} ${percent(Math.abs(change))}`}.`;

  const tip = (i: number) => {
    const month = getMonthTitle(months[i], String(new Date().getFullYear()));
    if (mode === 'DIVIDENDS') {
      const p = series[i];
      return (
        <TipContent
          title={`Desde ${getMonthName(months[0])}, até ${month}`}
          facts={[
            `${formatBRL(p.receivedSoFar, { decimals: 2, masked })} recebidos`,
            p.received > 0 && `${formatBRL(p.received, { decimals: 2, masked })} no mês`,
            p.reference > 0 && `${percent((p.dividends / p.reference) * 100)} da meta`,
          ]}
          rows={[
            { label: 'Dividendos sobre o que você pagou', text: percent(p.dividends) },
            { label: 'Meta Bazin, 6% ao ano', text: percent(p.reference) },
            { label: cdiLabel, text: percent(p.cdi) },
            { label: 'A meta em reais', amount: (cost * p.reference) / 100 },
            { label: 'O CDI em reais', amount: (cost * p.cdi) / 100 },
          ]}
          masked={masked}
        />
      );
    }
    const b = benchmarks[i];
    const both = (total: number | null, inMonth: number | null) =>
      `${percent(total ?? 0, { showSign: true })} (${percent(inMonth ?? 0, { showSign: true })} no mês)`;
    return (
      <TipContent
        title={`Desde ${getMonthName(months[0])}, até ${month}`}
        facts={[
          quality.portfolio &&
            b.cdiAccumulated > 0 &&
            `a carteira variou ${percent(((b.portfolioAccumulated ?? 0) / b.cdiAccumulated) * 100)} do CDI`,
        ]}
        rows={[
          ...(quality.portfolio
            ? [{ label: 'Carteira', text: both(b.portfolioAccumulated, b.portfolioMonthly) }]
            : []),
          ...(quality.ibov ? [{ label: 'Ibovespa', text: both(b.ibovAccumulated, b.ibovMonthly) }] : []),
          { label: 'CDI', text: both(b.cdiAccumulated, b.cdiMonthly) },
        ]}
      />
    );
  };

  const notes =
    mode === 'QUOTES'
      ? [
          !quality.portfolio && 'Faltam cotações de algum mês da carteira.',
          !quality.ibov && 'Sem histórico do Ibovespa.',
        ].filter(Boolean)
      : [];

  return (
    <Section
      data-ref="INV-06"
      title={title}
      aside={
        <>
          <div data-testid="inv-bench-mode" data-ref="INV-06.a">
            <SegmentedControl<Mode>
              layoutId="inv-bench-mode"
              size="sm"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'DIVIDENDS', label: 'Dividendos' },
                { value: 'QUOTES', label: 'Cotações' },
              ]}
            />
          </div>
          <div data-testid="inv-bench-range" data-ref="INV-06.b">
            <SegmentedControl<Range>
              layoutId="inv-bench-range"
              size="sm"
              value={range}
              onChange={setRange}
              options={[
                ...(held ? [{ value: 'HELD' as const, label: `Desde ${getMonthName(held[0].month).slice(0, 3)}` }] : []),
                { value: '6M', label: '6M' },
                { value: '1A', label: '1A' },
              ]}
            />
          </div>
          {refresh}
        </>
      }
    >
      <LineCompare months={months} lines={lines} tip={tip} label={title} />
      {mode === 'DIVIDENDS' && (
        <button
          type="button"
          onClick={() => setNetCdi((prev) => !prev)}
          aria-pressed={!netCdi}
          className="mt-3 text-sm text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
        >
          {netCdi
            ? `CDI já sem ${percent(taxRate * 100)} de imposto. Ver o bruto`
            : 'CDI sem descontar imposto. Ver o líquido'}
        </button>
      )}
      {range === 'HELD' && (
        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          É o primeiro registro dos seus ativos aqui. Compras anteriores podem existir, e o primeiro mês conta inteiro.
        </p>
      )}
      {notes.length > 0 && <p className="mt-3 text-sm text-[var(--text-secondary)]">{notes.join(' ')}</p>}
    </Section>
  );
}
