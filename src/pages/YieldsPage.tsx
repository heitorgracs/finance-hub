import React, { useMemo, useState } from 'react';
import {
  Amount,
  CofrinhoBars,
  CofrinhoEditor,
  getCofrinhoMonthYield,
  getDividendMonths,
  getYieldsDetail,
  getYieldsHeadline,
  MonthBars,
  percent,
  Section,
  Sentence,
  usePressTip,
  type SentenceFigure,
  type YieldsStory,
} from '../components/wealth';
import { BillsPaidByYield } from '../components/wealth/BillsPaidByYield';
import { getCoverage } from '../domain/ahead';
import { TipContent } from '../components/ui/HoverTip';
import { InlineFigure, PageHeader } from '../components/ui/PageHeader';
import { useShortList } from '../components/ui/ShortList';
import { getCofrinhoSuccessions, getReportedReserves } from '../domain/cofrinhos';
import { getCofrinhoGaps } from '../domain/cofrinhoPayments';
import { TransactionFormModal } from '../components/transactions/TransactionFormModal';
import { getYieldsAnalytics, type CofrinhoYieldSummary } from '../domain/calculations';
import { todayIso } from '../domain/localDate';
import { getMonthName, getMonthTitle } from '../domain/narrative';
import type { B3DividendEvent } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../utils/format';

const EVENT_LABELS: Record<B3DividendEvent['eventType'], string> = {
  DIVIDENDO: 'dividendo',
  JCP: 'juros sobre capital',
  RENDIMENTO_FII: 'fundo imobiliário',
};
const SHORT_LIST = 6;

