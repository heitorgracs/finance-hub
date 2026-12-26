import { ArrowLeftRight, TrendingUp, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DayStrip } from '../components/home/DayStrip';
import { FLOW_COLORS, FlowFigure, GROUP_COLORS, flowKey, formatShare, getNodeColor, linkKey, newsKey, presenceKey } from '../components/home/FlowFigure';
import { GrowthLine } from '../components/home/GrowthLine';
import { requestSettingsTab } from '../components/settings/tabRequest';
import { TipContent, useHoverTip, type Point, type TipRow } from '../components/ui/HoverTip';
import { Fact, FactRow, Headline, InlineFigure, Lead, PAGE_HEADLINE, Phrases } from '../components/ui/PageHeader';
import {
  classifyMonthTransactions,
  getBucketProgress,
  getCofrinhoIncomeYieldItems,
  getCofrinhoYieldForecast,
  getDailyOutflowsCalendar,
  getMonthlySummary,
  getPendingTransactions,
  shiftMonth,
} from '../domain/calculations';
import { runRecentAudit } from '../domain/auditEngine';
import { LeftoverPlacesTip, LeftoverWindow, listAccountChanges } from '../components/accounts/LeftoverWindow';
import { getOutsideIncome } from '../domain/outsideIncome';
import { getAccountName } from '../components/ui/accountName';
import { getLeftoverPlaces } from '../domain/leftoverPlaces';
import { countSuggested, getTagSuggestions } from '../domain/bankCategories';
import { getCofrinhosToReview, getCofrinhoSuccessions } from '../domain/cofrinhos';
import { todayIso } from '../domain/localDate';
import {
  getFlowLastDay,
  getMoneyFlow,
  getDrawingOrder,
  getMoneyFlowForRange,
  getNodeBefore,
  getNodeChange,
  getNodeHistory,
  getWithoutExtra,
  listMonths,
  type FlowGroup,
  type FlowNode,
  type MoneyFlow,
  type SpendingView,
} from '../domain/moneyFlow';
import { getHomeHeadline, getHomeSentence, getMonthName, getMonthTitle, type SentencePart } from '../domain/narrative';
import { getBankCashEffect } from '../domain/reconciliation';
import { COMPARE_DAYS, getChangeText, getHomeFacts } from '../domain/stories/home';
import { getMonthTimeline } from '../domain/timeline';
import type { TransactionFilterPreset } from '../domain/types';
import { PACE, placeKey, useTweened, type Pace } from '../hooks/useTweened';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthShort } from '../utils/format';

type Figure = Exclude<SentencePart, string>['value'];

/** The change in the balance of the bank accounts. */
const ACCOUNTS_NODE = 'x-ACCOUNTS_CHANGE';

const FIGURES: Record<
  Figure,
  { code: string; testId: string; color: string; match: (node: FlowNode) => boolean; scope?: TransactionFilterPreset['flowScope'] }
> = {
  income: { code: 'INI-02.a', testId: 'kpi-receitas', color: FLOW_COLORS.in, match: (n) => n.kind === 'in', scope: 'INCOME' },
  spent: { code: 'INI-02.b', testId: 'kpi-despesas', color: FLOW_COLORS.out, match: (n) => n.kind === 'out', scope: 'EXPENSE' },
  saved: { code: 'INI-02.c', testId: 'kpi-guardado', color: FLOW_COLORS.save, match: (n) => n.kind === 'save' },
  invested: {
    code: 'INI-02.d',
    testId: 'kpi-investimentos',
    color: FLOW_COLORS.invest,
    match: (n) => n.kind === 'invest',
    scope: 'INVESTMENTS',
  },
  card: { code: 'INI-02.f', testId: 'kpi-cartao', color: FLOW_COLORS.out, match: (n) => n.isPending === true },
  leftover: { code: 'INI-02.e', testId: 'kpi-resultado', color: FLOW_COLORS.other, match: (n) => n.kind === 'other' },
};

/** Transactions listed in a hover before they are summed up. */
const SHOWN = 3;

const NONE: ReadonlySet<string> = new Set();

