import React from 'react';
import type { RecurrenceSuggestion } from '../../domain/recurrences';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthShort } from '../../utils/format';
import { Checkbox } from '../ui/Checkbox';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { Headline, Lead } from '../ui/PageHeader';
import { LIST } from './AccountsStep';

export function RecurrencesStep({
  list,
  refused,
  onToggle,
}: {
  list: RecurrenceSuggestion[];
  refused: ReadonlySet<string>;
  onToggle: (key: string, on: boolean) => void;
}) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  return (
    <div data-ref="GER-18.f">
      <Headline as="h1">Estas contas parecem se repetir.</Headline>
      <Lead className="mt-3">Desmarque o que não é fixo. Para dividir uma conta com alguém, edite depois em Transações.</Lead>
      <ul className={`mt-8 ${LIST}`}>
        {list.map((s) => {
          const isOn = !refused.has(s.key);
          const top = Math.max(...s.months.map((m) => m.total));
          return (
            <li key={s.key} data-testid="setup-recurrence" className={cn('flex items-center gap-5 py-3 transition-opacity', !isOn && 'opacity-50')}>
              <Checkbox checked={isOn} ariaLabel={`${s.name} se repete`} onChange={(on) => onToggle(s.key, on)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.name}</span>
                <span className="text-[13px] text-[var(--text-secondary)]">
                  {s.months.length} meses
                  {s.share && ' · parece dividida'}
                  {s.endsOn && ` · acaba em ${formatMonthShort(s.endsOn)}`}
                </span>
              </span>
              <span
                className="flex h-9 items-end gap-1"
                {...bind(
                  <TipContent
                    masked={masked}
                    title={s.name}
                    rows={s.months.map((m) => ({ label: formatDateBR(m.date), value: formatBRL(m.total, { masked }) }))}
                  />
                )}
              >
                {s.months.slice(-6).map((m) => (
                  <span
                    key={m.month}
                    className="fh-grow block w-3 rounded-[3px] bg-[var(--semantic-expense)]"
                    style={{ height: `${Math.max(12, (m.total / top) * 100)}%` }}
                  />
                ))}
              </span>
              <span className="w-36 text-right text-sm tabular-nums">
                {s.max - s.min >= 0.01 && <span className="text-[var(--text-tertiary)]">cerca de </span>}
                {formatBRL(s.amount, { masked })}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
