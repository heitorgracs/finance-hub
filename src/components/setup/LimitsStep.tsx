import React from 'react';
import type { LimitMode } from '../../domain/setup';
import { round2 } from '../../domain/calculations';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatMonthShort } from '../../utils/format';
import { SegmentedControl } from '../ui/MotionPrimitives';
import { Headline, Lead } from '../ui/PageHeader';

export function LimitsStep({
  mode,
  canKeep,
  onMode,
  months,
  spent,
  withoutBucket,
  limits,
  limitText,
  onLimit,
  income,
  incomeText,
  onIncome,
}: {
  mode: LimitMode;
  canKeep: boolean;
  onMode: (mode: LimitMode) => void;
  months: string[];
  spent: Record<string, number>;
  withoutBucket: number;
  limits: Record<string, number>;
  limitText: (id: string) => string;
  onLimit: (id: string, text: string) => void;
  income: number;
  incomeText: string;
  onIncome: (text: string) => void;
}) {
  const { state, privacyMode: masked } = useFinance();
  const valueOf = (id: string) => (Number.isFinite(limits[id]) ? limits[id] : 0);
  const top = Math.max(1, ...state.buckets.flatMap((b) => [b.kind === 'EXPENSE' ? (spent[b.id] ?? 0) : 0, valueOf(b.id)]));
  const width = (value: number) => `${(value / top) * 96}%`;
  const total = round2(state.buckets.reduce((sum, b) => sum + valueOf(b.id), 0));
  const left = round2(income - total);
  const period = months.length > 1 ? `de ${formatMonthShort(months[0])} a ${formatMonthShort(months.at(-1)!)}` : months[0] && `de ${formatMonthShort(months[0])}`;

  return (
    <div data-ref="GER-18.g">
      <Headline as="h1">Quanto você quer gastar por mês?</Headline>
      <Lead className="mt-3">
        {period ? `A barra é a sua média ${period}, e o traço é o limite.` : 'Ainda não há um mês inteiro para calcular a sua média.'}
      </Lead>
      <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-4">
        <SegmentedControl<LimitMode>
          layoutId="setup-limits"
          value={mode}
          onChange={onMode}
          options={[
            ...(canKeep ? [{ value: 'KEEP' as const, label: 'Como está hoje' }] : []),
            { value: 'SPENT', label: 'Pelo que eu já gasto' },
            { value: 'SPLIT', label: 'Divisão pronta da renda' },
          ]}
        />
        <label className="flex items-center gap-3 text-sm text-[var(--text-secondary)]">
          Renda por mês
          <Money value={incomeText} masked={masked} label="Renda por mês" onChange={onIncome} testId="setup-income-input" />
        </label>
      </div>
      <ul className="mt-8 space-y-5">
        {state.buckets.map((b) => {
          const isExpense = b.kind === 'EXPENSE';
          return (
            <li key={b.id} data-testid="setup-limit" className="grid grid-cols-[190px_minmax(0,1fr)_140px] items-center gap-6">
              <span>
                <span className="flex items-center gap-2.5 font-medium">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} />
                  {b.name}
                </span>
                <span className="block pl-5 text-[13px] text-[var(--text-secondary)]">
                  {isExpense ? `Gasta ${formatBRL(spent[b.id] ?? 0, { masked })}` : 'Para guardar ou investir'}
                </span>
              </span>
              <span aria-hidden className="relative h-6 border-l border-[var(--border-default)]">
                {isExpense && (
                  <span
                    className="absolute inset-y-0 left-0 rounded-r-[4px] bg-[var(--semantic-expense)] transition-[width] duration-700"
                    style={{ width: width(spent[b.id] ?? 0) }}
                  />
                )}
                <span
                  className="absolute -inset-y-1.5 w-[2px] bg-[var(--text-primary)] transition-[left] duration-700"
                  style={{ left: width(valueOf(b.id)) }}
                />
              </span>
              <Money value={limitText(b.id)} masked={masked} label={`Limite de ${b.name}`} onChange={(text) => onLimit(b.id, text)} />
            </li>
          );
        })}
      </ul>
      <p className="mt-8 max-w-[66ch] text-sm leading-relaxed text-[var(--text-secondary)]">
        {`Somados, dão ${formatBRL(total, { masked })}. `}
        {income > 0 && left < 0 && (
          <span className="text-[var(--semantic-warning)]">{`São ${formatBRL(-left, { masked })} acima da sua renda. `}</span>
        )}
        {income > 0 && left > 0 && `Restam ${formatBRL(left, { masked })} da sua renda. `}
        {withoutBucket > 0 &&
          `Você também gasta, em média, ${formatBRL(withoutBucket, { masked })} por mês sem meta. Para incluir, escolha as tags em Gastos.`}
      </p>
    </div>
  );
}

function Money({
  value,
  masked,
  label,
  onChange,
  testId,
}: {
  value: string;
  masked: boolean;
  label: string;
  onChange: (text: string) => void;
  testId?: string;
}) {
  return (
    <span className="relative block w-[140px]">
      <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
        R$
      </span>
      <input
        type={masked ? 'password' : 'text'}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        aria-label={label}
        data-testid={testId}
        onChange={(e) => onChange(e.target.value)}
        className="fh-input h-10 w-full pl-10 pr-3 text-right text-sm tabular-nums"
      />
    </span>
  );
}
