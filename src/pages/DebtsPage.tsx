import React, { useMemo, useState } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { NewDebtModal } from '../components/accounts/NewDebtModal';
import { Story } from '../components/accounts/Story';
import { useInfoTip } from '../components/accounts/useInfoTip';
import { Button } from '../components/ui/DataTableControls';
import { TipContent } from '../components/ui/HoverTip';
import { PageHeader } from '../components/ui/PageHeader';
import { todayIso } from '../domain/localDate';
import { getMonthTitle } from '../domain/narrative';
import { getDebtEndMonth, getDebtsStory, getInstallmentsLeft } from '../domain/stories/accounts';
import type { DebtContract } from '../domain/types';
import { useTweened } from '../hooks/useTweened';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatNumberBR } from '../utils/format';

const CATEGORY_LABELS: Record<DebtContract['category'], string> = {
  FINANCING: 'Financiamento',
  PERSONAL_LOAN: 'Empréstimo',
  REAL_ESTATE: 'Financiamento imobiliário',
  CONSIGNED: 'Consignado',
  OTHER: 'Cheque especial',
};

export function DebtsPage() {
  const { state, privacyMode: masked } = useFinance();
  const currentYear = todayIso().slice(0, 4);
  const [adding, setAdding] = useState(false);
  const [paidOffOpen, setPaidOffOpen] = useState(false);

  const story = useMemo(() => getDebtsStory(state, currentYear), [state, currentYear]);
  const active = state.debts
    .filter((d) => d.status === 'ACTIVE')
    .sort((a, b) => b.remainingBalance - a.remainingBalance);
  const paidOff = state.debts.filter((d) => d.status === 'PAID_OFF');

  return (
    <div>
      <PageHeader
        title="Dívidas"
        code="DIV"
        headline={<Story headline masked={masked} parts={story.headline} />}
        detail={story.detail.length > 0 && <Story masked={masked} parts={story.detail} />}
        aside={
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setAdding(true)}
            data-testid="add-debt-btn" data-ref="DIV-03"
          >
            Nova dívida
          </Button>
        }
      />

      {active.length > 0 && (
        <div data-ref="DIV-04" className="mt-10 border-t border-[var(--border-subtle)]">
          {active.map((debt) => (
            <DebtRow key={debt.id} debt={debt} inHeadline={active.length === 1} />
          ))}
        </div>
      )}

      {paidOff.length > 0 && (
        <div data-ref="DIV-05" className={cn('border-b border-[var(--border-subtle)]', active.length === 0 && 'mt-10 border-t')}>
          <button
            type="button"
            aria-expanded={paidOffOpen}
            onClick={() => setPaidOffOpen((prev) => !prev)}
            className="flex min-h-14 w-full items-center gap-2 text-left text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronDown className={cn('h-4 w-4 transition-transform', paidOffOpen && 'rotate-180')} />
            {paidOff.length === 1 ? '1 contrato quitado' : `${paidOff.length} contratos quitados`}
          </button>
          {paidOffOpen && paidOff.map((debt) => <DebtRow key={debt.id} debt={debt} />)}
        </div>
      )}

      <NewDebtModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

/**
 * A contract as one bar: what was paid is solid, what is left is hatched. When it is the only
 * one, the headline already says its amounts.
 */
function DebtRow({ debt, inHeadline = false }: { debt: DebtContract; inHeadline?: boolean }) {
  const { privacyMode: masked, payDebtInstallment, payOffDebt, deleteDebt } = useFinance();
  const { info } = useInfoTip();
  const currentYear = todayIso().slice(0, 4);
  const isPaidOff = debt.status === 'PAID_OFF';
  const left = getInstallmentsLeft(debt);
  const end = getDebtEndMonth(debt);
  const paidShare =
    debt.totalInstallments > 0 ? ((debt.totalInstallments - left) / debt.totalInstallments) * 100 : isPaidOff ? 100 : 0;
  const target = useMemo(() => new Map([['paid', paidShare]]), [paidShare]);
  const paid = useTweened(target).get('paid') ?? 0;

  return (
    <article
      data-testid={`debt-card-${debt.id}`} data-ref="DIV-04.a"
      className="border-b border-[var(--border-subtle)] py-7 last:border-b-0"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
        <div className="min-w-0">
          <h2 className="text-xl font-normal tracking-tight">{debt.name}</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {debt.institutionName} · {CATEGORY_LABELS[debt.category]} · {formatNumberBR(debt.interestRateMonthly, 2)}% ao mês
          </p>
        </div>
        <p className="text-sm text-[var(--text-secondary)]">
          {isPaidOff ? (
            'Quitada'
          ) : (
            !inHeadline && <>
              <span className="text-2xl font-normal tracking-tight text-[var(--text-primary)] tabular-nums">
                {formatBRL(debt.remainingBalance, { masked })}
              </span>{' '}
              a pagar
            </>
          )}
        </p>
      </div>

      <button
        type="button"
        aria-label={`${debt.paidInstallments} de ${debt.totalInstallments} parcelas pagas`}
        className="mt-5 flex h-12 w-full gap-[3px] rounded-[8px] transition-transform duration-150 hover:scale-y-[1.06]"
        {...info(
          <TipContent
            masked={masked}
            title={`${debt.paidInstallments} de ${debt.totalInstallments} parcelas pagas`}
            rows={[
              { label: 'Valor original', amount: debt.originalAmount },
              { label: 'Saldo devedor', amount: debt.remainingBalance },
              ...(left > 0
                ? [{ label: left === 1 ? 'Última parcela' : `Soma de ${left} parcelas`, amount: left * debt.monthlyInstallment }]
                : []),
            ]}
            note={debt.pluggyLoanId ? 'Informado pelo banco.' : 'Cadastrado por você.'}
          />
        )}
      >
        {paid > 0 && (
          <span
            className={cn('rounded-l-[8px] bg-[var(--flow-other)]', paid >= 100 && 'rounded-r-[8px]')}
            style={{ flex: `${paid} 1 0%` }}
          />
        )}
        {paid < 100 && (
          <span
            className={cn('rounded-r-[8px] border-[1.5px] border-[var(--semantic-expense)]', paid <= 0 && 'rounded-l-[8px]')}
            style={{
              flex: `${100 - paid} 1 0%`,
              backgroundImage:
                'repeating-linear-gradient(135deg, var(--semantic-expense) 0 1.5px, transparent 1.5px 7px)',
            }}
          />
        )}
      </button>
      <div className="mt-2 flex justify-between gap-4 text-xs text-[var(--text-secondary)]">
        <span>
          {debt.paidInstallments} {debt.paidInstallments === 1 ? 'parcela paga' : 'parcelas pagas'}
        </span>
        {left > 0 && (
          <span className="text-right">
            {left === 1 ? 'Falta 1' : `Faltam ${left}`}
            {!inHeadline && ` de ${formatBRL(debt.monthlyInstallment, { masked })}`}
            {end && `, até ${getMonthTitle(end, currentYear)}`}
          </span>
        )}
      </div>

      {debt.notes && <p className="mt-3 max-w-[72ch] text-sm text-[var(--text-secondary)]">{debt.notes}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!isPaidOff && (
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => payDebtInstallment(debt.id)}
              data-testid={`debt-pay-installment-${debt.id}`}
            >
              Registrar parcela paga
            </Button>
            <Button variant="ghost" size="sm" onClick={() => payOffDebt(debt.id)} data-testid={`debt-payoff-${debt.id}`}>
              Quitar dívida
            </Button>
            <span className="text-xs text-[var(--text-tertiary)] max-sm:order-last max-sm:w-full">
              Próxima em {formatDateBR(debt.nextDueDate)}
            </span>
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
          onClick={() => deleteDebt(debt.id)}
          className="ml-auto text-[var(--text-tertiary)] hover:bg-[var(--semantic-expense-soft)] hover:text-[var(--semantic-expense)]"
          data-testid={`debt-delete-${debt.id}`}
        >
          Excluir
        </Button>
      </div>
    </article>
  );
}
