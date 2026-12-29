import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { getMonthlyIncome } from '../../domain/incomes';
import { getIncomeAnswers, TYPED_INCOME, type IncomeAnswer } from '../../domain/setupAnswers';
import { useTweened } from '../../hooks/useTweened';
import { useWindowHeight } from '../../hooks/useWindowHeight';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { AmountField } from '../ui/AmountField';
import { AmountPicker } from '../ui/AmountPicker';
import { InlineSelect } from '../ui/InlineSelect';
import { DAY_OPTIONS, fromDayValue, IncomeEditor, sayRhythm, toDayValue } from './IncomeEditor';
import { LooseReceipts } from './LooseReceipts';
import { Amount, drawBand, INCOME, Label, QUIET, RowList, useRows } from './bands';
import { StepTitle, useMoney, type StepProps } from './parts';

/** What the month brings: the app shows who pays again and again, and the user has the last word. */
export function IncomeStep({ state, data, answers, change, month, preview }: StepProps) {
  const { privacyMode: masked } = useFinance();
  const money = useMoney();
  const list = useMemo(() => getIncomeAnswers(state, data, answers), [state, data, answers.incomes]);
  const [editing, setEditing] = useState<IncomeAnswer | null>(null);
  const [isLooseOpen, setLooseOpen] = useState(false);
  const isEmpty = list.length === 0;
  const { income } = preview.room;
  // The value typed before becomes the first of the list
  const base: IncomeAnswer[] = isEmpty && (answers.income ?? 0) > 0
    ? [{ id: TYPED_INCOME, name: 'Renda', keys: [], rhythm: answers.pay ? 'MONTH' : 'LOOSE', payments: [{ day: 5, isBusiness: true, ...answers.pay, amount: answers.income! }], isOn: true }]
    : list;
  const setList = (incomes: IncomeAnswer[]) => change({ incomes });
  const flip = (id: string) => setList(list.map((i) => (i.id === id ? { ...i, isOn: !i.isOn } : i)));
  const save = (next: IncomeAnswer) => {
    setEditing(null);
    setList(list.some((i) => i.id === next.id) ? list.map((i) => (i.id === next.id ? next : i)) : [...base, next]);
  };
  const addNew = () =>
    setEditing({ id: `income-${crypto.randomUUID()}`, name: '', keys: [], rhythm: 'MONTH', payments: [{ amount: 0, day: 5, isBusiness: true }], isOn: true });

  return (
    <div data-ref="GER-18.c">
      <StepTitle
        title={
          isEmpty
            ? <>Sua renda é <AmountField label="Renda por mês" value={answers.income ?? month.usualIncome} masked={masked} onChange={(v) => change({ income: v })} data-testid="setup-income-input" className="font-medium" /> por mês.</>
            : <span data-testid="setup-income-total">Sua renda é <b className="font-medium">{money(income)}</b> por mês.</span>
        }
        lead={isEmpty ? 'Some tudo que costuma entrar.' : list.every((i) => i.isOn) ? 'Clique no que não é renda.' : 'Clique para tirar ou incluir.'}
      />
      {isEmpty ? (
        <>
          <AmountPicker isBare label="Renda por mês" className="mt-6" value={answers.income ?? month.usualIncome} step={50} adds={[100, 500, 1000]} onChange={(v) => change({ income: v })} />
          <div className="mt-6 flex items-center gap-4 text-[15px] text-[var(--text-secondary)]">
            Quando cai
            <InlineSelect
              size="md"
              className="w-[170px]"
              ariaLabel="Dia do pagamento"
              value={answers.pay ? toDayValue(answers.pay) : ''}
              options={[{ value: '', label: 'Sem data certa', muted: true }, ...DAY_OPTIONS]}
              onChange={(v) => change({ pay: v ? fromDayValue(v) : undefined })}
            />
          </div>
        </>
      ) : (
        <IncomeBands list={list} flip={flip} onEdit={setEditing} />
      )}
      <div className="mt-3 flex gap-10">
        <button type="button" data-testid="setup-income-add" className={QUIET} onClick={addNew}>
          <Plus className="h-4 w-4" />Outra renda
        </button>
        {data.loose.length > 0 && (
          <button type="button" data-testid="setup-loose-open" className={QUIET} onClick={() => setLooseOpen(true)}>
            {data.loose.length === 1 ? '1 entrada avulsa' : `${data.loose.length} entradas avulsas`}
          </button>
        )}
      </div>
      {editing && <IncomeEditor income={editing} onClose={() => setEditing(null)} onSave={save} />}
      <LooseReceipts open={isLooseOpen} onClose={() => setLooseOpen(false)} receipts={data.loose} list={base} onChange={setList} />
    </div>
  );
}

