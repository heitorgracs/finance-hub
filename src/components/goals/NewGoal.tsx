import React from 'react';
import { ArrowRight } from 'lucide-react';
import { createGoal, isOwnCofrinho, type MonthRoom } from '../../domain/goals';
import type { CofrinhoSnapshot, DebtContract, Goal } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';

const KINDS: { kind: Goal['kind']; title: string; text: string; art: React.ReactNode }[] = [
  { kind: 'BUY', title: 'Comprar alguma coisa', text: 'carro, casa, viagem, curso', art: <path d="M6 58 C40 58 52 26 88 26 S130 14 154 14 M154 6 V22" /> },
  { kind: 'SAVE', title: 'Guardar dinheiro', text: 'um valor seu, para o que vier', art: <path d="M8 58 V50 M34 58 V42 M60 58 V34 M86 58 V26 M112 58 V18 M138 58 V10" /> },
  { kind: 'DEBT', title: 'Sair de uma dívida', text: 'parcelas que acabam antes', art: <path d="M8 58 V10 M34 58 V18 M60 58 V28 M86 58 V38 M112 58 V48 M138 58 H154" /> },
];
export const makeGoalId = () => `goal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** The three kinds of goal, and what the records already suggest. */
export function NewGoal({ goals, room, cofrinhos, debts, onNew, ...rest }: {
  goals: readonly Goal[]; room: MonthRoom; cofrinhos: readonly CofrinhoSnapshot[]; debts: readonly DebtContract[]; onNew: (goal: Goal) => void; 'data-ref'?: string;
}) {
  const { privacyMode: masked } = useFinance();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const debt = debts.find((d) => d.status === 'ACTIVE' && d.totalInstallments > d.paidInstallments && !goals.some((g) => g.debtId === d.id));
  const own = cofrinhos.filter((c) => isOwnCofrinho(c) && c.currentBalance >= 1 && !goals.some((g) => g.cofrinhos.some((x) => x.id === c.id))).sort((a, b) => b.currentBalance - a.currentBalance)[0];
  const ideas = [
    own && {
      id: 'cofrinho', title: `Continuar ${own.name}`,
      text: `já tem ${money(own.currentBalance)}${room.bills > 0 ? `, ou ${(own.currentBalance / room.bills).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses de contas fixas` : ''}`,
      make: () => ({ ...createGoal('SAVE', makeGoalId(), room), cofrinhos: [{ id: own.id }] }),
    },
    debt && { id: 'debt', title: `Quitar ${debt.name}`, text: `faltam ${debt.totalInstallments - debt.paidInstallments} parcelas de ${money(debt.monthlyInstallment)}`, make: () => createGoal('DEBT', makeGoalId(), room, debt) },
  ].filter((x) => !!x);
  return (
    <div {...rest}>
      <div className="grid grid-cols-3 gap-4">
        {KINDS.map(({ kind, title, text, art }) => (
          <button
            key={kind}
            type="button"
            data-testid={`goal-new-${kind}`}
            onClick={() => onNew(createGoal(kind, makeGoalId(), room, kind === 'DEBT' ? debt : undefined))}
            className="rounded-[14px] border border-[var(--border-default)] p-6 text-left transition-colors hover:border-[var(--text-primary)]"
          >
            <svg aria-hidden viewBox="0 0 160 64" className="h-16 w-40" fill="none" strokeWidth="5" strokeLinecap="round" stroke={kind === 'DEBT' ? 'var(--semantic-expense)' : 'var(--semantic-save)'}>
              {art}
            </svg>
            <span className="mt-5 block text-xl font-medium tracking-[-0.01em]">{title}</span>
            <span className="mt-1 block text-[15px] text-[var(--text-secondary)]">{text}</span>
          </button>
        ))}
      </div>
      {ideas.length > 0 && (
        <div className="mt-6">
          <h2 className="font-medium">Do que foi lido</h2>
          <ul className="mt-2 border-b border-[var(--border-subtle)]">
            {ideas.map((idea) => (
              <li key={idea.id} className="border-t border-[var(--border-subtle)]">
                <button type="button" data-testid={`goal-idea-${idea.id}`} onClick={() => onNew(idea.make())} className="group flex min-h-[46px] w-full items-center gap-6 text-left">
                  <span className="font-medium group-hover:underline">{idea.title}</span>
                  <span className="flex-1 text-[15px] text-[var(--text-secondary)]">{idea.text}</span>
                  <ArrowRight aria-hidden className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