export function HomePage() {
  const {
    state,
    selectedMonth,
    periodStart,
    availableMonths,
    privacyMode: masked,
    navigateToTransactions,
  } = useFinance();
  const { bind, show, hide } = useHoverTip();
  const today = todayIso();
  const currentYear = today.slice(0, 4);
  const isFuture = selectedMonth > today.slice(0, 7);
  /** Several months seen as one; the strip then has one bar per month instead of per day. */
  const months = useMemo(
    () => (periodStart ? listMonths(periodStart, selectedMonth) : null),
    [periodStart, selectedMonth]
  );
  const period = `${periodStart ?? ''}|${selectedMonth}`;
  const lastStep = months ? months.length : getFlowLastDay(selectedMonth, today);

  const [picked, setPicked] = useState<{ period: string; step: number | null; pace: Pace } | null>(null);
  /** A month that is over opens whole: its last day is a day like any other, and only stands out when chosen. */
  const isOver = !months && selectedMonth < today.slice(0, 7);
  const chosen = picked?.period === period ? picked.step : null;
  const day = chosen !== null ? Math.min(chosen, lastStep) : isOver ? null : lastStep;
  const step = day ?? lastStep;
  const pace = picked?.period === period ? picked.pace : 'change';
  const setStep = useCallback((next: number | null, how: Pace) => setPicked({ period, step: next, pace: how }), [period]);
  const isWhole = step === lastStep;
  const [view, setView] = useState<SpendingView>('RHYTHM');
  const [comparing, setComparing] = useState(false);
  const [focus, setFocus] = useState<ReadonlySet<string>>(NONE);

  /** Each day of the month is worked out once, however many times the strip goes over it. */
  const flowAt = useMemo(() => {
    const known = new Map<number, MoneyFlow>();
    return (day: number) => {
      const flow = known.get(day) ?? getMoneyFlow(state, selectedMonth, day, today);
      known.set(day, flow);
      return flow;
    };
  }, [state, selectedMonth, today]);
  const flow = useMemo(
    () => (months ? getMoneyFlowForRange(state, months[0], selectedMonth, months[step - 1], today) : flowAt(step)),
    [state, months, selectedMonth, step, today, flowAt]
  );
  const groups = useMemo(() => flow.groups.filter((g) => !g.view || g.view === view), [flow, view]);
  const previousMonth = shiftMonth(selectedMonth, -1);
  const canCompare = !months && availableMonths.includes(previousMonth);
  const previous = useMemo(
    () => (canCompare ? getMoneyFlow(state, previousMonth, undefined, today) : null),
    [state, canCompare, previousMonth, today]
  );
  /** The month before is always whole, so a month under way shows how much of it was already reached. */
  const rival = comparing ? previous : null;
  const rivalName = getMonthName(previousMonth);
  const shares = useMemo(() => {
    const map = new Map<string, number>();
    if (!rival) return map;
    for (const node of flow.nodes) {
      const past = getNodeBefore(rival, flow, node);
      if (past !== null) map.set(flowKey(node), node.amount / past);
    }
    return map;
  }, [rival, flow]);
  const news = useMemo(() => {
    const map = new Map<string, number>();
    if (months || (day === null && !rival)) return map;
    const before = rival ?? (step > 1 ? flowAt(step - 1) : null);
    for (const node of flow.nodes) {
      const past = rival && getNodeBefore(rival, flow, node);
      if (rival && past === null) continue;
      const change = past !== null ? Math.round((node.amount - past) * 100) / 100 : getNodeChange(before, flow, node);
      if (rival || change !== 0) map.set(flowKey(node), change);
    }
    const left = new Map(map);
    // What is new goes through the same groups as the rest of the node
    for (const group of groups) {
      const links = before?.groups.find((g) => g.id === group.id)?.links ?? [];
      for (const { nodeId, amount } of group.links) {
        const key = `${group.side}|${nodeId}`;
        const grown = amount - (links.find((link) => link.nodeId === nodeId)?.amount ?? 0);
        const limit = left.get(key) ?? 0;
        if (limit <= 0 || grown < 0.05) continue;
        map.set(linkKey(key, group.id), Math.min(limit, grown));
        left.set(key, limit - Math.min(limit, grown));
      }
    }
    return map;
  }, [months, flow, groups, flowAt, step, day, rival]);
  // Days are read ahead, one at a time, once the figure has settled: hovers need all of them
  useEffect(() => {
    if (months || isFuture) return;
    let day = 1;
    const next = () => {
      flowAt(day);
      day += 1;
      if (day <= lastStep) timer = window.setTimeout(next, 30);
    };
    let timer = window.setTimeout(next, PACE.change.ms + 200);
    return () => window.clearTimeout(timer);
  }, [months, isFuture, flowAt, lastStep]);
  const places = useMemo(() => getLeftoverPlaces(state, flow, today), [state, flow, today]);
  const [placesOpen, setPlacesOpen] = useState(false);
  const spending = useMemo(
    () =>
      months
        ? months.map((month) => getMonthlySummary(state, month, today).despesas)
        : getDailyOutflowsCalendar(state, selectedMonth).days.map((d) => d.expenseTotal),
    [state, months, selectedMonth, today]
  );
  const amountById = useMemo(
    () =>
      new Map(
        [...new Set([...(months ?? [selectedMonth]), ...flow.card.earlierMonths])]
          .flatMap((month) => classifyMonthTransactions(state, month))
          .map(({ tx, kind, amount }) => [tx.id, kind === 'REFUND' ? -amount : amount])
      ),
    [state, months, selectedMonth, flow.card.earlierMonths]
  );
  const txById = useMemo(() => new Map(state.transactions.map((tx) => [tx.id, tx])), [state.transactions]);

  useEffect(() => {
    setFocus(NONE);
    hide();
  }, [period, hide]);

  const target = useMemo(() => {
    const map = new Map(flow.nodes.map((node) => [flowKey(node), node.amount]));
    getDrawingOrder(flow.nodes, groups).forEach((node, i) => {
      map.set(presenceKey(flowKey(node)), 1);
      map.set(placeKey(flowKey(node)), i);
    });
    for (const group of groups) {
      map.set(presenceKey(group.id), 1);
      for (const { nodeId, amount } of group.links) map.set(linkKey(`${group.side}|${nodeId}`, group.id), amount);
    }
    for (const [key, change] of news) {
      map.set(presenceKey(newsKey(key)), 1);
      if (change > 0) map.set(newsKey(key), change);
    }
    for (const [key, value] of Object.entries(flow.totals)) map.set(`#${key}`, value);
    map.set('#card', Math.max(0, flow.card.later));
    return map;
  }, [flow, groups, news]);
  const values = useTweened(target, pace);

  const litDays = useMemo(() => {
    const days = new Set<number>();
    if (focus.size === 0) return days;
    const group = flow.groups.find((g) => focus.has(g.id));
    for (const item of group ? [group] : flow.nodes) {
      if (!focus.has(item.id)) continue;
      for (const id of item.transactionIds) {
        const date = txById.get(id)?.date;
        if (!date) continue;
        if (months) days.add(months.indexOf(date.slice(0, 7)) + 1);
        else if (date.startsWith(selectedMonth)) days.add(Number(date.slice(8, 10)));
      }
    }
    return days;
  }, [focus, flow, txById, selectedMonth, months]);

  const overLimit = useMemo(
    () => getBucketProgress(state, selectedMonth).buckets.filter((b) => b.bucket.kind === 'EXPENSE' && b.exceeded),
    [state, selectedMonth]
  );

  const leave = useCallback(() => {
    setFocus(NONE);
    hide();
  }, [hide]);

  const money = (value: number) => formatBRL(value, { masked });
  const tagIds = new Set(state.tags.map((tag) => tag.id));

  /** The few largest, and the sum of the others so the list always adds up. */
  const listTransactions = (ids: readonly string[], byTag = false, side: FlowNode['side'] = 'from'): TipRow[] => {
    // Spending with several tags is divided among them, and its id comes once for each
    const sums = new Map<string, number>();
    for (const id of ids) {
      const tx = txById.get(id);
      if (!tx) continue;
      const parts = byTag ? Math.max(1, tx.tagIds.filter((tag) => tagIds.has(tag)).length) : 1;
      sums.set(id, (sums.get(id) ?? 0) + (amountById.get(id) ?? getBankCashEffect(tx) * (side === 'from' ? 1 : -1)) / parts);
    }
    const all = [...sums]
      .map(([id, amount]) => ({ tx: txById.get(id)!, amount }))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    const shown = all.length <= SHOWN + 1 ? all : all.slice(0, SHOWN);
    const others = all.slice(shown.length);
    return [
      ...shown.map(({ tx, amount }) => ({ date: formatDateBR(tx.date), label: tx.description, amount })),
      ...(others.length > 0
        ? [{ label: `mais ${others.length}`, amount: others.reduce((sum, item) => sum + item.amount, 0) }]
        : []),
    ];
  };

  /** Which company paid, when and on how many shares; then what each account earned. */
  const listOutsideIncome = (ids: readonly string[]): TipRow[] => {
    const { payments, interest } = getOutsideIncome(state, ids);
    const nameOf = (id: string) => {
      const account = state.accounts.find((a) => a.id === id);
      return account ? getAccountName(state.accounts, account) : 'Conta';
    };
    return [
      ...payments.flatMap(({ tx, ticker, company, kind, quantity, amount }) => [
        {
          date: formatDateBR(tx.date),
          label: company ? `${company} (${ticker})` : (ticker ?? 'Ação não informada'),
          amount,
        },
        { label: kind, text: nameOf(tx.accountId), part: true },
        ...(quantity ? [{ label: 'Pago sobre', text: quantity === 1 ? '1 ação' : `${quantity} ações`, part: true }] : []),
      ]),
      ...interest.flatMap(({ accountId, amount, days }) => [
        { label: `${nameOf(accountId)}`, amount },
        { label: 'O banco pagou em', text: days === 1 ? '1 dia' : `${days} dias`, part: true },
      ]),
    ];
  };

  const earlierName =
    flow.card.earlierMonths.length === 1 ? getMonthName(flow.card.earlierMonths[0]) : 'meses anteriores';

  /** What only the screen can tell about a node; the rest of the hover is the same for all. */
  const explain = (node: FlowNode): { note?: string; rows: TipRow[] } => {
    if (node.id === 'x-DIVIDENDS' || node.id === 'x-INTEREST') return { note: node.note, rows: listOutsideIncome(node.transactionIds) };
    if (node.id === ACCOUNTS_NODE) return { note: node.note, rows: listAccountChanges(places, state.accounts) };
    if (node.id === 'in-YIELD') {
      const sums = new Map<string, number>();
      for (const month of listMonths(flow.from, flow.month)) {
        const until = months || isWhole ? today : `${month}-${String(flow.day).padStart(2, '0')}`;
        for (const item of getCofrinhoIncomeYieldItems(state, month, until)) {
          sums.set(item.cofrinhoId, (sums.get(item.cofrinhoId) ?? 0) + item.amount);
        }
      }
      const ahead =
        isWhole && flow.month === today.slice(0, 7)
          ? getCofrinhoYieldForecast(state, flow.month, today).reduce((sum, item) => sum + item.amount, 0)
          : 0;
      return {
        note: node.note,
        rows: [
          ...[...sums].flatMap(([id, amount]) =>
            amount >= 0.01 ? [{ label: state.cofrinhos?.find((c) => c.id === id)?.name ?? 'Cofrinho', amount }] : []
          ),
          ...(ahead >= 0.01 ? [{ label: 'Previsto até o fim do mês', amount: ahead }] : []),
        ],
      };
    }
    if (node.isPending) {
      const lines = flow.card.bills.map(({ dueDate, paidOn, amount }) => {
        const when = paidOn
          ? `pagos em ${formatDateBR(paidOn)}`
          : dueDate
            ? `${dueDate >= today ? 'vencem' : 'venceram'} em ${formatDateBR(dueDate)}`
            : 'sem vencimento informado';
        return flow.card.bills.length > 1 ? `${money(amount)} ${when}.` : `${when[0].toUpperCase()}${when.slice(1)}.`;
      });
      const isPaid = flow.card.bills.every((bill) => bill.paidOn);
      lines.push(isPaid ? 'Entraram nas tags quando a fatura foi paga.' : 'Entram nas tags quando a fatura for paga.');
      return { note: lines.join('\n'), rows: listTransactions(node.transactionIds) };
    }
    const over =
      node.kind === 'out' && !node.note && !months && isWhole
        ? overLimit.find(({ bucket }) => {
            const inBucket = node.transactionIds.filter((id) => txById.get(id)?.bucketId === bucket.id);
            return inBucket.length * 2 > node.transactionIds.length;
          })
        : undefined;
    const shares = groups.flatMap((g) =>
      g.view ? g.links.filter((link) => link.nodeId === node.id).map((link) => `${g.label}: ${money(link.amount)}`) : []
    );
    // The budget goes by the day of the purchase; this tells what makes the two differ
    const cardLines = [
      ...(shares.length > 1 ? shares : []),
      ...((node.card?.earlier ?? 0) >= 0.005 ? [`Inclui ${money(node.card!.earlier)} de ${earlierName}, pagos agora na fatura.`] : []),
      ...((node.card?.later ?? 0) >= 0.005 ? [`Mais ${money(node.card!.later)} estão em Gastos no cartão.`] : []),
    ];
    return {
      note:
        [over ? `${over.bucket.name} passou ${money(over.excess)} do limite do mês.` : node.note, ...cardLines]
          .filter(Boolean)
          .join('\n') || undefined,
      rows: node.parts ?? listTransactions(node.transactionIds, node.kind === 'out', node.side),
    };
  };

  /** How the node grew day by day, and on which days, the largest first. */
  const getGrowth = (node: FlowNode) => {
    if (months || step < 2) return null;
    const flows = Array.from({ length: step }, (_, i) => flowAt(i + 1));
    const changes = flows
      .map((day, i) => ({ day: day.day, amount: getNodeChange(i > 0 ? flows[i - 1] : null, day, node) }))
      .filter((change) => change.amount !== 0)
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    return { values: getNodeHistory(flows, node), changes };
  };

  /** Days that made up what was saved or invested, which has no transactions of its own to list. */
  const listDays = (node: FlowNode, changes: { day: number; amount: number }[]): TipRow[] => {
    const words = { save: ['Guardado', 'Retirado'], invest: ['Investido', 'Resgatado'] }[node.id];
    if (!words) return [];
    const [more, less] = node.side === 'to' ? words : [words[1], words[0]];
    const shown = changes.length <= SHOWN + 1 ? changes : changes.slice(0, SHOWN);
    const others = changes.slice(shown.length);
    const sum = (list: { amount: number }[]) => list.reduce((total, change) => total + change.amount, 0);
    const yielded = node.amount - sum(changes);
    return [
      ...shown.map(({ day, amount }) => ({
        date: formatDateBR(`${selectedMonth}-${String(day).padStart(2, '0')}`),
        label: amount > 0 ? more : less,
        amount,
      })),
      ...(others.length > 0 ? [{ label: `mais ${others.length}`, amount: sum(others) }] : []),
      ...(Math.abs(yielded) >= 0.01 ? [{ label: 'Rendimento', amount: yielded }] : []),
    ];
  };

  const describeRival = (now: number, past: number | null) =>
    past === null ? `Sem valor em ${rivalName}` : `${formatShare(now / past)} do total de ${rivalName}, ${money(past)}`;

  const pointNode = (node: FlowNode, at: Point) => {
    if (!focus.has(node.id) || focus.size > 1) setFocus(new Set([node.id]));
    const before = previous?.nodes.find((n) => n.id === node.id && n.side === node.side);
    const extra = months ? null : getWithoutExtra(flow, node, state.preferences.referenceMonthlyIncome);
    const { note, rows } = explain(node);
    const growth = getGrowth(node);
    const action = node.filter
      ? months && !node.filter.only
        ? `Clique para ver os lançamentos de ${getMonthName(selectedMonth)}.`
        : 'Clique para ver os lançamentos.'
      : node.id === ACCOUNTS_NODE
        ? 'Clique para ver conta por conta.'
        : undefined;
    show(
      <>
        <TipContent
          amount={node.amount}
          title={node.label}
          note={note}
          compare={
            rival
              ? describeRival(node.amount, getNodeBefore(rival, flow, node))
              : isWhole && before && node.id !== 'out-REST'
              ? `Em ${getMonthName(previousMonth)}: ${money(before.amount)}`
              : undefined
          }
          chart={
            growth && (
              <GrowthLine
                key={`${period}|${step}|${flowKey(node)}`}
                values={growth.values}
                days={growth.changes.map((change) => change.day)}
                color={getNodeColor(node)}
              />
            )
          }
          rows={rows.length > 0 || !growth ? rows : listDays(node, growth.changes)}
          action={extra ? undefined : action}
          masked={masked}
        />
        {extra && (
          <TipContent
            masked={masked}
            rows={[
              { label: 'Tudo o que entrou', amount: extra.income },
              { label: 'Sem este valor', amount: extra.without },
              ...(extra.reference !== null
                ? [{ label: 'Sua renda de um mês comum', amount: extra.reference }]
                : []),
            ]}
            action={action}
          />
        )}
      </>,
      at
    );
  };

  const pointGroup = (group: FlowGroup, at: Point) => {
    if (!focus.has(group.id)) setFocus(new Set([group.id, ...group.links.map((link) => link.nodeId)]));
    const amountIn = (f: MoneyFlow | null) => f?.groups.find((g) => g.id === group.id)?.amount ?? 0;
    const before = amountIn(previous);
    // The yield comes a little every day: its line would tell nothing
    const values =
      months || step < 2 || group.id === 'g-INVEST' ? null : Array.from({ length: step }, (_, i) => amountIn(flowAt(i + 1)));
    show(
      <TipContent
        amount={group.amount}
        title={group.label}
        note={group.note}
        compare={rival ? describeRival(group.amount, amountIn(rival) || null) : isWhole && before > 0 ? `Em ${getMonthName(previousMonth)}: ${money(before)}` : undefined}
        chart={
          values && (
            <GrowthLine
              key={`${period}|${step}|${group.id}`}
              values={values}
              days={values
                .map((value, i) => ({ day: i + 1, grown: Math.abs(value - (values[i - 1] ?? 0)) }))
                .filter(({ grown }) => grown >= 0.05)
                .sort((a, b) => b.grown - a.grown)
                .map(({ day }) => day)}
              color={GROUP_COLORS[group.id]}
            />
          )
        }
        rows={[...group.links].sort((a, b) => b.amount - a.amount).map(({ nodeId, amount }) => ({
          label: flow.nodes.find((n) => n.id === nodeId && n.side === group.side)?.label ?? '',
          amount,
        }))}
        action={group.filter && 'Clique para ver os lançamentos.'}
        masked={masked}
      />,
      at
    );
  };

  const pointFigure = (figure: Figure) => {
    const nodes = flow.nodes.filter(FIGURES[figure].match);
    setFocus(new Set(nodes.map((n) => n.id)));
    if (figure !== 'leftover') return null;
    const { income, spent, saved, invested, leftover } = flow.totals;
    return (
      <div data-testid="home-leftover-breakdown">
        <TipContent
          masked={masked}
          title={leftover < 0 ? 'Quanto faltou' : 'Quanto sobrou'}
          rows={[
            { label: 'Entrou', amount: income },
            { label: 'Gasto', amount: -spent },
            ...(saved !== 0 ? [{ label: 'Guardado', amount: -saved }] : []),
            ...(invested !== 0 ? [{ label: 'Investido', amount: -invested }] : []),
            ...(flow.card.later !== 0 ? [{ label: 'Ainda no cartão', amount: flow.card.later }] : []),
            ...(flow.card.earlier !== 0
              ? [{ label: `Compras de ${earlierName}`, amount: -flow.card.earlier }]
              : []),
            { label: leftover < 0 ? 'Faltou' : 'Sobrou', amount: leftover, total: true },
          ]}
        />
        <LeftoverPlacesTip places={places} />
      </div>
    );
  };

  const title = getMonthTitle(selectedMonth, currentYear);
  const sentence = getHomeSentence(flow, currentYear);

  return (
    <div>
      <section>
        <div className="min-w-0">
          <Headline as="h1" data-ref="INI-01" className={PAGE_HEADLINE}>
            <Phrases text={isFuture ? `${title[0].toUpperCase()}${title.slice(1)} ainda não chegou.` : getHomeHeadline(flow)} />
          </Headline>
          <Lead className="mt-4" data-ref="INI-02">
            {isFuture ? <FutureText /> : sentence.map((part, i) => {
              if (typeof part === 'string') {
                // Punctuation right after a figure stays on its line
                return i > 0 && /^[.,]/.test(part) ? part.slice(1) : part;
              }
              const { code, testId, color, scope } = FIGURES[part.value];
              const next = sentence[i + 1];
              const mark = typeof next === 'string' && /^[.,]/.test(next) ? next[0] : '';
              const tip = bind(() => pointFigure(part.value));
              return (
                <span key={part.value} className="whitespace-nowrap">
                  <InlineFigure
                    color={color}
                    data-testid={testId} data-ref={code}
                    active={focus.size > 0 && flow.nodes.every((n) => focus.has(n.id) === FIGURES[part.value].match(n))}
                    onPointerEnter={() => pointFigure(part.value)}
                    onPointerMove={part.value === 'leftover' ? tip.onPointerMove : undefined}
                    onPointerLeave={leave}
                    onFocus={part.value === 'leftover' ? tip.onFocus : () => pointFigure(part.value)}
                    onBlur={leave}
                    onClick={
                      part.value === 'leftover'
                        ? () => {
                            leave();
                            setPlacesOpen(true);
                          }
                        : scope &&
                          (() =>
                            navigateToTransactions({
                              flowScope: scope,
                              month: selectedMonth,
                              includeInternal: false,
                              includeHidden: false,
                            }))
                    }
                  >
                    {formatBRL(Math.abs(values.get(`#${part.value}`) ?? 0), { masked })}
                  </InlineFigure>
                  {mark}
                </span>
              );
            })}
          </Lead>
          <PendingReviews />
          <SetupToFinish />
            <TagsToSuggest />
          <CofrinhosToReview />
          <AuditWarning />
        </div>
      </section>
      <LeftoverWindow
        open={placesOpen}
        onClose={() => setPlacesOpen(false)}
        places={places}
        period={flow.from === flow.month ? getMonthName(flow.month) : `${getMonthName(flow.from)} a ${getMonthName(flow.month)}`}
        isCurrent={flow.month === today.slice(0, 7) && flow.day === flow.lastDay}
      />

      {isFuture ? (
        <div className="h-10" />
      ) : (
        <>
          <div className="mt-2 flex justify-end gap-6">
            {isOver && day !== null && (
              <button
                type="button"
                data-ref="INI-04.c"
                data-testid="whole-month"
                className="flex min-h-8 items-center text-sm text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
                onClick={() => {
                  leave();
                  setStep(null, 'change');
                }}
              >
                Ver o mês inteiro
              </button>
            )}
            {canCompare && (
              <button
                type="button"
                data-ref="INI-03.g"
                data-testid="flow-compare"
                aria-pressed={comparing}
                className={cn(
                  'flex min-h-8 items-center gap-2 text-sm transition-colors hover:text-[var(--text-primary)]',
                  comparing ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'
                )}
                onClick={() => {
                  leave();
                  setStep(day, 'change');
                  setComparing(!comparing);
                }}
              >
                {comparing ? <X size={14} aria-hidden /> : <TrendingUp size={14} aria-hidden />}
                {comparing ? `% do total de ${rivalName}` : 'Comparar com o mês anterior'}
              </button>
            )}
            <button
              type="button"
              data-ref="INI-03.f"
              data-testid="flow-view"
              className="flex min-h-8 items-center gap-2 text-sm text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
              onClick={() => {
                leave();
                setStep(day, 'change');
                setView(view === 'RHYTHM' ? 'METHOD' : 'RHYTHM');
              }}
            >
              <ArrowLeftRight size={14} aria-hidden />
              {view === 'RHYTHM' ? 'Ver à vista e cartão' : 'Ver o que é recorrente'}
            </button>
          </div>
          <div className="mb-4 mt-1">
            <FlowFigure
              flow={flow}
              values={values}
              news={news}
              shares={shares}
              newsSince={rival ? `do total de ${rivalName}` : `no dia ${flow.day}`}
              focus={focus}
              masked={masked}
              onPoint={pointNode}
              onLeave={leave}
              onPointGroup={pointGroup}
              onSelectGroup={(group) => {
                if (!group.filter) return;
                hide();
                navigateToTransactions({ ...group.filter, month: selectedMonth });
              }}
              onSelect={(node) => {
                hide();
                if (node.id === ACCOUNTS_NODE) setPlacesOpen(true);
                else if (node.filter) navigateToTransactions({ ...node.filter, month: selectedMonth });
              }}
            />
          </div>

          <DayStrip
            key={months ? 'months' : 'days'}
            spending={spending}
            months={months?.map((month) => getMonthName(month).slice(0, 3))}
            day={day}
            lastDay={lastStep}
            litDays={litDays}
            onDay={setStep}
            onWhole={isOver ? () => setStep(null, 'change') : undefined}
            onPointDay={(n, at) =>
              show(
                <TipContent
                  amount={spending[n - 1]}
                  title={months ? `Gastos de ${getMonthTitle(months[n - 1], currentYear)}` : `Gastos do dia ${n}`}
                  action={
                    n === day
                      ? isOver
                        ? 'Clique para ver o mês inteiro.'
                        : undefined
                      : n === lastStep && isOver
                        ? 'Clique para ver o que é novo neste dia.'
                        : `Clique para ver ${months ? 'o período' : 'o mês'} só até aqui.`
                  }
                  masked={masked}
                />,
                at
              )
            }
            onLeave={hide}
          />
        </>
      )}

      <Facts />
    </div>
  );
}

