import React, { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Pencil } from 'lucide-react';
import { shiftMonth } from '../../domain/calculations';
import { getFirstRoute } from '../../domain/goals';
import { getMonthlyIncome } from '../../domain/incomes';
import { todayIso } from '../../domain/localDate';
import { getCut, getIncomeAnswers, isTyped } from '../../domain/setupAnswers';
import { getSetupBills } from '../../domain/setupBills';
import { getDayGroups } from '../../domain/setupDay';
import { getPaces } from '../../domain/setupRoad';
import { getGoalLabel } from '../../domain/stories/goals';
import { useTweened } from '../../hooks/useTweened';
import { useWindowHeight } from '../../hooks/useWindowHeight';
import { cn, formatMonthShort } from '../../utils/format';
import { Amount, drawBand, EXPENSE, INCOME, Label, RowList, useRows } from './bands';
import { sayRhythm } from './IncomeEditor';
import { StepTitle, isUnnamed, useMoney, type StepProps } from './parts';

const STEP = { bank: 0, goal: 1, income: 2, bills: 3, left: 4, road: 5, style: 6 };
const WIDTH = 600;
const BAR = 9;

interface Item {
  id: string;
  name: string;
  value: number;
}
interface Received extends Item {
  note: string;
}
interface Part extends Received {
  color: string;
  /** The step that changes it. */
  step: number;
  inside: Item[];
}

