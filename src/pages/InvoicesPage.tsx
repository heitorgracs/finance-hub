import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { BillPurchases } from '../components/accounts/BillPurchases';
import { PurchaseTrial } from '../components/accounts/PurchaseTrial';
import { BillTimeline } from '../components/accounts/BillTimeline';
import { Story, type StoryFigure } from '../components/accounts/Story';
import { useInfoTip } from '../components/accounts/useInfoTip';
import { Button } from '../components/ui/DataTableControls';
import { TipContent } from '../components/ui/HoverTip';
import { InstitutionBadge, resolveInstitutionDisplay } from '../components/ui/InstitutionBadge';
import { EASE_OUT_EXPO } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';
import { getCreditCardInvoices, type CreditCardBillWithPayments } from '../domain/calculations';
import { todayIso } from '../domain/localDate';
import { getMonthName, getMonthTitle } from '../domain/narrative';
import {
  getBillAmount,
  getBillsStory,
  getBillTimeline,
  getNextBillMonth,
  type CardBill,
} from '../domain/stories/accounts';
import type { FinancialAccount } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { formatCardDays } from '../utils/billStatus';
import { cn, formatBRL, formatDateBR, formatPercent, formatSyncTimestampBR, shiftMonth } from '../utils/format';

const labelOf = (card: FinancialAccount) =>
  resolveInstitutionDisplay(card.institutionName, card.name, card.type, card.accentColor).accountLabel;

