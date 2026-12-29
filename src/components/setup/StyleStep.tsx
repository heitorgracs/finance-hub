import React, { useMemo } from 'react';
import { getFirstRoute } from '../../domain/goals';
import { todayIso } from '../../domain/localDate';
import { formatBRL, formatMonthShort } from '../../utils/format';
import { StyleChoices, type StyleValues } from '../settings/StyleChoices';
import { drawBand } from './bands';
import { StepTitle, type StepProps } from './parts';

const MENU = ['Mês', 'Hábitos', 'Transações', 'Contas', 'Patrimônio', 'Caminho'];
const HEIGHT = 196;
const BAR = 146;
const GAP = 22;

/** The usual month in small, as the choices beside it leave the app. */
function Preview({ values, state, preview }: Pick<StepProps, 'state' | 'preview'> & { values: StyleValues }) {
  const { room, plans } = preview;
  const money = (value: number) => formatBRL(value, { masked: values.startHidden, decimals: values.roundTotals ? 0 : 2 });
  const isPath = values.firstRoute === 'path';
  const spent = room.bills + room.dayToDay;
  /** How much of the spending goes through a credit card. */
  const onCard = useMemo(() => {
    const cards = new Set(state.accounts.filter((a) => a.type === 'CREDIT_CARD').map((a) => a.id));
    const spending = state.transactions.filter((t) => t.type === 'EXPENSE' && !t.isInternalTransfer && !t.isHiddenFromReports);
    const all = spending.reduce((sum, t) => sum + t.amount, 0);
    return all > 0 ? spending.reduce((sum, t) => sum + (cards.has(t.accountId) ? t.amount : 0), 0) / all : 0;
  }, [state.accounts, state.transactions]);
  const income = Math.max(room.income, spent, 1);
  const left = Math.max(0, room.income - spent);
  const parts = [
    ...(values.spendingView === 'METHOD'
      ? [{ name: 'À vista', value: spent * (1 - onCard), color: 'var(--semantic-expense)' }, { name: 'Cartão de crédito', value: spent * onCard, color: 'var(--semantic-expense-light)' }]
      : [{ name: 'Recorrente', value: room.bills, color: 'var(--semantic-expense)' }, { name: 'Esporádico', value: room.dayToDay, color: 'var(--semantic-expense-light)' }]),
    isPath && plans.length > 0 ? { name: 'Destino', value: left, color: 'var(--semantic-save)' } : { name: 'Sobra', value: left, color: 'var(--semantic-income)' },
  ];
  let from = (HEIGHT - BAR) / 2;
  let to = 0;
  const bands = parts.map((p) => {
    const h = Math.max(1.5, (p.value / income) * BAR);
    const band = { ...p, h, from, to };
    from += h;
    // Two short bands still leave room for the two names
    to += Math.max(h, 20) + GAP;
    return band;
  });
  const month = formatMonthShort(todayIso().slice(0, 7));
  return (
    <div data-testid="style-preview" aria-label="Prévia do app" role="img" className="rounded-[12px] border border-[var(--border-default)] p-5">
      <div className="flex gap-4 text-[12px]">
        {MENU.map((m) => <span key={m} className={(isPath ? 'Caminho' : 'Mês') === m ? '' : 'text-[var(--text-tertiary)]'}>{m}</span>)}
      </div>
      <p className="mt-4 text-[26px] font-light tracking-[-0.03em]">
        {isPath ? 'Para o destino, ' : 'Num mês comum, sobram '}<b className="font-semibold tabular-nums">{money(left)}</b>
      </p>
      <div className="mt-4 flex items-stretch" style={{ height: HEIGHT }}>
        <div className="flex w-[92px] shrink-0 flex-col justify-center text-[12px]">
          <span className="text-[var(--text-secondary)]">Renda</span>
          <span className="tabular-nums">{money(room.income)}</span>
        </div>
        <svg viewBox={`0 0 600 ${HEIGHT}`} preserveAspectRatio="none" className="min-w-0 flex-1" aria-hidden>
          <rect x="0" y={(HEIGHT - BAR) / 2} width="8" height={BAR} fill="var(--semantic-income)" />
          {bands.map((b) => (
            <g key={b.name} fill={b.color}>
              <path d={drawBand(8, b.from, 592, b.to, b.h)} opacity="0.32" />
              <rect x="592" y={b.to} width="8" height={b.h} />
            </g>
          ))}
        </svg>
        <div className="relative w-[140px] shrink-0 text-[12px]">
          {bands.map((b) => (
            <span key={b.name} className="absolute left-4 leading-snug" style={{ top: Math.max(0, b.to + b.h / 2 - 16) }}>
              <span className="block">{b.name}</span>
              <span className="block tabular-nums text-[var(--text-secondary)]">{money(b.value)}</span>
            </span>
          ))}
        </div>
      </div>
      <p className="mt-3 border-t border-[var(--border-subtle)] pt-3 text-[13px] text-[var(--text-secondary)]">
        Uma compra hoje no cartão <span className="text-[var(--text-primary)]">{values.creditCardReferenceMode === 'invoice_month' ? 'conta no mês em que a fatura vence' : `já conta em ${month}`}</span>.
      </p>
    </div>
  );
}

export function StyleStep({ state, answers, change, preview }: StepProps) {
  const values: StyleValues = { ...state.preferences, firstRoute: getFirstRoute(state), ...answers.style };
  return (
    <div data-ref="GER-18.j">
      <StepTitle title="O app, do seu jeito." lead="Cada escolha muda a prévia na hora. Dá para trocar depois, em Configurações." />
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)_minmax(0,600px)] items-center gap-14 [@media(min-height:840px)]:mt-10">
        <StyleChoices withCard values={values} onChange={(patch) => change({ style: { ...answers.style, ...patch } })} />
        <Preview values={values} state={state} preview={preview} />
      </div>
    </div>
  );
}
