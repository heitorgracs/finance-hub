import React, { useState } from 'react';
import { getTagsFor } from '../../domain/classification';
import type { SetupIncome } from '../../domain/setup';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR } from '../../utils/format';
import { InlineSelect } from '../ui/InlineSelect';
import { AnimatedCurrency } from '../ui/MotionPrimitives';
import { Headline, Lead } from '../ui/PageHeader';
import { LIST } from './AccountsStep';
import { MoreButton } from './SpendingStep';

const FIRST = 6;

export function IncomeStep({
  incomes,
  tagOf,
  onChange,
  usual,
}: {
  incomes: SetupIncome[];
  tagOf: (key: string) => string;
  onChange: (key: string, tagId: string) => void;
  usual: number;
}) {
  const { state, privacyMode: masked } = useFinance();
  const [showAll, setShowAll] = useState(false);
  const isKnown = usual > 0 && incomes.every((g) => !tagOf(g.key));
  const options = [
    { value: '', label: 'Sem tag', muted: true },
    ...getTagsFor(state.tags, 'INCOME').map((t) => ({ value: t.id, label: t.name, color: t.color })),
  ];
  return (
    <div data-ref="GER-18.c">
      <Headline as="h1">{isKnown ? 'O que são estas outras entradas?' : 'Qual destas entradas é o seu salário?'}</Headline>
      <Lead className="mt-3">
        {usual > 0 ? (
          <>
            {isKnown ? 'O app já reconheceu o seu salário, de ' : 'Com o que está marcado, o seu salário é de '}
            <AnimatedCurrency value={usual} masked={masked} className="font-medium text-[var(--text-primary)]" /> por mês.
          </>
        ) : (
          'Marque com a tag Salário. Os limites partem dela.'
        )}
      </Lead>
      <ul className={`mt-8 ${LIST}`}>
        {(showAll ? incomes : incomes.slice(0, FIRST)).map((g) => (
          <li key={g.key} data-testid="setup-income" className="flex items-center gap-4 py-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{g.name}</span>
              <span className="text-[13px] text-[var(--text-secondary)]">
                {g.ids.length === 1 ? formatDateBR(g.lastDate) : `${g.ids.length} entradas, a última em ${formatDateBR(g.lastDate)}`}
              </span>
            </span>
            <InlineSelect
              value={tagOf(g.key)}
              options={options}
              onChange={(tagId) => onChange(g.key, tagId)}
              ariaLabel={`Tag de ${g.name}`}
              className="w-[170px]"
            />
            <span className="w-28 text-right text-sm font-medium tabular-nums">{formatBRL(g.total, { masked })}</span>
          </li>
        ))}
      </ul>
      <MoreButton count={incomes.length - FIRST} open={showAll} onClick={() => setShowAll((v) => !v)} />
    </div>
  );
}