export function InvoicesPage() {
  const { state, selectedMonth, privacyMode: masked, setActiveRoute } = useFinance();
  const { bind, action } = useInfoTip();
  const reduced = useReducedMotion();
  const today = todayIso();
  const currentYear = today.slice(0, 4);

  const groups = useMemo(() => getCreditCardInvoices(state, selectedMonth, today), [state, selectedMonth, today]);
  const months = useMemo(() => getBillTimeline(groups, today), [groups, today]);
  const story = useMemo(() => getBillsStory(groups, today, labelOf), [groups, today]);

  /** A purchase that does not exist, to see its weight. */
  const [trying, setTrying] = useState({ price: 0, count: 10 });
  const [picked, setPicked] = useState<string | null>(null);
  const [openBills, setOpenBills] = useState<ReadonlySet<string>>(new Set());
  const [withIgnored, setWithIgnored] = useState<ReadonlySet<string>>(new Set());
  const month =
    months.find((m) => m.month === picked) ?? months.find((m) => m.month === getNextBillMonth(groups, today));

  const flip = (set: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>, id: string) =>
    set((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const selectMonth = (next: string) => {
    setPicked(next);
    setWithIgnored(new Set());
    setOpenBills(new Set(months.find((m) => m.month === next)?.bills.map(({ bill }) => bill.id)));
  };

  const future = months.filter((m) => m.kind === 'future' && m.amount > 0);
  const figures: Partial<Record<string, StoryFigure>> = {
    future: {
      color: 'var(--semantic-expense)',
      tip: (
        <TipContent
          masked={masked}
          title="Por mês de vencimento"
          rows={future.slice(0, 8).map((m) => ({ label: getMonthTitle(m.month, currentYear), amount: m.amount }))}
          note={future.length > 8 ? `E mais ${future.length - 8} meses.` : undefined}
        />
      ),
    },
  };
  // A month can hold one card's bill and another card's instalments, so the bars may add up to less
  const futureTotal = story.detail.find((p) => typeof p !== 'string' && p.figure === 'future');
  const barsTotal = future.reduce((sum, m) => sum + m.amount, 0);
  if (typeof futureTotal === 'object' && Math.abs(futureTotal.amount - barsTotal) > 0.05) delete figures.future;

  /** One line on where the bill stands. */
  const stateOf = (bill: CreditCardBillWithPayments): string => {
    if (bill.assumedPaidReason === 'NO_PAYMENT_DATA') return 'O banco não informou se foi paga';
    if (bill.assumedPaidReason === 'BEFORE_FIRST_PAYMENT') return 'Provavelmente paga';
    if (bill.status === 'PAID') return 'Paga';
    if (!bill.dueDateKnown) return 'Vencimento não informado';
    return `${bill.dueDate < today ? 'Venceu em' : 'Vence em'} ${formatDateBR(bill.dueDate)}`;
  };

  const noteOf = (bill: CreditCardBillWithPayments): string | undefined => {
    if (bill.assumedPaidReason === 'BEFORE_FIRST_PAYMENT') {
      return 'É anterior ao primeiro pagamento que o app conhece.';
    }
    if (bill.bankTotal !== undefined && Math.abs(bill.bankTotal - getBillAmount(bill)) > 0.05) {
      return `O banco informou ${formatBRL(bill.bankTotal, { masked })} nesta fatura.`;
    }
    if (bill.status !== 'OPEN') return undefined;
    return bill.closingDateKnown
      ? `Fecha em ${formatDateBR(bill.closingDate)}. Até lá o valor pode mudar.`
      : 'O banco não informou quando fecha. O valor pode mudar até lá.';
  };

  const next = story.headline.find((p) => typeof p !== 'string' && p.figure === 'next');
  const renderBill = ({ card, bill }: CardBill) => {
    // The only bill of the month in the headline: its amount and date are already said
    const inHeadline =
      month?.bills.length === 1 &&
      month.month === getNextBillMonth(groups, today) &&
      typeof next === 'object' &&
      next.amount === getBillAmount(bill);
    const purchases = `${bill.transactionCount} ${bill.transactionCount === 1 ? 'compra' : 'compras'}`;
    const group = groups.find((g) => g.account.id === card.id);
    const isOpen = openBills.has(bill.id);
    const partlyPaid = bill.status !== 'PAID' && bill.paidAmount > 0;
    return (
      <section
        key={bill.id}
        data-testid={`invoice-card-${card.id}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-[var(--border-subtle)] sm:grid-cols-[300px_minmax(0,1fr)]"
      >
        <button
          type="button"
          className="flex min-h-[52px] min-w-0 items-center gap-3 rounded-[8px] pr-3 text-left"
          {...action(
            <TipContent
              masked={masked}
              title={labelOf(card)}
              facts={[card.maskedNumber, card.network]}
              rows={[
                { label: 'Total no cartão', amount: group?.totalUnpaid ?? 0 },
                ...(card.creditLimit
                  ? [
                      { label: 'Limite', amount: card.creditLimit },
                      {
                        label: 'Limite usado',
                        text: formatPercent(group?.creditLimitUsagePercent ?? 0, { decimals: 0, masked }),
                      },
                    ]
                  : []),
                { label: 'Atualizado', text: formatSyncTimestampBR(card.lastSyncedAt).toLowerCase() },
              ]}
              note={`${formatCardDays(card)}.`}
              action="Clique para configurar em Contas."
            />,
            () => setActiveRoute('accounts')
          )}
        >
          <InstitutionBadge
            name={card.institutionName}
            accountName={card.name}
            accountType={card.type}
            color={card.accentColor}
            size="sm"
          />
          <span className="truncate text-base">{labelOf(card)}</span>
        </button>

        <button
          type="button"
          data-testid={`invoice-row-${bill.id}`} data-ref="FAT-05.a"
          aria-expanded={isOpen}
          aria-label={`Compras da fatura de ${getMonthName(bill.month)}, ${labelOf(card)}: ${formatBRL(getBillAmount(bill), { masked })}`}
          onClick={() => flip(setOpenBills, bill.id)}
          className="group flex min-h-[52px] min-w-0 items-center justify-end gap-3 rounded-[8px] text-right transition-colors hover:bg-[var(--bg-subtle)] sm:pl-3"
          {...bind(
            <TipContent
              masked={masked}
              amount={getBillAmount(bill)}
              title={stateOf(bill)}
              note={noteOf(bill)}
              rows={[
                ...(partlyPaid
                  ? [
                      { label: 'Total da fatura', amount: bill.totalAmount },
                      { label: 'Já pago', amount: -bill.paidAmount },
                    ]
                  : []),
                ...(bill.creditFromPrevious > 0
                  ? [{ label: 'Crédito já descontado', amount: bill.creditFromPrevious }]
                  : []),
              ]}
            />
          )}
        >
          <span className="hidden min-w-0 flex-1 truncate text-left text-sm text-[var(--text-secondary)] sm:block">
            {inHeadline ? purchases : `${stateOf(bill)} · ${purchases}`}
          </span>
          <span>
            {inHeadline ? (
              <span className="text-sm text-[var(--text-secondary)]">Ver compras</span>
            ) : (
              <span className="block text-lg tabular-nums">{formatBRL(getBillAmount(bill), { masked })}</span>
            )}
            {partlyPaid && (
              <span className="block text-xs text-[var(--text-tertiary)] tabular-nums">
                já pago {formatBRL(bill.paidAmount, { masked })}
              </span>
            )}
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-[var(--text-tertiary)] transition-transform duration-200 group-hover:text-[var(--text-primary)]',
              isOpen && 'rotate-180'
            )}
          />
        </button>

        <p className="col-span-2 -mt-2 pb-3 pl-[44px] text-xs text-[var(--text-secondary)] sm:hidden">{inHeadline ? purchases : stateOf(bill)}</p>

        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div
              initial={reduced ? { opacity: 1 } : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.24, ease: EASE_OUT_EXPO }}
              className="col-span-2 min-w-0 overflow-hidden"
            >
              <BillPurchases
                bill={bill}
                includeIgnored={withIgnored.has(bill.id)}
                onToggleIgnored={() => flip(setWithIgnored, bill.id)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    );
  };

  const credits = groups.filter((g) => g.unusedCredit > 0);

  return (
    <div>
      <PageHeader
        title="Faturas"
        code="FAT"
        headline={<Story headline masked={masked} parts={story.headline} />}
        detail={
          groups.length === 0 ? (
            'Conecte um banco ou cadastre um cartão em Contas.'
          ) : (
            story.detail.length > 0 && <Story masked={masked} parts={story.detail} figures={figures} />
          )
        }
        aside={
          <>
            <Button data-ref="FAT-03.a" variant="secondary" onClick={() => setActiveRoute('accounts')}>
              {groups.length === 0 ? 'Ir para Contas' : 'Gerenciar cartões'}
            </Button>
            {groups.length > 0 && (
              <Button
                data-ref="FAT-03.b"
                variant="ghost"
                {...action(
                  <TipContent
                    title={
                      state.preferences.creditCardReferenceMode === 'invoice_month'
                        ? 'As compras contam no mês da fatura'
                        : 'As compras contam no mês em que foram feitas'
                    }
                    note="Vale para Mês e Limites."
                    action="Clique para mudar em Configurações."
                  />,
                  () => setActiveRoute('settings')
                )}
              >
                Configurações
              </Button>
            )}
          </>
        }
      />

      {months.length > 0 && (
        <div className="mt-6">
          <BillTimeline
            months={months}
            selected={month?.month ?? null}
            onSelect={selectMonth}
            labelOf={labelOf}
            trying={{ amount: trying.price / trying.count, from: shiftMonth(month?.month ?? today.slice(0, 7), month?.kind === 'due' ? 1 : 0), count: trying.count }}
            masked={masked}
          />
        </div>
      )}

      {months.length > 0 && <PurchaseTrial price={trying.price} count={trying.count} today={today} onChange={(price, count) => setTrying({ price, count })} />}

      {month && (
        <div className="mt-6" data-ledger data-ref="FAT-05">
          <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
            <h2 className="text-xl font-normal tracking-tight first-letter:uppercase">
              {getMonthTitle(month.month, currentYear)}
            </h2>
            {month.bills.length > 1 && (
              <span className="text-sm text-[var(--text-secondary)] tabular-nums">
                {formatBRL(month.amount, { masked })} ao todo
              </span>
            )}
          </div>
          {[...month.bills]
            .sort((a, b) => a.bill.dueDate.localeCompare(b.bill.dueDate))
            .map(renderBill)}
        </div>
      )}

      {credits.length > 0 && (
        <p data-ref="FAT-06" className="mt-4 text-xs text-[var(--text-secondary)] tabular-nums">
          {credits
            .map((g) => `${labelOf(g.account)} tem ${formatBRL(g.unusedCredit, { masked })} de estorno para as próximas faturas.`)
            .join(' ')}
        </p>
      )}
    </div>
  );
}
