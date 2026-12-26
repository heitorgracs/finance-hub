import React from 'react';
import { round2 } from '../../domain/calculations';
import type { SetupChoices, SetupData } from '../../domain/setup';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { Headline, Lead } from '../ui/PageHeader';
import { LIST } from './AccountsStep';
import type { StepId } from './SetupFlow';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ReviewStep({
  choices,
  skipped,
  data,
  onChange,
}: {
  choices: SetupChoices;
  skipped: ReadonlySet<StepId>;
  data: SetupData;
  onChange: (step: StepId) => void;
}) {
  const { state, privacyMode: masked } = useFinance();
  const brl = (value: number) => formatBRL(round2(value), { masked });
  const tags = choices.tags ?? [];
  const isSpending = (id: string) => data.spending.has(id);
  const spending = tags.filter((t) => t.transactionIds.some(isSpending));
  const incomes = tags.filter((t) => !t.transactionIds.some(isSpending));
  const spentIds = spending.flatMap((t) => t.transactionIds).filter(isSpending);
  const others = choices.cofrinhos?.filter((c) => !c.isMine).length ?? 0;
  const fixed = data.recurrences.filter((r) => choices.recurrences?.accepted.includes(r.key));

  const rows: { step: StepId; name: string; text: string }[] = [
    {
      step: 'accounts',
      name: 'Contas',
      text: choices.cofrinhos
        ? `${count(choices.cofrinhos.length, 'cofrinho conferido', 'cofrinhos conferidos')}${others > 0 ? `, ${others} de outra pessoa` : ''}`
        : count(state.connections.length, 'banco conectado', 'bancos conectados'),
    },
    {
      step: 'income',
      name: 'Renda',
      text: incomes.length
        ? count(incomes.reduce((n, t) => n + t.transactionIds.length, 0), 'entrada com tag', 'entradas com tag')
        : 'Nenhuma tag nova',
    },
    {
      step: 'spending',
      name: 'Gastos',
      text: spentIds.length
        ? `${count(spentIds.length, 'gasto', 'gastos')} em ${count(new Set(spending.map((t) => t.tagId)).size, 'tag', 'tags')}, ${brl(
            spentIds.reduce((sum, id) => sum + (data.spending.get(id)?.amount ?? 0), 0)
          )} no total`
        : 'Nenhuma tag nova',
    },
    {
      step: 'recurrences',
      name: 'Contas fixas',
      text: fixed.length
        ? `${count(fixed.length, 'conta', 'contas')}, cerca de ${brl(fixed.reduce((sum, r) => sum + r.amount, 0))} por mês`
        : 'Nenhuma',
    },
    {
      step: 'limits',
      name: 'Limites',
      text: choices.limits
        ? `${brl(state.buckets.filter((b) => b.kind === 'EXPENSE').reduce((sum, b) => sum + (choices.limits!.amounts[b.id] ?? 0), 0))} para gastar por mês`
        : 'Continuam como estão',
    },
  ];
  const has = (step: StepId) =>
    (step !== 'income' || data.incomes.length > 0) && (step !== 'recurrences' || data.recurrences.length > 0);

  return (
    <div data-ref="GER-18.h">
      <Headline as="h1">Confira e comece.</Headline>
      <Lead className="mt-3">Nada foi gravado ainda. Depois, tudo isto pode ser mudado.</Lead>
      <dl className={`mt-8 ${LIST}`}>
        {rows
          .filter((row) => has(row.step))
          .map((row) => (
            <div key={row.step} data-testid={`setup-review-${row.step}`} className="flex items-baseline gap-6 py-4">
              <dt className="w-28 shrink-0 font-medium">{row.name}</dt>
              <dd className="flex-1 text-[var(--text-secondary)]">{skipped.has(row.step) ? 'Etapa pulada' : row.text}</dd>
              <button
                type="button"
                aria-label={`Mudar ${row.name}`}
                onClick={() => onChange(row.step)}
                className="min-h-8 text-sm underline decoration-dotted underline-offset-4"
              >
                Mudar
              </button>
            </div>
          ))}
      </dl>
    </div>
  );
}
