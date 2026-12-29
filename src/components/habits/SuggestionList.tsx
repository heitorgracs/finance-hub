import React from 'react';
import { Check, X } from 'lucide-react';
import type { Occurrence, RecurrenceSuggestion } from '../../domain/recurrences';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR, formatMonthShort } from '../../utils/format';
import type { RecurrenceTarget } from '../transactions/RecurrenceFormModal';
import { Button } from '../ui/DataTableControls';
import { TipContent, useHoverTip } from '../ui/HoverTip';

const monthsOf = (count: number) => (count === 1 ? '1 mês' : `${count} meses`);

/** What seems to repeat and waits for an answer. */
export function SuggestionList({ suggestions, onOpen, className }: { suggestions: RecurrenceSuggestion[]; onOpen: (target: RecurrenceTarget) => void; className?: string }) {
  return (
    <section aria-labelledby="rec-found" className={className}>
      <h2 id="rec-found" className="mb-2 text-lg font-medium">Parecem se repetir</h2>
      <ul data-ref="FIX-09" data-ledger className="border-t border-[var(--border-subtle)]">
        {suggestions.map((s) => <SuggestionRow key={s.key} suggestion={s} onOpen={onOpen} />)}
      </ul>
    </section>
  );
}

/** Brings back the suggestions that were refused. */
export function RefusedSuggestions() {
  const { state, restoreRecurrenceSuggestions } = useFinance();
  const refused = state.dismissedRecurrences?.length ?? 0;
  if (refused === 0) return null;
  return (
    <button type="button" data-ref="FIX-09.c" onClick={restoreRecurrenceSuggestions} className="mt-5 text-sm text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline">
      {refused === 1 ? 'Voltar a sugerir a que você recusou' : `Voltar a sugerir as ${refused} que você recusou`}
    </button>
  );
}

const describePayment = (m: Occurrence) => ({
  date: formatDateBR(m.date),
  label: m.paidTo ? `Sua parte, para ${m.paidTo}` : m.covered ? 'Pago, com ajuda' : 'Pago',
  amount: m.own,
});

function SuggestionRow({ suggestion: s, onOpen }: { suggestion: RecurrenceSuggestion; onOpen: (target: RecurrenceTarget) => void }) {
  const { privacyMode: masked, dismissRecurrence, navigateToTransactions } = useFinance();
  const { bind } = useHoverTip();
  const varies = s.max - s.min > s.amount * 0.02;
  return (
    <li
      data-testid="recurrence-suggestion"
      className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--border-subtle)] py-2 transition-colors hover:bg-[var(--bg-subtle)]"
    >
      <button
        type="button"
        data-ref="FIX-09.a"
        className="min-w-0 flex-1 basis-[260px] rounded-[6px] text-left"
        onClick={() => navigateToTransactions({ only: { label: s.name, ids: s.months.flatMap((m) => m.ids) } })}
        {...bind(
          <TipContent
            masked={masked}
            title={s.name}
            note={varies ? `De ${formatBRL(s.min, { decimals: 2, masked })} a ${formatBRL(s.max, { decimals: 2, masked })}.` : 'Sempre o mesmo valor.'}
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
        {formatBRL(s.amount, { decimals: 2, masked })}
      </span>
      <span className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          data-ref="FIX-09.b"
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