/** Only there when the numbers above cannot be trusted as they are. */
function AuditWarning() {
  const { state, setActiveRoute } = useFinance();
  const { bind, hide } = useHoverTip();
  const failed = useMemo(() => runRecentAudit(state).checks.filter((c) => c.status === 'FAIL'), [state]);
  if (failed.length === 0) return null;
  return (
    <button
      type="button"
      data-testid="home-audit-warning" data-ref="INI-06"
      className="mt-3 min-h-8 text-left text-sm text-[var(--semantic-expense)] underline underline-offset-4"
      onClick={() => {
        hide();
        requestSettingsTab('preferencias');
        setActiveRoute('settings');
      }}
      {...bind(
        <TipContent title={failed.map((c) => c.title).join(', ')} action="Clique para ver a conferência das contas." />
      )}
    >
      {failed.length === 1 ? 'Uma conferência das contas não fecha.' : `${failed.length} conferências das contas não fecham.`}
    </button>
  );
}

/** A month that has not arrived: only what is already known of it. */
function FutureText() {
  const { state, selectedMonth, privacyMode: masked } = useFinance();
  const month = useMemo(
    () => getMonthTimeline(state, selectedMonth).find((m) => m.month === selectedMonth),
    [state, selectedMonth]
  );
  const [bill] = month?.bills ?? [];
  const forecast = month?.yieldForecast ?? 0;
  return (
    <>
      {month && month.billsTotal > 0
        ? `No cartão, ${formatBRL(month.billsTotal, { masked })} já estão comprados${
            month.bills.length === 1 && bill.dueDate ? ` e vencem em ${formatDateBR(bill.dueDate)}` : ''
          }.`
        : 'Nenhuma compra no cartão vence nele por enquanto.'}
      {forecast >= 0.01 && ` Os cofrinhos devem render cerca de ${formatBRL(forecast, { masked })}.`}
    </>
  );
}

