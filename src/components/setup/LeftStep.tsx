import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Plus } from 'lucide-react';
import { isTyped } from '../../domain/setupAnswers';
import { getMonthsLeft, type LeftMonth } from '../../domain/setupLeft';
import { useFinance } from '../../store/FinanceContext';
import { formatMonthShort } from '../../utils/format';
import { AmountPicker } from '../ui/AmountPicker';
import { Amount, EXPENSE, Label, QUIET, SplitFigure } from './bands';
import { ExtraReceipts } from './ExtraReceipts';
import { OwnTransfers } from './OwnTransfers';
import { StepTitle, useMoney, type StepProps } from './parts';
import { Strip } from './Strip';

/** Everything of the step but the figure. */
const AROUND = 548;
const AROUND_TYPED = 390;
const BUYS = 'var(--semantic-expense-light)';
const AVERAGE = 'average';
const joinMonths = (list: LeftMonth[]) => {
  const names = list.map((m) => formatMonthShort(m.month));
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
};
const firstWords = (name: string) => name.split(' ').slice(0, 3).join(' ');

/** What each month left, from what came in and what went out. */
export function LeftStep(props: StepProps) {
  return <div data-ref="GER-18.q">{isTyped(props.state) ? <TypedPurchases {...props} /> : <MonthsFigure {...props} />}</div>;
}

