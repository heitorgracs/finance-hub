import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { LeftoverPlacesTip, LeftoverWindow } from '../components/accounts/LeftoverWindow';
import { BarLegend, BucketRow, UnassignedRow } from '../components/budget/BucketRows';
import { BucketEditor } from '../components/budget/BucketEditor';
import { UnassignedList } from '../components/budget/UnassignedList';
import { useExplain } from '../components/budget/useExplain';
import { Button } from '../components/ui/DataTableControls';
import { TipContent, useHoverTip, type TipRow } from '../components/ui/HoverTip';
import { AnimatedCurrency } from '../components/ui/MotionPrimitives';
import { InlineFigure, PageHeader } from '../components/ui/PageHeader';
import { getBucketProgress, getCreditCardInvoices, type BucketProgressItem } from '../domain/calculations';
import { todayIso } from '../domain/localDate';
import {
  formatShare,
  getBudgetHeadline,
  getBudgetSentence,
  getLargestTransactions,
  getLimitCrossing,
  getLimitNote,
  getMonthPace,
  getBudgetLeftover,
  isClosedMonth,
  NEGLIGIBLE,
} from '../domain/stories/budget';
import { getLeftoverPlaces } from '../domain/leftoverPlaces';
import { getCardCarry, getMoneyFlow } from '../domain/moneyFlow';
import { getMonthName } from '../domain/narrative';
import type { BudgetBucket } from '../domain/types';
import { useTweened } from '../hooks/useTweened';
import { useFinance } from '../store/FinanceContext';
import { formatBRL, formatDateBR } from '../utils/format';
import { MonthTimeline } from '../components/ui/MonthTimeline';

const FIGURE_COLORS = {
  spent: 'var(--semantic-expense)',
  limit: 'var(--text-primary)',
  card: 'var(--semantic-expense)',
  leftover: 'var(--flow-other)',
};