export function YieldsPage() {
  const {
    state,
    selectedMonth,
    setSelectedMonth,
    privacyMode: masked,
    setActiveRoute,
    updateCofrinho,
  } = useFinance();
  const { press, hide } = usePressTip();
  const [paying, setPaying] = useState<string | null>(null);
  const gaps = useMemo(() => getCofrinhoGaps(state), [state]);
  const [editing, setEditing] = useState<CofrinhoYieldSummary | null>(null);
  const today = todayIso();
  const currentYear = today.slice(0, 4);
  const title = getMonthTitle(selectedMonth, currentYear);

  const { fixedIncome, variableIncome } = useMemo(
    () => getYieldsAnalytics(state, selectedMonth, today),
    [state, selectedMonth, today]
  );
  const monthYield = useMemo(
    () => getCofrinhoMonthYield(state, selectedMonth, today),
    [state, selectedMonth, today]
  );
  const dividendMonths = useMemo(() => getDividendMonths(variableIncome), [variableIncome]);
  const snapshots = useMemo(() => new Map((state.cofrinhos ?? []).map((c) => [c.id, c])), [state.cofrinhos]);

  const reported = useMemo(() => getReportedReserves(state), [state]);
  const continues = useMemo(
    () => new Map(getCofrinhoSuccessions(state).map((s) => [s.newId, snapshots.get(s.oldId)?.name ?? ''])),
    [state, snapshots]
  );
  const closed = (state.cofrinhos ?? []).filter((c) => c.closed);

  const { cofrinhos } = fixedIncome;
  const bonds = useShortList(fixedIncome.ricoPositions, 10, 'títulos');
  const own = cofrinhos.filter((c) => !c.excludeFromTotals);
  const inMonth = dividendMonths[dividendMonths.length - 1];
  const received12m = dividendMonths.reduce((acc, d) => acc + d.received, 0);
  const money = (value: number) => formatBRL(value, { decimals: 2, masked });

  const earned = selectedMonth > today.slice(0, 7) ? 0 : monthYield.total + (inMonth?.received ?? 0) + fixedIncome.dailyYieldMonthTotal;
  const coverage = useMemo(() => getCoverage(state, selectedMonth, earned, today), [state, selectedMonth, earned, today]);

  const story = useMemo<YieldsStory>(
    () => ({
      month: selectedMonth,
      today,
      hasCdi: state.benchmarks.length > 0,
      ownCofrinhos: fixedIncome.cofrinhos.filter((c) => !c.excludeFromTotals).length,
      yield: monthYield.total,
      forecast: monthYield.forecast.total,
      dividends: inMonth?.received ?? 0,
      expected: inMonth?.expected ?? 0,
      credits: fixedIncome.dailyYieldMonthTotal,
      billsPaid: coverage.count,
    }),
    [selectedMonth, today, fixedIncome, monthYield, inMonth, coverage]
  );
  const headline = useMemo(() => getYieldsHeadline(story), [story]);
  const detail = useMemo(() => getYieldsDetail(story), [story]);

  const paymentsTip = (events: B3DividendEvent[], text: string) => () => (
    <TipContent
      title={text}
      rows={events.slice(0, 6).map((ev) => ({
        label: `${formatDateBR(ev.paymentDate)}  ${ev.ticker}`,
        amount: ev.netAmount,
      }))}
      note={events.length > 6 ? `Os 6 primeiros de ${events.length}.` : undefined}
      masked={masked}
    />
  );
  const ofMonth = (events: B3DividendEvent[]) => events.filter((ev) => ev.paymentDate.startsWith(selectedMonth));
  const figures: Partial<Record<string, SentenceFigure>> = {
    yield: {
      color: 'var(--semantic-income)',
      testId: 'rf-kpi-mensal',
      tip: () => (
        <TipContent
          title={`Estimativa de ${title}`}
          note="Saldo de cada dia útil, taxa de cada cofrinho e CDI, já sem o imposto."
          rows={own.map((c) => ({ label: c.name, amount: monthYield.byId.get(c.id) ?? 0 }))}
          masked={masked}
        />
      ),
    },
    forecast: {
      color: 'var(--flow-other)',
      tip: () => (
        <TipContent
          title={`Previsto para ${title}`}
          note="Saldo de hoje, dias úteis que faltam e o último CDI, já sem o imposto."
          rows={own.map((c) => ({ label: c.name, amount: monthYield.forecast.byId.get(c.id) ?? 0 }))}
          masked={masked}
        />
      ),
    },
    dividends: {
      color: 'var(--semantic-income)',
      testId: 'rv-kpi-mes',
      tip: paymentsTip(ofMonth(variableIncome.dividendsReceived), `Dividendos de ${title}`),
    },
    expected: {
      color: 'var(--flow-other)',
      tip: paymentsTip(ofMonth(variableIncome.dividendsUpcoming), 'Ainda a receber'),
    },
    credits: { color: 'var(--semantic-income)' },
  };

  return (
    <div className="space-y-7">
      <PageHeader
        title="Rendimentos"
        code="REN"
        headline={<Sentence plain masked={masked} parts={headline} figures={figures} />}
        detail={
          detail.length > 0 ? <Sentence masked={masked} parts={detail} figures={figures} /> : undefined
        }
      />

      {coverage.bills.length > 0 && earned >= 1 && <BillsPaidByYield coverage={coverage} amount={earned} />}

      {cofrinhos.length > 0 && (
        <Section
          data-ref="REN-03"
          title={
            snapshots.size === 0 ? (
              <>
                Há <Amount>{money(fixedIncome.totalReservesBalance)}</Amount> em reservas nas suas contas.
              </>
            ) : own.length > 0 ? (
              <>
                Você tem{' '}
                <Amount data-testid="rf-kpi-saldo">{money(fixedIncome.totalReservesBalance)}</Amount>{' '}
                em {own.length === 1 ? '1 cofrinho' : `${own.length} cofrinhos`}.
              </>
            ) : (
              'Nenhum cofrinho é seu.'
            )
          }
        >
          <CofrinhoBars
            cofrinhos={cofrinhos}
            snapshots={snapshots}
            monthYield={selectedMonth > today.slice(0, 7) ? monthYield.forecast.byId : monthYield.byId}
            monthName={getMonthName(selectedMonth)}
            reported={reported}
            continues={continues}
            gaps={gaps}
            onExplainGap={setPaying}
            onIgnoreGap={(id, gap) => updateCofrinho(id, { ignoredGap: gap })}
            onEdit={snapshots.size > 0 ? setEditing : undefined}
            masked={masked}
          />
          {closed.length > 0 && (
            <p data-ref="REN-03.c" className="mt-4 text-xs text-[var(--text-secondary)]">
              Encerrados:{' '}
              {closed.map((c, i) => (
                <React.Fragment key={c.id}>
                  {i > 0 && ', '}
                  {c.name}{' '}
                  <button
                    type="button"
                    data-testid={`reopen-cofrinho-${c.id}`}
                    aria-label={`Reabrir ${c.name}`}
                    onClick={() => updateCofrinho(c.id, { closed: false })}
                    className="underline underline-offset-4 hover:text-[var(--text-primary)]"
                  >
                    reabrir
                  </button>
                </React.Fragment>
              ))}
            </p>
          )}
          {snapshots.size === 0 && (
            <p className="mt-5 max-w-[80ch] text-sm text-[var(--text-secondary)]">
              Sem cofrinho cadastrado, as barras mostram só os depósitos menos as retiradas do extrato.
            </p>
          )}
          {fixedIncome.totalDailyNetYield > 0 && (
            <p data-ref="REN-03.b" className="mt-5 max-w-[80ch] text-sm text-[var(--text-secondary)]">
              Com o saldo atual, os seus rendem cerca de{' '}
              <InlineFigure
                color="var(--semantic-income)"
                data-testid="rf-kpi-diario"
                {...press(
                  <TipContent
                    title="Como a conta é feita"
                    note="Estimativa, já sem o imposto de cada cofrinho."
                    rows={[
                      { label: 'CDI ao ano', text: percent(fixedIncome.cdiAnnualRate) },
                    ]}
                    masked={masked}
                  />
                )}
              >
                {money(fixedIncome.totalDailyNetYield)}
              </InlineFigure>{' '}
              por dia útil.
              {state.benchmarks.length < 12 &&
                ` Só há ${state.benchmarks.length} meses de CDI, então este valor sai menor que o real.`}
            </p>
          )}
        </Section>
      )}

      {cofrinhos.length === 0 && fixedIncome.totalReservesBalance > 0 && (
        <Section
          data-ref="REN-08"
          title={
            <>
              Há <Amount>{money(fixedIncome.totalReservesBalance)}</Amount> em reservas nas suas contas.
            </>
          }
        >
          <p className="text-sm text-[var(--text-secondary)]">
            Sem a taxa de cada reserva, o rendimento não é estimado.
          </p>
        </Section>
      )}

      {fixedIncome.ricoPositions.length > 0 && (
        <Section
          data-ref="REN-04"
          title={
            fixedIncome.ricoAccumulatedYield > 0 ? (
              <>
                A renda fixa rendeu <Amount>{money(fixedIncome.ricoAccumulatedYield)}</Amount> desde a compra e vale{' '}
                <Amount>{money(fixedIncome.ricoTotalValue)}</Amount>.
              </>
            ) : (
              <>
                Você tem <Amount>{money(fixedIncome.ricoTotalValue)}</Amount> em renda fixa.
              </>
            )
          }
        >
          <ul className="divide-y divide-[var(--border-subtle)] text-sm" data-testid="rf-kpi-rico">
            {bonds.shown.map((p) => (
              <li
                key={p.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-0.5 py-[7px] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px_130px]"
              >
                <span className="truncate font-semibold">{p.name}</span>
                <span className="text-[var(--text-secondary)] max-md:order-3 md:truncate">
                  {[p.rateLabel, p.maturityDate && `vence em ${formatDateBR(p.maturityDate)}`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className="text-right tabular-nums text-[var(--text-secondary)] max-md:order-4">
                  {(p.accumulatedFixedYield ?? 0) > 0 && `+${money(p.accumulatedFixedYield ?? 0)}`}
                </span>
                <span className="text-right font-medium tabular-nums max-md:order-2">{money(p.netValue)}</span>
              </li>
            ))}
          </ul>
          {bonds.more}
        </Section>
      )}

      {fixedIncome.dailyYieldAllTimeTotal > 0 && (
        <Section
          data-ref="REN-05"
          title={
            <>
              O saldo parado na conta já rendeu{' '}
              <InlineFigure
                color="var(--semantic-income)"
                className="font-normal"
                {...press(
                  <TipContent
                    title="Últimos créditos"
                    rows={fixedIncome.recentDailyYields
                      .slice(0, 8)
                      .map((ev) => ({ label: formatDateBR(ev.date), amount: ev.amount }))}
                    masked={masked}
                  />
                )}
              >
                {money(fixedIncome.dailyYieldAllTimeTotal)}
              </InlineFigure>
              .
            </>
          }
          className="[&>div:only-child]:mb-0"
        >
          {fixedIncome.dailyYieldMonthlySeries.filter((p) => p.amount > 0).length > 1 && (
            <MonthBars
              label="Rendimento da conta por mês"
              className="h-[170px] max-w-[460px]"
              masked={masked}
              bars={fixedIncome.dailyYieldMonthlySeries.map((p) => ({ month: p.month, amount: p.amount }))}
              tip={(bar) => (
                <TipContent
                  amount={bar.amount}
                  title={`Creditado em ${getMonthTitle(bar.month, currentYear)}`}
                  masked={masked}
                />
              )}
            />
          )}
        </Section>
      )}

      {(variableIncome.dividendsReceived.length > 0 || variableIncome.dividendsUpcoming.length > 0) && (
        <Payments
          received={variableIncome.dividendsReceived}
          upcoming={variableIncome.dividendsUpcoming}
          upcomingTotal={variableIncome.dividendsUpcomingTotal}
          month={selectedMonth}
          title={
            received12m > 0 ? (
              <>
                Em 12 meses, chegaram{' '}
                <InlineFigure
                  color="var(--semantic-income)"
                  data-testid="rv-kpi-12m"
                  className="font-normal"
                  {...press(
                    <TipContent
                      title={`12 meses até ${title}`}
                      rows={[
                        { label: 'Em média, por mês', amount: received12m / 12 },
                        { label: 'Bolsa, valor de hoje', amount: variableIncome.portfolioRvValue },
                        ...(variableIncome.portfolioRvValue > 0
                          ? [
                              {
                                label: 'Dividendos sobre esse valor',
                                text: percent((received12m / variableIncome.portfolioRvValue) * 100, { masked }),
                              },
                            ]
                          : []),
                      ]}
                      masked={masked}
                    />
                  )}
                >
                  {money(received12m)}
                </InlineFigure>{' '}
                em dividendos.
              </>
            ) : (
              'Nenhum dividendo chegou em 12 meses.'
            )
          }
          aside={
            <button
              type="button"
              onClick={() => {
                hide();
                setActiveRoute('investments');
              }}
              className="text-sm text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
            >
              Ver mês a mês
            </button>
          }
          masked={masked}
        />
      )}

      <CofrinhoEditor
        cofrinho={editing}
        snapshot={editing ? snapshots.get(editing.id) : undefined}
        onClose={() => setEditing(null)}
      />
      <TransactionFormModal target={paying ? 'new' : null} fromCofrinhoId={paying ?? undefined} onClose={() => setPaying(null)} />
    </div>
  );
}

/** What is still to come, then what arrived, newest first from the selected month back. */
function Payments({
  received,
  upcoming,
  upcomingTotal,
  month,
  title,
  aside,
  masked,
}: {
  received: B3DividendEvent[];
  upcoming: B3DividendEvent[];
  upcomingTotal: number;
  month: string;
  title: React.ReactNode;
  aside: React.ReactNode;
  masked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const past = received.filter((ev) => ev.paymentDate.slice(0, 7) <= month);
  const next = useShortList(upcoming, SHORT_LIST, 'a receber');
  const shown = open ? past : past.slice(0, SHORT_LIST);

  const row = (ev: B3DividendEvent, isUpcoming: boolean) => (
    <li key={ev.id} className="grid grid-cols-[92px_minmax(0,1fr)_auto] items-baseline gap-x-4 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)_auto]">
      <span className="tabular-nums text-[var(--text-secondary)]">{formatDateBR(ev.paymentDate)}</span>
      <span className="min-w-0 sm:truncate">
        <span className="mr-2 font-semibold">{ev.ticker}</span>
        <span className="text-[var(--text-secondary)]">
          {EVENT_LABELS[ev.eventType]}
          {ev.reinvested && ', reinvestido'}
        </span>
      </span>
      <span className={cn('tabular-nums', isUpcoming ? 'text-[var(--text-secondary)]' : 'font-medium')}>
        {formatBRL(ev.netAmount, { decimals: 2, masked })}
      </span>
    </li>
  );

  return (
    <Section data-ref="REN-06" title={title} aside={aside}>
      <div
        className={cn(
          'text-sm',
          upcoming.length > 0 && past.length > 0
            ? 'grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]'
            : 'max-w-[820px]'
        )}
      >
        {upcoming.length > 0 && (
          <div className="lg:order-last" data-testid="rv-kpi-areceber" data-ref="REN-06.a">
            <h3 className="flex justify-between border-b border-[var(--border-subtle)] pb-2 font-medium">
              <span>A receber</span>
              <span className="tabular-nums">{formatBRL(upcomingTotal, { decimals: 2, masked })}</span>
            </h3>
            <ul className="divide-y divide-[var(--border-subtle)]">{next.shown.map((ev) => row(ev, true))}</ul>
            {next.more}
          </div>
        )}
        {past.length > 0 && (
          <div>
            {upcoming.length > 0 && (
              <h3 className="border-b border-[var(--border-subtle)] pb-2 font-medium">Recebidos</h3>
            )}
            <ul className="divide-y divide-[var(--border-subtle)]">{shown.map((ev) => row(ev, false))}</ul>
            {past.length > SHORT_LIST && (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
                className="mt-3 text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
              >
                {open ? 'Mostrar menos' : `Ver todos os ${past.length} recebidos`}
              </button>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}
