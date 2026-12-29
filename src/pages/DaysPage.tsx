import React, { useMemo, useState } from 'react';
import { MonthDaysChart } from '../components/habits/MonthDaysChart';
import { PageHeader } from '../components/ui/PageHeader';
import { AmountPicker, getQuickAdds } from '../components/ui/AmountPicker';
import { getMonthDays } from '../domain/habits';
import { todayIso } from '../domain/localDate';
import { getMonthName } from '../domain/narrative';
import { getDaysHeadline } from '../domain/stories/habits';
import { useFinance } from '../store/FinanceContext';
import { formatBRL, formatDateBR } from '../utils/format';

/** The day to day of a month: what each day took, and what each of the others can take. */
export function DaysPage() {
  const { state, selectedMonth: month, privacyMode: masked, navigateToTransactions } = useFinance();
  const today = todayIso();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const view = useMemo(() => getMonthDays(state, month, today), [state, month, today]);
  /** Days with a plan of their own, only on this screen. */
  const [plans, setPlans] = useState<{ month: string; days: Record<number, number> }>({ month, days: {} });
  const planned = plans.month === month ? plans.days : {};
  const [open, setOpen] = useState<number | null>(null);

  const chosen = Object.entries(planned).filter(([day]) => Number(day) > view.days.length - view.left);
  const room = Math.max(0, view.usual - view.spent);
  const taken = chosen.reduce((sum, [, amount]) => sum + amount, 0);
  const others = Math.max(1, view.left - chosen.length);
  const perDay = view.left > chosen.length ? Math.max(0, (room - taken) / others) : 0;
  const over = view.spent + taken - view.usual;
  const isOpen = open !== null && open > view.days.length - view.left && open <= view.days.length;

  const top = [...view.days].sort((a, b) => b.spent - a.spent)[0];
  const detail =
    view.left === 0
      ? view.usual > 0
        ? `Um mês comum leva ${money(view.usual / view.days.length)} por dia. O maior dia foi ${formatDateBR(top.date)}${top.top ? `, com ${top.top}` : ''}.`
        : undefined
      : view.usual > 0
        ? over > 0
          ? `Já são ${money(over)} acima do que o mês costuma levar.`
          : 'O que um dia leva, os outros deixam. Clique em um dia que falta para planejar.'
        : 'Depois de um mês completo, o app mostra quanto cabe em cada dia.';

  return (
    <div>
      <PageHeader code="DIA" title="Dia a dia" headline={getDaysHeadline({ ...view, perDay }, month, today, money)} detail={detail} />
      <MonthDaysChart
        view={view}
        perDay={perDay}
        planned={Object.fromEntries(chosen)}
        open={isOpen ? open : null}
        onDay={(day) => {
          const cell = view.days[day - 1];
          if (day > view.days.length - view.left) {
            setOpen(day);
            if (planned[day] === undefined) setPlans({ month, days: { ...planned, [day]: Math.max(50, Math.round((perDay * 2) / 10) * 10) } });
          } else if (cell.ids.length > 0) navigateToTransactions({ month, only: { label: `Dia a dia de ${formatDateBR(cell.date)}`, ids: cell.ids } });
        }}
      />
      {isOpen && (
        <div data-ref="DIA-05" data-testid="day-plan" className="mt-6 grid grid-cols-[110px_minmax(0,1fr)_auto] items-center gap-6 border-y border-[var(--border-subtle)] py-[7px]">
          <span>Dia {open}</span>
          <AmountPicker
            key={open}
            label={`Gasto planejado para o dia ${open}`}
            value={planned[open] ?? 0}
            step={10}
            adds={getQuickAdds(room)}
            masked={masked}
            onChange={(v) => setPlans({ month, days: { ...planned, [open]: v } })}
            fieldClassName="text-xl"
          />
          <button
            type="button"
            className="min-h-8 text-[15px] text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
            onClick={() => {
              const { [open]: _, ...rest } = planned;
              setPlans({ month, days: rest });
              setOpen(null);
            }}
          >
            Tirar
          </button>
        </div>
      )}
      {view.bills.length === 0 && <p className="mt-6 text-[15px] text-[var(--text-secondary)]">Nenhuma conta fixa confirmada em {getMonthName(month)}.</p>}
    </div>
  );
}
