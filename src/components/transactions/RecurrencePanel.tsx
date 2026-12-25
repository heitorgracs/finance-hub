import React from 'react';
import { Check, Pencil, Trash2, Users, X } from 'lucide-react';
import type { Occurrence, RecurrenceMonth, RecurrenceSuggestion, RecurrenceView } from '../../domain/recurrences';
import type { RecurringTemplate } from '../../domain/types';
import { getMonthName } from '../../domain/narrative';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthShort } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { InstitutionBadge, resolveInstitutionDisplay } from '../ui/InstitutionBadge';
import type { RecurrenceTarget } from './RecurrenceFormModal';

interface RecurrencePanelProps {
  views: RecurrenceView[];
  suggestions: RecurrenceSuggestion[];
  onOpen: (target: RecurrenceTarget) => void;
}

const monthsOf = (count: number) => (count === 1 ? '1 mês' : `${count} meses`);

function getShareText(rec: Pick<RecurringTemplate, 'share'>): string | null {
  const { share } = rec;
  if (!share) return null;
  const part =
    share.parts === 2 ? 'Metade' : share.parts === 3 ? 'Um terço' : share.parts === 4 ? 'Um quarto' : 'Sua parte';
  return share.with ? `${part}, com ${share.with}` : part;
}

/** What the app found, waiting for an answer, and then what the user confirmed. */
export function RecurrencePanel({ views, suggestions, onOpen }: RecurrencePanelProps) {
  const { state, restoreRecurrenceSuggestions } = useFinance();
  const refused = state.dismissedRecurrences?.length ?? 0;
  const list = [...views].sort(
    (a, b) =>
      Number(b.rec.enabled) - Number(a.rec.enabled) ||
      Number(a.rec.frequency === 'SOMETIMES') - Number(b.rec.frequency === 'SOMETIMES') ||
      Number(Boolean(a.current.payment)) - Number(Boolean(b.current.payment)) ||
      b.own - a.own
  );

  return (
    <div className="space-y-10">
      {suggestions.length > 0 && (
        <section aria-labelledby="rec-found">
          <h2 id="rec-found" className="mb-2 text-sm font-medium">
            Parecem se repetir
          </h2>
          <ul data-ref="TRA-17" className="border-t border-[var(--border-subtle)]">
            {suggestions.map((s) => (
              <SuggestionRow key={s.key} suggestion={s} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      )}
      {list.length > 0 && (
        <section aria-labelledby="rec-list">
          <h2 id="rec-list" className="mb-2 text-sm font-medium">
            Confirmadas
          </h2>
          <ul data-ref="TRA-11" className="border-t border-[var(--border-subtle)]">
            {list.map((view) => (
              <RecurrenceRow key={view.rec.id} view={view} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      )}
      {refused > 0 && (
        <button
          type="button"
          data-ref="TRA-17.c"
          onClick={restoreRecurrenceSuggestions}
          className="text-sm text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
        >
          {refused === 1 ? 'Voltar a sugerir a que você recusou' : `Voltar a sugerir as ${refused} que você recusou`}
        </button>
      )}
    </div>
  );
}

const describePayment = (m: Occurrence) => ({
  date: formatDateBR(m.date),
  label: m.paidTo ? `Sua parte, para ${m.paidTo}` : m.covered ? 'Pago, com ajuda' : 'Pago',
  amount: m.own,
});

function SuggestionRow({ suggestion: s, onOpen }: { suggestion: RecurrenceSuggestion; onOpen: RecurrencePanelProps['onOpen'] }) {
  const { privacyMode: masked, dismissRecurrence, navigateToTransactions } = useFinance();
  const { bind } = useHoverTip();
  const varies = s.max - s.min > s.amount * 0.02;
  return (
    <li
      data-testid="recurrence-suggestion"
      className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--border-subtle)] py-3.5 transition-colors hover:bg-[var(--bg-subtle)]"
    >
      <button
        type="button"
        data-ref="TRA-17.a"
        className="min-w-0 flex-1 basis-[260px] rounded-[6px] text-left"
        onClick={() => navigateToTransactions({ only: { label: s.name, ids: s.months.flatMap((m) => m.ids) } })}
        {...bind(
          <TipContent
            masked={masked}
            title={s.name}
            note={varies ? `De ${formatBRL(s.min, { masked })} a ${formatBRL(s.max, { masked })}.` : 'Sempre o mesmo valor.'}
            rows={s.months.map(describePayment)}
            action="Clique para ver os lançamentos."
          />
        )}
      >
        <span className="block truncate text-sm font-medium">{s.name}</span>
        <span className="block truncate text-xs text-[var(--text-secondary)]">
          {`${monthsOf(s.months.length)}, o último em ${formatDateBR(s.months.at(-1)!.date)}`}
          {s.share && ` · parece dividida${s.share.with ? ` com ${s.share.with}` : ''}`}
          {s.endsOn && ` · acaba em ${formatMonthShort(s.endsOn)}`}
        </span>
      </button>
      <span className="text-sm tabular-nums">
        {varies && <span className="text-[var(--text-tertiary)]">cerca de </span>}
        {formatBRL(s.amount, { masked })}
      </span>
      <span className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          data-ref="TRA-17.b"
          leftIcon={<Check className="h-3.5 w-3.5" />}
          aria-label={`Confirmar ${s.name}`}
          onClick={() => onOpen({ suggestion: s })}
        >
          Confirmar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<X className="h-3.5 w-3.5" />}
          aria-label={`${s.name} não se repete`}
          onClick={() => dismissRecurrence(s.key)}
        >
          Não se repete
        </Button>
      </span>
    </li>
  );
}

function MonthBars({ view }: { view: RecurrenceView }) {
  const { privacyMode: masked, navigateToTransactions } = useFinance();
  const { bind } = useHoverTip();
  const { rec, months, own } = view;
  const top = Math.max(own, ...months.map((m) => m.payment?.own ?? 0));
  const describe = (m: RecurrenceMonth) => {
    const name = `${rec.description}, ${getMonthName(m.month)}`;
    if (m.payment) {
      const isShared = Math.abs(m.payment.total - m.payment.own) >= 0.01;
      return (
        <TipContent
          masked={masked}
          amount={m.payment.own}
          title={name}
          note={isShared ? `De uma conta de ${formatBRL(m.payment.total, { masked })}.` : undefined}
          rows={[describePayment(m.payment)]}
          action="Clique para ver o lançamento."
        />
      );
    }
    const note = {
      WAITING: 'Ainda não chegou do banco.',
      MISSING: 'Não achei este pagamento. Se ele existe, abra a recorrência e escolha o lançamento.',
      NONE: 'Nada esperado neste mês.',
      PAID: '',
    }[m.status];
    return <TipContent masked={masked} title={name} note={note} />;
  };

  return (
    <span data-ref="TRA-11.b" className="flex h-9 items-end gap-1">
      {months.map((m) => (
        <button
          key={m.month}
          type="button"
          aria-label={`${rec.description}, ${getMonthName(m.month)}: ${m.payment ? formatBRL(m.payment.own, { masked }) : 'sem pagamento'}`}
          aria-disabled={!m.payment}
          onClick={() =>
            m.payment && navigateToTransactions({ only: { label: rec.description, ids: m.payment.ids } })
          }
          className={cn('group flex h-full w-4 items-end rounded-[3px]', !m.payment && 'cursor-default')}
          {...bind(() => describe(m))}
        >
          <span
            className={cn(
              'fh-grow block w-full rounded-[3px] transition-opacity group-hover:opacity-70',
              m.payment
                ? rec.type === 'INCOME'
                  ? 'bg-[var(--semantic-income)]'
                  : 'bg-[var(--semantic-expense)]'
                : m.status === 'NONE'
                  ? 'bg-[var(--border-subtle)]'
                  : cn(
                      'border border-dashed',
                      m.status === 'WAITING' ? 'border-[var(--border-strong)]' : 'border-[var(--semantic-warning)]'
                    )
            )}
            style={{
              height: m.payment
                ? `${Math.max(12, (m.payment.own / top) * 100)}%`
                : m.status === 'NONE'
                  ? 2
                  : `${Math.max(12, (own / top) * 100)}%`,
            }}
          />
        </button>
      ))}
    </span>
  );
}

function RecurrenceRow({ view, onOpen }: { view: RecurrenceView; onOpen: RecurrencePanelProps['onOpen'] }) {
  const {
    state,
    selectedMonth,
    privacyMode: masked,
    toggleRecurrence,
    deleteRecurrence,
    generateRecurrenceInMonth,
  } = useFinance();
  const { rec, own, current, over } = view;
  const account = state.accounts.find((a) => a.id === rec.accountId);
  const bucket = state.buckets.find((b) => b.id === rec.bucketId);
  const share = getShareText(rec);
  const month = getMonthName(selectedMonth);
  // The bank sends the others by itself: writing them here would count them twice
  const isManual = account !== undefined && !account.itemId;

  const status = !rec.enabled
    ? { text: 'Pausada' }
    : over > 0
      ? { text: `${formatBRL(over, { masked })} acima da sua parte`, isWarning: true }
      : current.payment
        ? { text: `Paga em ${formatDateBR(current.payment.date)}` }
        : current.status === 'MISSING'
            ? { text: `Não achei em ${month}`, isWarning: true }
            : current.status === 'WAITING'
              ? { text: 'Ainda não chegou' }
              : { text: rec.frequency === 'SOMETIMES' ? 'Só às vezes' : `Nada em ${month}` };

  return (
    <li
      data-testid="recurrence-row"
      className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b border-[var(--border-subtle)] py-3 transition-colors hover:bg-[var(--bg-subtle)] lg:grid-cols-[32px_minmax(0,1fr)_120px_180px_160px_auto]"
    >
      <InstitutionBadge
        name={account?.institutionName ?? 'Conta'}
        accountName={account?.name}
        accountType={account?.type}
        color={account?.accentColor}
        size="xs"
      />
      <div className="min-w-0">
        <p className={cn('truncate text-sm font-medium', !rec.enabled && 'text-[var(--text-tertiary)]')}>
          {rec.description}
        </p>
        <p className="truncate text-xs text-[var(--text-secondary)]">
          {[
            account && resolveInstitutionDisplay(account.institutionName, account.name, account.type).accountLabel,
            bucket?.name,
            rec.essential && 'Essencial',
            rec.endsOn && `Até ${formatMonthShort(rec.endsOn)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <MonthBars view={view} />
      <div className="text-xs max-lg:col-span-2 max-lg:col-start-2">
        <span
          data-ref="TRA-11.c"
          className={cn(status.isWarning ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-secondary)]')}
        >
          {status.text}
        </span>
        {isManual && rec.enabled && !current.payment && (
          <Button size="sm" variant="secondary" className="mt-1.5" onClick={() => generateRecurrenceInMonth(rec.id, selectedMonth)}>
            {`Lançar em ${month}`}
          </Button>
        )}
      </div>
      <div className="text-right max-lg:col-start-2 max-lg:text-left">
        <p
          className={cn(
            'text-sm tabular-nums',
            !rec.enabled && 'text-[var(--text-tertiary)]',
            rec.enabled && rec.type === 'INCOME' && 'text-[var(--semantic-income)]'
          )}
        >
          {own === 0 ? (
            <span className="text-xs text-[var(--text-secondary)]">Sem valor ainda</span>
          ) : (
            <>
              {!current.payment && <span className="text-[var(--text-tertiary)]">cerca de </span>}
              {formatBRL(rec.type === 'INCOME' ? own : -own, { masked, showSign: rec.type === 'INCOME' })}
            </>
          )}
        </p>
        {share && (
          <p className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
            <Users className="h-3 w-3" aria-hidden="true" />
            {share}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1 justify-self-end">
        <button
          type="button"
          role="switch"
          aria-checked={rec.enabled}
          aria-label={`Alternar recorrência ${rec.description}`}
          onClick={() => toggleRecurrence(rec.id)}
          className={cn(
            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
            rec.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
          )}
        >
          <span
            className={cn(
              'inline-block h-3.5 w-3.5 rounded-full bg-[var(--bg-canvas)] transition-transform',
              rec.enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
            )}
          />
        </button>
        <button
          type="button"
          data-ref="TRA-11.a"
          aria-label={`Editar recorrência ${rec.description}`}
          onClick={() => onOpen({ rec })}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label={`Excluir recorrência ${rec.description}`}
          onClick={() => deleteRecurrence(rec.id)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--semantic-expense-soft)] hover:text-[var(--semantic-expense)]"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}