/** Title, lead, the buttons under the figure and the footer of the step. */
const AROUND = 420;
const ROW_MAX = 110;
const WIDTH = 600;

/** The figure of the month: each income is a band that joins the total, as tall as the window allows. */
function IncomeBands({ list, flip, onEdit }: { list: IncomeAnswer[]; flip: (id: string) => void; onEdit: (income: IncomeAnswer) => void }) {
  const money = useMoney();
  const rows = useRows(list.length, useWindowHeight() - AROUND, ROW_MAX);
  const target = useMemo(() => new Map(list.map((i) => [i.id, i.isOn ? getMonthlyIncome(i) : 0])), [list]);
  const now = useTweened(target);
  const { height } = rows;
  const total = [...target.values()].reduce((a, b) => a + b, 0);
  const scale = Math.min((rows.row - 8) / Math.max(1, ...target.values()), (height * 0.8) / Math.max(1, total));
  const sum = list.reduce((all, i) => all + (now.get(i.id) ?? 0), 0);
  const top = (height - sum * scale) / 2;
  let end = top;

  return (
    <div className="mt-5 flex items-stretch" style={{ height }}>
      <RowList rows={rows} className="w-[460px] shrink-0">
        {list.map((income) => (
          <li key={income.id} data-testid="setup-income" className="flex items-center" style={{ height: rows.row }}>
            <button
              type="button"
              aria-pressed={income.isOn}
              onClick={() => flip(income.id)}
              className={cn('flex h-full min-w-0 flex-1 items-center gap-5 text-left transition-opacity duration-300', !income.isOn && 'opacity-45')}
            >
              <Label name={income.name} note={sayRhythm(income)} />
              <Amount>{money(getMonthlyIncome(income))}</Amount>
            </button>
            <button
              type="button"
              aria-label={`Ajustar ${income.name}`}
              onClick={() => onEdit(income)}
              className="mx-3 flex h-full max-h-10 w-10 shrink-0 items-center justify-center text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </li>
        ))}
      </RowList>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} preserveAspectRatio="none" className="h-full min-w-0 flex-1" aria-hidden>
        {list.map((income, i) => {
          const value = now.get(income.id) ?? 0;
          if (value <= 0) return null;
          // A small income is still a line that can be seen
          const h = Math.max(1.5, value * scale);
          const { y, isOut } = rows.place(i, h);
          const to = end;
          end += value * scale;
          return (
            <g key={income.id} fill={INCOME}>
              {!isOut && <rect x="0" y={y} width="6" height={h} />}
              <path opacity={isOut ? 0.05 : 0.32} d={drawBand(6, y, WIDTH - 6, to, h)} />
            </g>
          );
        })}
        <rect x={WIDTH - 6} y={top} width="6" height={sum * scale} fill="var(--text-primary)" />
      </svg>
      <div className="flex w-[180px] shrink-0 flex-col justify-center pl-6">
        <span className="text-[15px] text-[var(--text-secondary)]">Sua renda</span>
        <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(sum)}</span>
      </div>
    </div>
  );
}