function PendingReviews() {
  const { state, navigateToTransactions } = useFinance();
  const count = useMemo(() => getPendingTransactions(state).length, [state]);
  if (count === 0) return null;
  return (
    <button
      type="button"
      data-ref="INI-07"
      onClick={() => navigateToTransactions({ needsReview: true })}
      className="mt-3 min-h-8 text-left text-sm text-[var(--text-secondary)] underline decoration-dotted underline-offset-4 hover:text-[var(--text-primary)]"
    >
      {count === 1 ? '1 lançamento espera' : `${count} lançamentos esperam`} a sua confirmação.
    </button>
  );
}

/** From here on, spending without a tag leaves the diagram with nothing to tell. */
const MANY_WITHOUT_TAG = 10;

function SetupToFinish() {
  const { state, setSetupStatus } = useFinance();
  if (state.setup !== 'LATER') return null;
  return (
    <button
      type="button"
      data-ref="INI-10"
      data-testid="setup-resume"
      onClick={() => setSetupStatus('PENDING')}
      className="mt-3 block min-h-8 text-left text-sm text-[var(--text-secondary)] underline decoration-dotted underline-offset-4 hover:text-[var(--text-primary)]"
    >
      Falta conferir as sugestões de tags, contas fixas e limites.
    </button>
  );
}

