import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { getNextInSteps, LAST_WORKING_DAY } from '../../domain/incomes';
import { addDays, todayIso } from '../../domain/localDate';
import type { IncomeAnswer } from '../../domain/setupAnswers';
import type { IncomePayment, IncomePlan } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatDateBR } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';

type Day = Pick<IncomePayment, 'day' | 'isBusiness'>;
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const sayDay = ({ day, isBusiness }: Day) => (!isBusiness ? `Dia ${day}` : day === LAST_WORKING_DAY ? 'Último dia útil' : `${day}º dia útil`);
/** One list for every day a month can have, so that each payment has a single choice. */
export const toDayValue = (d: Day) => `${d.isBusiness ? 'b' : 'c'}${d.day}`;
export const fromDayValue = (value: string): Day => ({ isBusiness: value[0] === 'b', day: Number(value.slice(1)) });
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
export const DAY_OPTIONS = [...[...upTo(10), LAST_WORKING_DAY].map((day) => ({ day, isBusiness: true })), ...upTo(31).map((day) => ({ day, isBusiness: false }))].map((d) => ({
  value: toDayValue(d),
  label: sayDay(d),
}));

export function sayRhythm({ rhythm, payments, since }: Pick<IncomePlan, 'rhythm' | 'payments' | 'since'>): string {
  if (rhythm === 'LOOSE') return 'Sem data certa';
  if (rhythm === 'HALF') return 'A cada 2 semanas';
  if (rhythm === 'WEEK') {
    const weekday = weekdayOf(since ?? todayIso());
    return `${weekday === 0 || weekday === 6 ? 'Todo' : 'Toda'} ${WEEKDAYS[weekday]}`;
  }
  const days = payments.map((p, i) => (i === 0 ? sayDay(p) : sayDay(p).toLowerCase()));
  return days.length < 2 ? (days[0] ?? '') : `${days.slice(0, -1).join(', ')} e ${days.at(-1)}`;
}

const RHYTHMS: { id: IncomePlan['rhythm']; label: string }[] = [
  { id: 'MONTH', label: 'Por mês' },
  { id: 'HALF', label: 'A cada 2 semanas' },
  { id: 'WEEK', label: 'Por semana' },
  { id: 'LOOSE', label: 'Sem data' },
];
const MAX_PAYMENTS = 10;
const toText = (amount: number) => (amount ? amount.toLocaleString('pt-BR', { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }) : '');

/** Name, rhythm, and one line for each payment. Nothing changes before "Pronto". */
export function IncomeEditor({ income, onClose, onSave }: { income: IncomeAnswer; onClose: () => void; onSave: (income: IncomeAnswer) => void }) {
  const { privacyMode: masked } = useFinance();
  const today = todayIso();
  const [name, setName] = useState(income.name);
  const [rhythm, setRhythm] = useState(income.rhythm);
  const [since, setSince] = useState(income.since ?? today);
  const [rows, setRows] = useState(income.payments.map((p) => ({ ...p, text: toText(p.amount) })));
  const shown = rhythm === 'MONTH' ? rows : rows.slice(0, 1);
  const patch = (at: number, change: Partial<(typeof rows)[number]>) => setRows((list) => list.map((r, i) => (i === at ? { ...r, ...change } : r)));
  const payments = shown.map(({ text, day, isBusiness }) => ({ amount: Math.max(0, parseMoney(text)), day, isBusiness }));
  const isReady = name.trim() !== '' && payments.every((p) => p.amount > 0);
  const save = () => {
    const { since: _, ...rest } = income;
    onSave({ ...rest, name: name.trim(), rhythm, payments, ...(rhythm === 'WEEK' || rhythm === 'HALF' ? { since } : {}), isOn: true });
  };
  const nextOnes = upTo(14).map((n) => addDays(today, n - 1));

  return (
    <Modal
      code="GER-18.l"
      open
      onClose={onClose}
      title={income.name ? 'Ajustar renda' : 'Outra renda'}
      footer={<Button variant="primary" data-testid="income-done" disabled={!isReady} onClick={save}>Pronto</Button>}
    >
      <input
        aria-label="Nome da renda"
        placeholder="Nome da renda"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        className="w-full bg-transparent text-[22px] font-light tracking-[-0.02em] !shadow-none outline-none placeholder:text-[var(--text-tertiary)]"
      />
      <div role="group" aria-label="Ritmo" className="mt-3 flex gap-6 text-[15px]">
        {RHYTHMS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={rhythm === id}
            onClick={() => setRhythm(id)}
            className={cn('h-10 transition-colors', rhythm === id ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}
          >
            {label}
          </button>
        ))}
      </div>
      <ul className="mt-2">
        {shown.map((row, i) => (
          <li key={i} data-testid="income-payment" className="flex min-h-[68px] items-center gap-3 border-t border-[var(--border-subtle)] last:border-b">
            <label className="flex min-w-0 flex-1 cursor-text items-baseline gap-2 text-[26px] font-light tracking-[-0.02em]">
              R$
              <input
                aria-label={shown.length > 1 ? `Valor do pagamento ${i + 1}` : 'Valor do pagamento'}
                type={masked ? 'password' : 'text'}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={row.text}
                onChange={(e) => patch(i, { text: e.target.value.replace(/[^\d.,]/g, '') })}
                onBlur={() => patch(i, { text: toText(Math.max(0, parseMoney(row.text))) })}
                className="w-full min-w-0 bg-transparent !shadow-none outline-none placeholder:text-[var(--text-tertiary)]"
              />
            </label>
            {rhythm === 'MONTH' && (
              <InlineSelect size="md" className="w-[170px]" ariaLabel={`Dia do pagamento ${i + 1}`} value={toDayValue(row)} options={DAY_OPTIONS} onChange={(v) => patch(i, fromDayValue(v))} />
            )}
            {rhythm === 'WEEK' && (
              <InlineSelect
                size="md"
                className="w-[170px]"
                ariaLabel="Dia da semana"
                value={String(weekdayOf(since))}
                options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: WEEKDAYS[d][0].toUpperCase() + WEEKDAYS[d].slice(1) }))}
                onChange={(v) => setSince(nextOnes.find((d) => weekdayOf(d) === Number(v))!)}
              />
            )}
            {rhythm === 'HALF' && (
              <InlineSelect
                size="md"
                className="w-[170px]"
                ariaLabel="Próximo pagamento"
                value={getNextInSteps(since, 14, today)}
                options={nextOnes.map((d) => ({ value: d, label: formatDateBR(d) }))}
                onChange={setSince}
              />
            )}
            {rhythm === 'LOOSE' && <span className="text-[15px] text-[var(--text-secondary)]">por mês, em média</span>}
            {shown.length > 1 && (
              <button
                type="button"
                aria-label={`Tirar o pagamento ${i + 1}`}
                onClick={() => setRows((list) => list.filter((_, j) => j !== i))}
                className="flex h-9 w-9 shrink-0 items-center justify-center text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {rhythm === 'MONTH' && rows.length < MAX_PAYMENTS && (
        <button
          type="button"
          onClick={() => setRows((list) => [...list, { amount: 0, day: 20, isBusiness: false, text: '' }])}
          className="mt-2 inline-flex h-10 items-center gap-2 text-[15px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          <Plus className="h-4 w-4" />Outro dia
        </button>
      )}
    </Modal>
  );
}