function MonthsFigure({ answers, change, month, preview, transfers }: StepProps) {
  const money = useMoney();
  const [open, setOpen] = useState<'OWN' | 'EXTRA' | null>(null);
  const { room, choices } = preview;
  const incomes = choices.path?.incomes;
  const { list, average, extras, isPartial } = useMemo(
    () => getMonthsLeft(month, room.income, (incomes ?? []).flatMap((i) => i.keys), answers.outside),
    [month, room.income, incomes, answers.outside]
  );
  const [at, setAt] = useState(AVERAGE);
  const now = list.find((m) => m.month === at) ?? average;
  const counted = list.filter((m) => m.isCounted);
  const odd = list.filter((m) => m.isOdd);
  const next = room.income - room.bills - room.dayToDay;
  const own = transfers.filter((t) => t.isOwn);

  const rows: { id: 'bills' | 'buys' | 'rare'; name: string; note: string; color: string }[] = [
    { id: 'bills', name: 'Contas fixas', note: 'O que se repete todo mês', color: EXPENSE },
    { id: 'buys', name: 'Compras', note: 'Tudo o que não se repete', color: BUYS },
    // In every month once one of them has it, so that the rows stay in place
    ...(list.some((m) => m.rare > 0) ? [{ id: 'rare' as const, name: 'Compras fora do comum', note: now.rareNames.map(firstWords).join(', ') || (at === AVERAGE ? 'Nenhuma nos meses da média' : `Nenhuma em ${formatMonthShort(at)}`), color: BUYS }] : []),
  ];
  /** Where the leftover went. */
  const sayLeft = ({ aside, kept }: typeof now) =>
    kept < 0
      ? `Você guardou e investiu ${money(aside)}: ${money(-kept)} já estavam na conta.`
      : aside < 1 ? 'Tudo ficou na conta.' : `${money(aside)} você guardou e investiu, e ${money(kept)} ficaram na conta.`;
  const shown = Math.abs(average.left);

  return (
    <>
      <StepTitle
        title={
          <span data-testid="setup-left">
            {isPartial ? (average.left < 0 ? 'Neste mês, faltam ' : 'Neste mês, sobram ') : average.left < 0 ? 'Faltam ' : 'Sobram '}
            <b className="font-medium">{money(shown)}</b>{isPartial ? ' até agora.' : ' por mês.'}
          </span>
        }
        lead={
          isPartial
            ? 'Ainda não há um mês inteiro. Este número muda até o mês acabar.'
            : <>Em média, em {joinMonths(counted)}, contando o que você guardou e investiu.{odd.length > 0 && ` Em ${joinMonths(odd)}, quase nada entrou, e ${odd.length === 1 ? 'esse mês ficou' : 'esses meses ficaram'} de fora.`}</>
        }
      />
      <SplitFigure
        around={AROUND}
        start={now.income}
        rowMax={64}
        lines={rows.map((r) => ({ id: r.id, value: Math.max(0, now[r.id]), color: r.color }))}
        renderRow={(id) => {
          const r = rows.find((x) => x.id === id)!;
          return (
            <span data-testid={`setup-left-${r.id}`} className="flex h-full min-w-0 flex-1 items-center gap-5">
              <Label name={r.name} note={r.note} />
              <Amount>{money(now[r.id])}</Amount>
            </span>
          );
        }}
        end={{ left: sayLeft(now), short: 'Saiu mais do que entrou.', testId: 'setup-left-end' }}
        aside={
          <>
            <span className="text-[15px] text-[var(--text-secondary)]">{isPartial ? 'Entrou neste mês' : at === AVERAGE ? 'Entrou por mês' : `Entrou em ${formatMonthShort(at)}`}</span>
            <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(now.income)}</span>
          </>
        }
      />
      {!isPartial && (
        <Strip
          label="Mês do diagrama"
          testId="setup-left-month"
          value={at}
          onChange={setAt}
          items={[
            { id: AVERAGE, name: 'Média', note: money(average.left) },
            ...list.map((m) => ({ id: m.month, name: `${formatMonthShort(m.month)}${m.isCounted ? '' : ', fora da média'}`, note: money(m.left), isFaint: !m.isCounted })),
          ]}
        />
      )}
      {room.income > 0 && !isPartial && (
        <p data-testid="setup-left-next" className="mt-2 text-[15px] text-[var(--text-secondary)]">
          {next >= 1 ? (
            <>Daqui para a frente, com a sua renda e as contas de hoje, de {money(room.bills)}, sobram <span className="text-[var(--text-primary)]">{money(next)}</span>. </>
          ) : (
            <>Daqui para a frente, a sua renda não cobre as compras e as contas de hoje, de {money(room.bills)}: faltam <span className="text-[var(--text-primary)]">{money(-next)}</span>. </>
          )}
          {average.income > room.income + 1 && 'As entradas extras ficam fora desta conta, porque podem não se repetir.'}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-8">
        {transfers.length > 0 && (
          <button type="button" data-testid="setup-transfers-open" className={QUIET} onClick={() => setOpen('OWN')}>
            <ArrowLeftRight className="h-4 w-4" />
            {transfers.length === 1 ? '1 transferência' : `${transfers.length} transferências`} entre as suas contas, {money(own.reduce((sum, t) => sum + t.amount, 0))} fora desta conta
          </button>
        )}
        {extras.length > 0 && (
          <button type="button" data-testid="setup-extras-open" className={QUIET} onClick={() => setOpen('EXTRA')}>
            <Plus className="h-4 w-4" />
            {extras.length === 1 ? '1 entrada extra' : `${extras.length} entradas extras`}, {money(extras.reduce((sum, e) => (e.isOut ? sum : sum + e.amount), 0))}
          </button>
        )}
      </div>
      <OwnTransfers open={open === 'OWN'} onClose={() => setOpen(null)} list={transfers} onFlip={(t) => change({ own: { ...answers.own, [t.id]: !t.isOwn } })} />
      <ExtraReceipts open={open === 'EXTRA'} onClose={() => setOpen(null)} list={extras} onFlip={(r) => change({ outside: { ...answers.outside, [r.id]: !r.isOut } })} />
    </>
  );
}

/** Without a bank, an estimate of each kind of purchase. */
function TypedPurchases({ answers, change, preview }: StepProps) {
  const { privacyMode: masked } = useFinance();
  const money = useMoney();
  const { room } = preview;
  const next = room.income - room.bills - room.dayToDay;
  return (
    <>
      <StepTitle
        title={room.income > 0 ? <span data-testid="setup-left">{next < 0 ? 'Faltam ' : 'Sobram '}<b className="font-medium">{money(Math.abs(next))}</b> por mês.</span> : 'Quanto levam as compras?'}
        lead="Diga quanto vai em cada compra. Um valor aproximado já serve."
      />
      <SplitFigure
        around={AROUND_TYPED}
        start={room.income}
        color={room.income > 0 ? undefined : 'var(--text-primary)'}
        rowMax={58}
        lines={[{ id: 'bills', value: room.bills, color: EXPENSE }, ...answers.habits.map((h) => ({ id: h.name, value: h.amount, color: BUYS }))]}
        renderRow={(id) => {
          const habit = answers.habits.find((h) => h.name === id);
          if (!habit) return <span className="flex h-full min-w-0 flex-1 items-center gap-5"><Label name="Contas fixas" note="Do passo anterior" /><Amount>{money(room.bills)}</Amount></span>;
          return (
            <span data-testid="setup-habit" className="flex h-full min-w-0 flex-1 items-center gap-5">
              <span className="min-w-0 flex-1 truncate text-[16px]">{habit.name}</span>
              <AmountPicker label={`Valor de ${habit.name}`} value={habit.amount} step={10} masked={masked} onChange={(amount) => change({ habits: answers.habits.map((h) => (h === habit ? { ...h, amount } : h)) })} />
            </span>
          );
        }}
        end={{ left: 'Você decide nos próximos passos.', short: 'O mês passa da sua renda.', testId: 'setup-left-end' }}
        aside={
          <>
            <span className="text-[15px] text-[var(--text-secondary)]">{room.income > 0 ? 'Sua renda' : 'Contas e compras'}</span>
            <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(room.income || room.bills + room.dayToDay)}</span>
          </>
        }
      />
    </>
  );
}