function TagsToSuggest() {
  const { state, navigateToTransactions } = useFinance();
  const count = useMemo(() => countSuggested(getTagSuggestions(state)), [state]);
  // The setup already asks about them
  if (count < MANY_WITHOUT_TAG || state.setup === 'LATER') return null;
  return (
    <button
      type="button"
      data-ref="INI-09"
      data-testid="tags-to-suggest"
      onClick={() => navigateToTransactions({})}
      className="mt-3 block min-h-8 text-left text-sm text-[var(--text-secondary)] underline decoration-dotted underline-offset-4 hover:text-[var(--text-primary)]"
    >
      {count} gastos sem tag têm a categoria do banco.
    </button>
  );
}

function CofrinhosToReview() {
  const { state, setActiveRoute } = useFinance();
  const waiting = useMemo(() => getCofrinhosToReview(state), [state]);
  const succession = useMemo(() => getCofrinhoSuccessions(state)[0], [state]);
  if (waiting.length === 0) return null;
  const nameOf = (id: string) => state.cofrinhos?.find((c) => c.id === id)?.name;
  return (
    <button
      type="button"
      data-ref="INI-08"
      data-testid="cofrinhos-to-review"
      onClick={() => setActiveRoute('yields')}
      className="mt-3 block min-h-8 text-left text-sm text-[var(--text-secondary)] underline decoration-dotted underline-offset-4 hover:text-[var(--text-primary)]"
    >
      {succession
        ? `${nameOf(succession.oldId)} parece ter virado ${nameOf(succession.newId)}. Confira.`
        : waiting.length === 1
          ? `${waiting[0].name} espera a sua conferência.`
          : `${waiting.length} cofrinhos esperam a sua conferência.`}
    </button>
  );
}