/** The whole figure that the other steps built, with the first month of the plan. */
export function ReviewStep({ state, data, answers, preview, month, goTo }: StepProps) {
  const money = useMoney();
  const { room, choices } = preview;
  const nameOf = (months: number) => formatMonthShort(shiftMonth(todayIso().slice(0, 7), months));
  const cut = getCut(state, answers);
  const pace = useMemo(() => {
    const paces = getPaces(preview, answers);
    return paces.find((p) => p.cut === cut) ?? paces[0];
  }, [preview, answers, cut]);

  const incomes = useMemo((): Received[] => {
    const on = getIncomeAnswers(state, data, answers).filter((i) => i.isOn);
    // Only one income, in many payments: each payment is a band
    if (on.length === 1 && on[0].rhythm === 'MONTH' && on[0].payments.length > 1) {
      return on[0].payments.map((p, i) => ({ id: `in-${i}`, name: on[0].name, note: sayRhythm({ rhythm: 'MONTH', payments: [p] }), value: p.amount }));
    }
    if (on.length > 0) return on.map((i) => ({ id: `in-${i.id}`, name: i.name, note: sayRhythm(i), value: getMonthlyIncome(i) }));
    return [{ id: 'in-typed', name: 'Renda', note: room.income > 0 ? 'O valor que você informou' : 'Ainda sem valor', value: room.income }];
  }, [state, data, answers, room.income]);

  const bills = useMemo(() => getSetupBills(state, data, answers, month).filter((b) => b.kind !== 'NO' && b.amount > 0).map((b) => ({ id: b.id, name: b.name, value: b.amount })), [state, data, answers, month]);
  const buys = pace.spending[0] ?? room.dayToDay;
  const purchases = useMemo(() => {
    const list: Item[] = isTyped(state) ? answers.habits.map((h) => ({ id: h.name, name: h.name, value: h.amount })) : getDayGroups(month).groups.map((g) => ({ id: g.tagId ?? 'none', name: g.name, value: g.value }));
    return list.filter((x) => x.value > 0);
  }, [state, answers.habits, month]);

  const parts: Part[] = [
    { id: 'bills', name: 'Contas fixas', note: bills.length === 0 ? 'Nenhuma por enquanto' : bills.length === 1 ? '1 conta' : `${bills.length} contas`, value: room.bills, color: EXPENSE, step: STEP.bills, inside: bills },
    { id: 'buys', name: 'Compras', note: room.dayToDay <= 0 ? 'Nenhuma por enquanto' : cut > 0 ? `Caem aos poucos, até ${Math.round(cut * 100)}% a menos` : 'Como hoje', value: buys, color: 'var(--semantic-expense-light)', step: isTyped(state) ? STEP.left : STEP.road, inside: purchases },
    ...(room.investing > 0 ? [{ id: 'invest', name: 'Investimentos', note: 'O valor que você fixou por mês', value: room.investing, color: 'var(--semantic-invest)', step: STEP.road, inside: [] }] : []),
    ...pace.plans.map(({ goal, target, months, steps }): Part => {
      const first = (steps[1] ?? 0) - (steps[0] ?? 0);
      return {
        id: goal.id,
        name: isUnnamed(goal) ? 'Seu destino' : getGoalLabel(goal, money),
        note: months === 0 ? 'Já está pronto' : `${money(target)}, ${months === null ? 'ainda sem data' : `em ${nameOf(months)}`}`,
        value: Math.max(0, goal.kind === 'DEBT' ? -first : first),
        color: 'var(--semantic-save)', step: STEP.goal, inside: [],
      };
    }),
  ];
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const rest = room.income <= 0 || Math.abs(room.income - total) < 1 ? 0 : room.income - total;

  const others = choices.cofrinhos?.filter((c) => !c.isMine).length ?? 0;
  const tagged = choices.tags?.reduce((n, t) => n + t.transactionIds.length, 0) ?? 0;
  /** What is no band of the figure. */
  const facts = [
    { name: 'O app abre em', value: (answers.style?.firstRoute ?? getFirstRoute(state)) === 'home' ? 'Mês' : 'Caminho', step: STEP.style },
    ...(pace.plans.length === 0 ? [{ name: 'Destino', value: 'Nenhum por enquanto', step: STEP.goal }] : []),
    ...(choices.path?.incomeVaries ? [{ name: 'Renda', value: 'Com altos e baixos', step: STEP.income }] : []),
    ...(others > 0 ? [{ name: 'Fora das somas', value: others === 1 ? '1 cofrinho de outra pessoa' : `${others} cofrinhos de outras pessoas`, step: STEP.bank }] : []),
    ...(tagged > 0 ? [{ name: 'Ganham uma tag', value: tagged === 1 ? '1 lançamento' : `${tagged.toLocaleString('pt-BR')} lançamentos`, step: STEP.left }] : []),
  ];

  const [openId, setOpenId] = useState<string | null>(null);
  const open = parts.find((p) => p.id === openId) ?? null;
  return (
    <div data-ref="GER-18.h" data-testid="setup-review" onKeyDown={(e) => { if (e.key === 'Escape') setOpenId(null); }}>
      <StepTitle
        title={open ? <span>{open.name}: <b className="font-medium">{money(open.value)}</b>.</span> : 'Este é o seu mês.'}
        lead={
          open ? (
            <button type="button" autoFocus data-testid="setup-review-back" onClick={() => setOpenId(null)} className="inline-flex items-center gap-2 text-[var(--text-primary)]">
              <ArrowLeft className="h-4 w-4" />Voltar ao mês inteiro
            </button>
          ) : 'Clique em uma parte para ver o que há nela. O lápis volta ao passo. Nada foi gravado até aqui.'
        }
      />
      <WholeMonth incomes={incomes} parts={parts} open={open} onOpen={setOpenId} income={room.income} rest={rest} label={`Sua renda em ${nameOf(1)}`} goTo={goTo} />
      <div className="mt-5 flex gap-16 [@media(min-height:840px)]:mt-8">
        {facts.map((f) => (
          <button key={f.name} type="button" data-testid="setup-review-fact" onClick={() => goTo(f.step)} className="group text-left">
            <span className="block text-[14px] text-[var(--text-secondary)]">{f.name}</span>
            <span className="flex items-center gap-1.5 text-[17px]">
              {f.value}<ChevronRight className="h-4 w-4 text-[var(--text-tertiary)] transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

const Edit = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button type="button" aria-label={`Mudar ${name}`} onClick={onClick} className="flex h-10 w-10 shrink-0 items-center justify-center text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]">
    <Pencil className="h-4 w-4" />
  </button>
);

/** Incomes join in the middle and split again. The open part splits into what it has inside, and the others fade. */
function WholeMonth({ incomes, parts, open, onOpen, income, rest, label, goTo }: {
  incomes: Received[];
  parts: Part[];
  open: Part | null;
  onOpen: (id: string) => void;
  income: number;
  /** What is left, or what is missing when negative. */
  rest: number;
  label: string;
  goTo: (step: number) => void;
}) {
  const money = useMoney();
  const windowHeight = useWindowHeight();
  const height = Math.max(200, windowHeight - (windowHeight >= 840 ? 456 : 430));
  const [hot, setHot] = useState<string | null>(null);
  // The last one stays drawn while it closes
  const [last, setLast] = useState<string | null>(null);
  if (open && open.id !== last) setLast(open.id);
  const shown = open ?? parts.find((p) => p.id === last) ?? null;
  const progress = useTweened(useMemo(() => new Map([['open', open ? 1 : 0]]), [open !== null])).get('open') ?? 0;

  const endHeight = rest !== 0 ? Math.max(56, height * 0.24) : 0;
  const left = useRows(incomes.length, height, height);
  const right = useRows(parts.length, height - endHeight, height);
  const inside = useRows(shown?.inside.length ?? 1, height, height, shown?.id ?? '');

  const most = Math.max(1, income, income - rest, parts.reduce((sum, p) => sum + p.value, 0));
  const scale = Math.min((height * 0.78) / most, (right.row - 8) / Math.max(1, ...parts.map((p) => p.value)), (left.row - 6) / Math.max(1, ...incomes.map((i) => i.value)));
  const top = (height - most * scale) / 2;
  const thin = (value: number) => (value > 0 ? Math.max(1.5, value * scale) : 0);

  let at = top;
  const received = incomes.map((x, i) => {
    const to = at;
    at += x.value * scale;
    return { x, to, h: thin(x.value), ...left.place(i, thin(x.value)) };
  });
  at = top;
  const split = parts.map((p, i) => {
    const from = at;
    at += p.value * scale;
    return { p, from, h: thin(p.value), y: right.place(i, thin(p.value)).y };
  });
  const restFrom = at;
  const restHeight = Math.max(0, rest) * scale;

  // Each piece starts inside its part's band and goes to its own row
  const whole = split.find((b) => b.p.id === shown?.id);
  const sum = shown?.inside.reduce((all, x) => all + x.value, 0) ?? 0;
  const fit = shown && sum > 0 ? shown.value / sum : 1;
  let within = 0;
  const pieces = whole ? shown!.inside.map((x, i) => {
    const share = x.value * fit * scale;
    const h = Math.max(1.5, Math.min(share, inside.row - 4));
    const { y, isOut } = inside.place(i, h);
    const offset = within;
    within += share;
    return { x, h: share + (h - share) * progress, from: whole.from + offset, y: whole.y + offset + (y - whole.y - offset) * progress, isOut };
  }) : [];
  const isMoving = progress > 0;

  const strength = (id: string) => (hot === null ? 0.32 : hot === id ? 0.5 : 0.14);
  const over = (id: string) => ({ onMouseEnter: () => setHot(id), onMouseLeave: () => setHot(null) });
  const svg = { viewBox: `0 0 ${WIDTH} ${height}`, preserveAspectRatio: 'none', className: 'h-full min-w-0 flex-1', 'aria-hidden': true } as const;
  return (
    <div data-testid="setup-review-figure" className="mt-7 flex items-stretch [@media(min-height:840px)]:mt-9" style={{ height }}>
      <div className="w-[310px] shrink-0" style={{ opacity: 1 - progress * 0.55 }}>
        <RowList rows={left}>
          {incomes.map((i) => (
            <li key={i.id} data-testid="setup-review-income" className="flex items-center gap-4 pr-5" style={{ height: left.row }}>
              <Label name={i.name} note={i.note} /><Amount>{money(i.value)}</Amount>
            </li>
          ))}
        </RowList>
      </div>
      <svg {...svg} style={{ opacity: 1 - progress * 0.6 }}>
        {received.map(({ x, to, h, y, isOut }) => h > 0 && (
          <g key={x.id} fill={INCOME}>
            {!isOut && <rect x="0" y={y} width={BAR} height={h} />}
            <path opacity={isOut ? 0.05 : 0.32} d={drawBand(BAR, y, WIDTH, to, h)} />
          </g>
        ))}
      </svg>
      <div className="relative w-[6px] shrink-0">
        <span className="absolute w-full bg-[var(--text-primary)]" style={{ top, height: most * scale, opacity: 1 - progress * 0.7 }} />
        {/* The part that no income pays */}
        {rest < 0 && <span className="absolute w-full" style={{ top: top + income * scale, height: -rest * scale, background: EXPENSE }} />}
        {whole && isMoving && <span className="absolute w-full" style={{ top: whole.from, height: whole.p.value * scale, background: whole.p.color, opacity: progress }} />}
        <span className="absolute left-[3px] flex -translate-x-1/2 -translate-y-full items-center whitespace-nowrap pb-2 text-center" style={{ top }}>
          <span style={{ opacity: 1 - progress * 0.55 }}>
            <span className="block text-[13px] leading-tight text-[var(--text-secondary)]">{label}</span>
            <span className="block text-[17px] leading-tight tabular-nums">{money(income)}</span>
          </span>
          <span className="absolute left-full"><Edit name="a renda" onClick={() => goTo(STEP.income)} /></span>
        </span>
      </div>
      <svg {...svg}>
        <defs>
          <linearGradient id="setup-review-left" x1="0" x2="1">
            <stop offset="0" stopColor={INCOME} stopOpacity="0.5" />
            <stop offset="1" stopColor={INCOME} stopOpacity="0" />
          </linearGradient>
        </defs>
        {split.map(({ p, from, h, y }) => h > 0 && !(isMoving && p.id === shown?.id) && progress < 1 && (
          <g key={p.id} fill={p.color} opacity={1 - progress}>
            <path className="transition-opacity duration-300" opacity={strength(p.id)} d={drawBand(0, from, WIDTH - BAR, y, h)} />
            <rect x={WIDTH - BAR} y={y} width={BAR} height={h} />
          </g>
        ))}
        {isMoving && pieces.map(({ x, h, from, y, isOut }) => (
          <g key={x.id} data-testid="setup-review-piece" fill={shown!.color}>
            <path className="transition-opacity duration-300" opacity={isOut ? 0.04 : strength(x.id)} d={drawBand(0, from, WIDTH - BAR, y, h)} />
            {!isOut && <rect x={WIDTH - BAR} y={y} width={BAR} height={h} />}
          </g>
        ))}
        {restHeight > 0 && progress < 1 && <path fill="url(#setup-review-left)" opacity={1 - progress} d={drawBand(0, restFrom, WIDTH, height - (endHeight + restHeight) / 2, restHeight)} />}
      </svg>
      <div className="w-[380px] shrink-0 pl-5">
        {open ? (
          <RowList rows={inside} view={open.id}>
            {open.inside.map((x) => (
              <li key={x.id} {...over(x.id)} data-testid="setup-review-inside" className="flex items-center gap-4 pr-10" style={{ height: inside.row }}>
                <span className="min-w-0 flex-1 truncate text-[15px]" title={x.name}>{x.name}</span><Amount>{money(x.value * fit)}</Amount>
              </li>
            ))}
          </RowList>
        ) : (
          <>
            <RowList rows={right} view="all">
              {parts.map((p) => {
                const row = <><Label name={p.name} note={p.note} /><Amount>{money(p.value)}</Amount></>;
                return (
                  <li key={p.id} {...over(p.id)} data-testid={`setup-review-${p.step === STEP.goal ? 'goal' : p.id}`} className="flex items-center" style={{ height: right.row }}>
                    {p.inside.length > 0 ? (
                      <button type="button" autoFocus={p.id === last} aria-label={`Ver o que há em ${p.name}`} onClick={() => { setHot(null); onOpen(p.id); }} className="flex h-full min-w-0 flex-1 items-center gap-4 text-left">{row}</button>
                    ) : (
                      <span className={cn('flex h-full min-w-0 flex-1 items-center gap-4', p.value <= 0 && 'text-[var(--text-secondary)]')}>{row}</span>
                    )}
                    <Edit name={p.name} onClick={() => goTo(p.step)} />
                  </li>
                );
              })}
            </RowList>
            {rest !== 0 && (
              <div data-testid="setup-review-rest" className="flex flex-col justify-center" style={{ height: endHeight }}>
                <span className="text-[30px] font-light leading-tight tabular-nums tracking-[-0.02em]">
                  <span className="text-[var(--text-secondary)]">{rest > 0 ? 'Sobram' : 'Faltam'} </span>{money(Math.abs(rest))}
                </span>
                <span className="text-[14px] text-[var(--text-secondary)]">{rest > 0 ? 'Continuam livres.' : 'O mês passa da sua renda.'}</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
