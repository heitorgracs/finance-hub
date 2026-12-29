import React from 'react';
import { PURCHASES } from '../../domain/goals';
import type { SetupAnswers, SetupMonth, SetupPreview } from '../../domain/setupAnswers';
import type { SetupData } from '../../domain/setup';
import type { SetupTransfer } from '../../domain/setupTransfers';
import type { FinanceState, Goal } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatMonthShort } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { Headline, Lead, Phrases } from '../ui/PageHeader';

/** A purchase nobody named yet. */
export const UNNAMED = 'uma compra';
/** "Outra coisa", until it is said what it is. */
export const isUnnamed = (goal: Pick<Goal, 'kind' | 'name'>) => goal.kind === 'BUY' && [UNNAMED, PURCHASES.OTHER.name].includes(goal.name);
export const STEPS = ['Banco', 'Destino', 'Renda', 'Contas fixas', 'O que sobra', 'O caminho', 'Do seu jeito', 'Conferir'] as const;

export interface StepProps {
  /** The state as it is saved, with the transfers between the user's accounts already told apart. */
  state: FinanceState;
  data: SetupData;
  answers: SetupAnswers;
  change: (patch: Partial<SetupAnswers>) => void;
  month: SetupMonth;
  preview: SetupPreview;
  transfers: SetupTransfer[];
  goTo: (step: number) => void;
}

export const useMoney = () => {
  const { privacyMode: masked } = useFinance();
  return (value: number) => formatBRL(value, { masked, decimals: 0 });
};

export function StepTitle({ title, lead, isWide }: { title: React.ReactNode; lead?: React.ReactNode; isWide?: boolean }) {
  return (
    <>
      <Headline as="h1" className="max-w-[26ch] text-[clamp(28px,3.6vw,50px)] leading-[1.1]">{typeof title === 'string' ? <Phrases text={title} /> : title}</Headline>
      {lead && <Lead className={cn('mt-3', isWide && 'max-w-none')}>{lead}</Lead>}
    </>
  );
}

export const ROW = 'grid items-center gap-5 border-t border-[var(--border-subtle)]';

/** What came in and what went out, month by month. With a line, only what came in. */
export function Months({ list, line }: { list: { month: string; income: number; spent: number }[]; line?: number }) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const top = Math.max(1, line ?? 0, ...list.map((m) => Math.max(m.income, line === undefined ? m.spent : 0)));
  const height = line === undefined ? 92 : 150;
  return (
    <div className="relative">
      <div className="flex">
        {list.map((m) => (
          <div
            key={m.month}
            className="flex min-w-0 flex-1 flex-col items-center"
            {...bind(<TipContent title={formatMonthShort(m.month)} masked={masked} rows={[{ label: 'Entrou', amount: m.income }, { label: 'Saiu', amount: m.spent }]} />)}
          >
            <span className="flex w-full items-end justify-center" style={{ height }}>
              <span className="fh-grow block w-[44%] max-w-12 rounded-[3px] bg-[var(--semantic-income)]" style={{ height: (m.income / top) * height }} />
            </span>
            <span className="py-1.5 text-[13px] text-[var(--text-secondary)]">{formatMonthShort(m.month)}</span>
            {line === undefined && (
              <span className="flex w-full items-start justify-center" style={{ height }}>
                <span className="block w-[44%] max-w-12 rounded-[3px] bg-[var(--semantic-expense)]" style={{ height: (m.spent / top) * height }} />
              </span>
            )}
          </div>
        ))}
      </div>
      {line !== undefined && line > 0 && (
        <span aria-hidden className="pointer-events-none absolute inset-x-0 h-0.5 bg-[var(--text-primary)]" style={{ top: height - (line / top) * height }} />
      )}
    </div>
  );
}