export function BudgetPage() {
  const {
    state,
    selectedMonth,
    setSelectedMonth,
    privacyMode: masked,
    setActiveRoute,
    navigateToTransactions,
    deleteBucket,
  } = useFinance();
  const { hide } = useHoverTip();
  const explain = useExplain();
  const today = todayIso();
  const closed = isClosedMonth(selectedMonth, today);
  const pace = getMonthPace(selectedMonth, today);

  const [active, setActive] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; bucket: BudgetBucket | null }>({ open: false, bucket: null });

  const progress = useMemo(() => getBucketProgress(state, selectedMonth, today), [state, selectedMonth, today]);
  const card = useMemo(
    () => getCardCarry(state, `${selectedMonth}-01`, closed ? `${selectedMonth}-31` : today, today),
    [state, selectedMonth, closed, today]
  );
  const flow = useMemo(() => getMoneyFlow(state, selectedMonth, undefined, today), [state, selectedMonth, today]);
  const places = useMemo(() => getLeftoverPlaces(state, flow, today), [state, flow, today]);
  const [placesOpen, setPlacesOpen] = useState(false);
  /** The whole bill this month's purchases are in, while it can still grow. */
  const nextBill = useMemo(() => {
    if (closed || card.bills.length !== 1) return null;
    const { dueDate, amount } = card.bills[0];
    const total = getCreditCardInvoices(state, selectedMonth, today)
      .flatMap((group) => group.allBills)
      .filter((bill) => bill.dueDate === dueDate)
      .reduce((sum, bill) => sum + bill.remainingAmount, 0);
    return total - amount > 0.05 ? { total, others: total - amount } : null;
  }, [state, selectedMonth, closed, today, card]);
  const spending = progress.buckets.filter((b) => b.bucket.kind === 'EXPENSE');
  const investing = progress.buckets.filter((b) => b.bucket.kind === 'INVESTMENT');
  const limitNote = getLimitNote(progress, state.preferences.budgetMode, today, (v) => formatBRL(v, { masked }));

  useEffect(() => {
    setActive(null);
    hide();
  }, [selectedMonth, hide]);

  // Every bar and limit as a part of the same scale, so they move together when the month changes.
  const target = useMemo(() => {
    const scale = Math.max(
      progress.uncategorizedTotal,
      ...progress.buckets.flatMap((b) => [b.actualAmount, b.targetAmount]),
      1
    );
    const map = new Map([['none', progress.uncategorizedTotal / scale]]);
    for (const { bucket, actualAmount, targetAmount } of progress.buckets) {
      map.set(`a:${bucket.id}`, Math.max(0, actualAmount) / scale);
      map.set(`t:${bucket.id}`, targetAmount / scale);
    }
    return map;
  }, [progress]);
  const values = useTweened(target);

  const largest = (ids: readonly string[]): TipRow[] =>
    getLargestTransactions(state, selectedMonth, ids).map(({ tx, amount }) => ({
      label: `${formatDateBR(tx.date)}  ${tx.description}`,
      amount,
    }));

  const bucketTip = (item: BucketProgressItem) => {
    const { bucket, actualAmount, targetAmount } = item;
    const isSpending = bucket.kind === 'EXPENSE';
    const share = progress.effectiveIncome > 0 ? (targetAmount / progress.effectiveIncome) * 100 : bucket.targetPercent;
    const parts: TipRow[] = [
      {
        label: `${isSpending ? 'Limite' : 'Meta'}: ${formatShare(state.preferences.budgetMode === 'PERCENT' ? bucket.targetPercent : share)} da renda`,
        amount: targetAmount,
      },
    ];
    if (!isSpending && Math.abs(item.cofrinhosNetFlow) >= NEGLIGIBLE) {
      parts.push({ label: 'Em cofrinhos', amount: item.cofrinhosNetFlow }, { label: 'Na bolsa', amount: item.bolsaNetFlow });
    }
    if (!isSpending && item.resgates >= NEGLIGIBLE) parts.push({ label: 'Resgates já descontados', amount: item.resgates });
    if (isSpending && item.exceeded) {
      const crossing = getLimitCrossing(state, selectedMonth, item.transactionIds, targetAmount);
      parts.push({ label: 'Passou', amount: item.excess });
      if (crossing) parts.push({ label: 'O limite acabou em', text: formatDateBR(crossing.date) });
    } else if (isSpending && pace && targetAmount > 0) {
      parts.push({ label: `Pelo ritmo do mês, até o dia ${pace.day}`, amount: targetAmount * pace.fraction });
    }
    const rows = largest(item.transactionIds);
    return (
      <>
        <TipContent
          masked={masked}
          amount={isSpending ? actualAmount : Math.abs(actualAmount)}
          title={`${isSpending ? 'gastos em' : actualAmount < 0 ? 'saíram de' : 'investidos em'} ${bucket.name}`}
          facts={[
            targetAmount > 0 && actualAmount > 0 && `${Math.round(item.usagePercent)}% ${isSpending ? 'do limite' : 'da meta'}`,
            `${item.transactionCount} ${item.transactionCount === 1 ? 'lançamento' : 'lançamentos'}`,
          ]}
          rows={parts}
        />
        <TipContent masked={masked} rows={rows} action="Clique para ver os lançamentos." />
      </>
    );
  };

  const figureTip = (figure: 'spent' | 'limit' | 'card' | 'leftover') => {
    if (figure === 'card') {
      const [bill] = card.bills;
      return (
        <TipContent
          masked={masked}
          amount={card.later}
          title={`Comprado em ${getMonthName(selectedMonth)}, pago depois`}
          note="Já conta nos limites deste mês. O dinheiro só sai quando a fatura é paga."
          rows={
            nextBill
              ? [
                  { label: `Compras de ${getMonthName(selectedMonth)}`, amount: card.later },
                  { label: 'Parcelas que ainda entram', amount: nextBill.others },
                  { label: `Fatura de ${formatDateBR(bill.dueDate)}`, amount: nextBill.total, total: true },
                ]
              : card.bills.map((b) => ({
                  label: b.dueDate ? `Fatura de ${formatDateBR(b.dueDate)}` : 'Vencimento não informado',
                  amount: b.amount,
                }))
          }
          action="Clique para ver as compras."
        />
      );
    }
    if (figure === 'limit') {
      return (
        <TipContent
          masked={masked}
          title="Soma dos limites de gasto"
          note={limitNote}
          rows={spending.map((b) => ({ label: b.bucket.name, amount: b.targetAmount }))}
        />
      );
    }
    if (figure === 'spent') {
      return (
        <TipContent
          masked={masked}
          title="Onde foi gasto"
          rows={[
            ...spending.filter((b) => b.actualAmount !== 0).map((b) => ({ label: b.bucket.name, amount: b.actualAmount })),
            ...(progress.uncategorizedTotal !== 0 ? [{ label: 'Sem meta', amount: progress.uncategorizedTotal }] : []),
            ...(progress.unassignedRefunds !== 0
              ? [{ label: 'Estornos sem compra achada', amount: -progress.unassignedRefunds }]
              : []),
            { label: 'Gasto', amount: progress.totalExpenseActual, total: true },
          ]}
        />
      );
    }
    const { actualIncome, totalExpenseActual, totalInvestmentActual, guardado } = progress;
    const leftover = getBudgetLeftover(progress, card);
    return (
      <div data-testid="budget-equation">
        <TipContent
          masked={masked}
          title={leftover < 0 ? 'Quanto faltou' : 'Quanto sobrou'}
          rows={[
            { label: 'Entrou', amount: actualIncome },
            { label: 'Gasto', amount: -totalExpenseActual },
            ...(totalInvestmentActual !== 0
              ? [{ label: totalInvestmentActual < 0 ? 'Resgatado' : 'Investido', amount: -totalInvestmentActual }]
              : []),
            ...(guardado !== 0
              ? [{ label: guardado < 0 ? 'Retirado do guardado' : 'Guardado', amount: -guardado }]
              : []),
            ...(card.later !== 0 ? [{ label: 'Ainda no cartão', amount: card.later }] : []),
            ...(card.earlier !== 0
              ? [
                  {
                    label: `Compras de ${card.earlierMonths.length === 1 ? getMonthName(card.earlierMonths[0]) : 'meses anteriores'}`,
                    amount: -card.earlier,
                  },
                ]
              : []),
            { label: leftover < 0 ? 'Faltou' : 'Sobrou', amount: leftover, total: true },
          ]}
        />
        <LeftoverPlacesTip places={places} />
      </div>
    );
  };

  const sentence = getBudgetSentence(progress, card, today);
  const renderRow = (item: BucketProgressItem) => (
    <BucketRow
      key={item.bucket.id}
      item={item}
      values={values}
      closed={closed}
      pace={pace}
      masked={masked}
      dimmed={active !== null && active !== item.bucket.id}
      canDelete={state.buckets.length > 1}
      explain={(id) =>
        explain(id, () => bucketTip(item), {
          action: () => navigateToTransactions({ bucketId: item.bucket.id }),
          onActive: setActive,
        })
      }
      onEdit={(bucket) => setEditor({ open: true, bucket })}
      onDelete={deleteBucket}
    />
  );

  return (
    <div>
      <PageHeader
        title="Orçamento"
        code="ORC"
        headline={getBudgetHeadline(progress, today).map((part, i) =>
          typeof part === 'string' ? (
            part
          ) : (
            <AnimatedCurrency key={i} value={part.amount} masked={masked} className="whitespace-nowrap font-normal" />
          )
        )}
        detail={sentence.map((part, i) => {
          if (typeof part === 'string') return i > 0 && /^[.,:]/.test(part) ? part.slice(1) : part;
          const next = sentence[i + 1];
          return (
            <span key={part.value} className="whitespace-nowrap">
              <InlineFigure
                color={FIGURE_COLORS[part.value]}
                data-testid={`budget-figure-${part.value}`}
                {...explain(
                  `figure-${part.value}`,
                  () => figureTip(part.value),
                  part.value === 'leftover'
                    ? { action: () => setPlacesOpen(true) }
                    : part.value === 'card'
                      ? {
                          action: () =>
                            navigateToTransactions({
                              month: selectedMonth,
                              only: { label: 'Gastos no cartão', ids: card.bills.flatMap((bill) => bill.transactionIds) },
                            }),
                        }
                      : undefined
                )}
              >
                {formatBRL(part.amount, { masked })}
              </InlineFigure>
              {typeof next === 'string' && /^[.,:]/.test(next) ? next[0] : ''}
            </span>
          );
        })}
        aside={
          <MonthTimeline />
        }
      />

      {spending.length > 0 && (
        <section aria-labelledby="budget-spending" data-ref="ORC-03" className="mt-9">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-[var(--border-subtle)] pb-3">
            <h2 id="budget-spending" className="text-lg font-medium text-[var(--text-primary)]">
              Para gastar
            </h2>
            <BarLegend pace={pace} />
          </div>
          <ul className="pt-2">
            {spending.map(renderRow)}
            {progress.uncategorizedTotal > 0 && (
              <UnassignedRow
                amount={progress.uncategorizedTotal}
                value={values.get('none') ?? 0}
                          masked={masked}
                dimmed={active !== null && active !== 'none'}
                explain={(id) =>
                  explain(
                    id,
                    () => (
                      <TipContent
                        masked={masked}
                        amount={progress.uncategorizedTotal}
                        title="gastos ainda sem meta"
                        rows={largest(progress.uncategorizedTransactions.map((tx) => tx.id))}
                        action="Clique para ver os lançamentos."
                      />
                    ),
                    { action: () => navigateToTransactions({ bucketId: 'UNCATEGORIZED' }), onActive: setActive }
                  )
                }
              />
            )}
          </ul>
        </section>
      )}

      {investing.length > 0 && (
        <section aria-labelledby="budget-investing" data-ref="ORC-04" className="mt-7">
          <h2
            id="budget-investing"
            className="border-b border-[var(--border-subtle)] pb-3 text-lg font-medium text-[var(--text-primary)]"
          >
            Para investir
          </h2>
          <ul className="pt-2">{investing.map(renderRow)}</ul>
        </section>
      )}

      <div className="mt-5 flex flex-wrap gap-2.5" data-ref="ORC-05">
        <Button
          data-testid="add-bucket-btn" data-ref="ORC-05.a"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => setEditor({ open: true, bucket: null })}
        >
          Novo balde
        </Button>
        <Button variant="ghost" data-testid="adjust-goals-btn" data-ref="ORC-05.b" onClick={() => setActiveRoute('settings')}>
          Ajustar metas
        </Button>
      </div>

      <UnassignedList progress={progress} />

      <LeftoverWindow
        open={placesOpen}
        onClose={() => setPlacesOpen(false)}
        places={places}
        period={getMonthName(selectedMonth)}
        isCurrent={selectedMonth === today.slice(0, 7)}
      />

      <BucketEditor
        open={editor.open}
        bucket={editor.bucket}
        progress={progress}
        limitNote={limitNote}
        onClose={() => setEditor((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