function Facts() {
  const { state, privacyMode: masked, setActiveRoute, navigateToTransactions } = useFinance();
  const { bind, hide } = useHoverTip();
  const today = todayIso();
  const facts = useMemo(() => getHomeFacts(state, today), [state, today]);
  const { worth, bill, billBefore, runway, runwayBefore, spent, spentBefore } = facts;
  const essential = runway?.essential;
  const next = shiftMonth(today.slice(0, 7), 1);
  const nextInstallment = essential?.installments.get(next) ?? 0;
  const essentialNext = (essential?.bills ?? []).reduce((sum, b) => sum + b.monthly, nextInstallment);
  const money = (value: number) => formatBRL(value, { masked });
  const months = (covers: number) =>
    masked ? '•••' : `${covers.toLocaleString('pt-BR')} ${covers < 2 ? 'mês' : 'meses'}`;
  const change = (now: number, before: number | null | undefined) =>
    masked ? null : (getChangeText(now, before) ?? `sem comparação com ${COMPARE_DAYS} dias atrás`);
  const since = `Em ${formatDateBR(facts.since)}`;
  const go = (action: () => void) => () => {
    hide();
    action();
  };

  return (
    <FactRow data-ref="INI-05" className="mt-1">
      <Fact
        data-testid="home-net-worth" data-ref="INI-05.a"
        value={money(worth.netWorth)}
        label="de patrimônio hoje"
        compare={change(worth.netWorth, facts.worthBefore)}
        onClick={go(() => setActiveRoute('investments'))}
        {...bind(
          <>
            <TipContent
              masked={masked}
              title="Como se forma"
              rows={[
                { label: 'Cofrinhos', amount: worth.assets.reserves },
                { label: 'Bolsa', amount: worth.assets.investments },
                { label: 'Saldo em contas', amount: worth.assets.checkingAndSavings },
                ...(worth.liabilities.cardDebts
                  ? [{ label: 'Cartão, com parcelas futuras', amount: -worth.liabilities.cardDebts }]
                  : []),
                ...(worth.liabilities.loanDebts
                  ? [{ label: 'Dívidas', amount: -worth.liabilities.loanDebts }]
                  : []),
                { label: 'Patrimônio', amount: worth.netWorth, total: true },
              ]}
            />
            <div className="mt-3">
              <TipContent
                masked={masked}
                note={
                  facts.worthMissing
                    ? WORTH_MISSING[facts.worthMissing]
                    : 'O valor de 30 dias atrás é refeito com os lançamentos, o preço das ações no dia e o rendimento estimado.'
                }
                rows={facts.worthBefore !== null ? [{ label: since, amount: facts.worthBefore }] : []}
              />
            </div>
          </>
        )}
      />
      {bill && (
        <Fact
          data-testid="home-next-bill" data-ref="INI-05.b"
          value={money(bill.remainingAmount)}
          label={bill.dueDateKnown ? `de fatura, que vence em ${formatDateBR(bill.dueDate)}` : 'na fatura aberta do cartão'}
          compare={change(bill.remainingAmount, billBefore?.remainingAmount)}
          onClick={go(() => setActiveRoute('invoices'))}
          {...bind(
            <TipContent
              masked={masked}
              title="Próxima fatura a pagar"
              note={
                billBefore
                  ? `${since}, era a fatura ${billBefore.dueDateKnown ? `de ${formatDateBR(billBefore.dueDate)}` : 'anterior'}, com o que já tinha entrado nela.`
                  : `${since}, não havia fatura a pagar.`
              }
              rows={[
                ...(billBefore ? [{ label: since, amount: billBefore.remainingAmount }] : []),
                { label: 'Hoje', amount: bill.remainingAmount },
              ]}
            />
          )}
        />
      )}
      {spent > 0 && (
        <Fact
          data-testid="home-daily-spending" data-ref="INI-05.c"
          value={money(spent / COMPARE_DAYS)}
          label={`gastos por dia, nos últimos ${COMPARE_DAYS} dias`}
          compare={change(spent, spentBefore)}
          onClick={go(() => setActiveRoute('budget'))}
          {...bind(
            <TipContent
              masked={masked}
              title={`Gasto de ${COMPARE_DAYS} dias dividido por ${COMPARE_DAYS}`}
              rows={[
                ...(spentBefore !== null ? [{ label: `${COMPARE_DAYS} dias até ${formatDateBR(facts.since)}`, amount: spentBefore }] : []),
                { label: `${COMPARE_DAYS} dias até hoje`, amount: spent },
              ]}
            />
          )}
        />
      )}
      {runway && (
        <Fact
          data-testid="home-runway" data-ref="INI-05.d"
          value={months(essential ? essential.covers : runway.covers)}
          label={
            essential
              ? 'nos cofrinhos, só com o essencial'
              : 'de gastos cabem nos seus cofrinhos'
          }
          compare={
            essential
              ? change(essential.covers, runwayBefore?.essential?.covers)
              : change(runway.balance / runway.monthlySpending, runwayBefore && runwayBefore.balance / runwayBefore.monthlySpending)
          }
          onClick={go(() => navigateToTransactions({ tab: 'recurrence' }))}
          {...bind(
            <>
              {essential && (
                <div className="mb-3">
                  <TipContent
                    masked={masked}
                    title="Só o essencial, por mês"
                    note={essential.installments.size > 0 || essential.bills.some((b) => b.endsOn) ? 'O que tem fim para de contar quando acaba.' : undefined}
                    rows={[
                      ...essential.bills.slice(0, ESSENTIAL_ROWS).map((b) => ({
                        label: b.endsOn ? `${b.name}, até ${formatMonthShort(b.endsOn)}` : b.name,
                        amount: b.monthly,
                      })),
                      ...(essential.bills.length > ESSENTIAL_ROWS
                        ? [{
                            label: `Mais ${essential.bills.length - ESSENTIAL_ROWS}`,
                            amount: essential.bills.slice(ESSENTIAL_ROWS).reduce((sum, b) => sum + b.monthly, 0),
                          }]
                        : []),
                      ...(nextInstallment > 0
                        ? [{ label: `Parcelas no cartão, até ${formatMonthShort([...essential.installments.keys()].at(-1)!)}`, amount: nextInstallment }]
                        : []),
                      { label: 'Total no próximo mês', amount: essentialNext, total: true },
                    ]}
                  />
                </div>
              )}
              <TipContent
                masked={masked}
                title={essential ? 'No ritmo de hoje' : 'Saldo dividido pelo gasto de um mês'}
                rows={[
                  { label: 'Seus cofrinhos', amount: runway.balance },
                  {
                    label: `Gasto médio de ${runway.months.map((m) => getMonthName(m).slice(0, 3)).join(', ')}`,
                    amount: runway.monthlySpending,
                  },
                  ...(essential ? [{ label: 'Seus cofrinhos duram', text: months(runway.covers), total: true }] : []),
                  ...(runwayBefore && !essential ? [{ label: `${since}, cabiam`, text: months(runwayBefore.covers) }] : []),
                ]}
                action={essential ? 'Clique para ver as recorrências.' : 'Marque o que é essencial em Recorrência para ver quanto dura só com isso.'}
              />
            </>
          )}
        />
      )}
    </FactRow>
  );
}

const ESSENTIAL_ROWS = 5;

const WORTH_MISSING = {
  HISTORY: 'Os lançamentos não chegam a 30 dias atrás.',
  PRICES: 'Faltam os preços das ações de 30 dias atrás. Sincronize para buscar.',
  DEBTS: 'O app não sabe quanto você devia há 30 dias.',
};
