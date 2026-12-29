import React, { useMemo, useState } from 'react';
import { round2 } from '../../domain/calculations';
import {
  countMonths,
  getFreeCofrinhos,
  getGoalDebt,
  getPrice,
  getReserveMonth,
  isOwnCofrinho,
  planGoals,
  getFreeAhead,
  getFreeIn,
  PURCHASES,
  withPurchaseType,
  type MonthRoom,
  type ReserveBase,
} from '../../domain/goals';
import { todayIso } from '../../domain/localDate';
import { getGoalWords, getWhenLong, type WordId } from '../../domain/stories/goals';
import type { CofrinhoSnapshot, DebtContract, Goal, GoalDebt, PathPlan, Purchase, PurchaseType } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, shiftMonth } from '../../utils/format';
import { AmountField } from '../ui/AmountField';
import { Button } from '../ui/DataTableControls';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { Modal, SegmentedControl } from '../ui/MotionPrimitives';
import { AmountPicker, getQuickAdds, onlyOnce, QuickPicks, type QuickPick } from '../ui/AmountPicker';
import { Word } from '../ui/Word';
import { GoalFigure } from './GoalFigure';

const REASONS = ['emergências', 'trocar de vida', 'um filho', 'aposentar', 'parar um tempo'];
/** What the months of a reserve pay for, after "Cobre 5 meses". */
const COVERED: Record<ReserveBase, string> = { BILLS: 'das contas fixas', ESSENTIAL: 'só do essencial', ALL: 'de tudo que sai hoje' };
const UNDERLINE = 'w-full border-b-[1.5px] border-dashed border-[var(--border-strong)] bg-transparent py-1 text-2xl font-light tracking-[-0.02em] !shadow-none outline-none focus:border-solid focus:border-[var(--text-primary)]';

/** One number: typed, moved by less and more, or picked from the ready answers. */
function Field({
  label, note, value, onChange, max, limit, min = 0, step, prefix, suffix, masked, text, picks,
}: {
  label: string; note?: string; value: number; onChange: (value: number) => void; min?: number; step: number;
  /** The usual size of the value, which decides the quick sums. */
  max?: number;
  /** What it can never pass. */
  limit?: number;
  prefix?: string; suffix?: string; masked?: boolean; text?: string; picks?: readonly QuickPick[];
}) {
  const isMoney = prefix === undefined && text === undefined;
  return (
    <div className="mt-6">
      <div className="mb-2.5 text-[15px]">
        {label}
        {note && <span className="ml-2 text-[13px] text-[var(--text-secondary)]">{note}</span>}
      </div>
      <AmountPicker
        label={label} value={value} min={min} max={limit} step={step} onChange={onChange} prefix={prefix} suffix={suffix} masked={masked} text={text}
        adds={isMoney && !picks && max ? getQuickAdds(max) : undefined}
        fieldClassName="text-xl"
      />
      {picks && <QuickPicks label={`${label}, valores prontos`} picks={picks} value={value} onChange={onChange} className="mt-3" />}
    </div>
  );
}

function Choices<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | null; onChange: (value: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-9 rounded-full border px-4 text-sm transition-colors',
            o.value === value
              ? 'border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--accent-text)]'
              : 'border-[var(--border-default)] hover:border-[var(--text-primary)]'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface GoalEditorProps {
  goal: Goal;
  path: Pick<PathPlan, 'goals' | 'order' | 'ease'>;
  room: MonthRoom;
  cofrinhos: readonly CofrinhoSnapshot[];
  debts: readonly DebtContract[];
  onSave: (goal: Goal) => void | Promise<unknown>;
  onRemove?: () => void;
  onClose: () => void;
}

/** A goal as a sentence: each underlined part opens its controls, beside what it weighs on the months. */
export function GoalEditor({ goal: first, path, room, cofrinhos, debts, onSave, onRemove, onClose }: GoalEditorProps) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const today = todayIso();
  const now = today.slice(0, 7);
  const [goal, setGoal] = useState(first);
  const [word, setWord] = useState(0);
  const [isSaving, setSaving] = useState(false);
  const [base, setBase] = useState<ReserveBase>(room.bills > 0 ? 'BILLS' : 'ALL');
  const money = (value: number) => formatBRL(value, { masked, decimals: 0 });
  const patch = (next: Partial<Goal>) => setGoal((g) => ({ ...g, ...next }));

  const isNew = !path.goals.some((g) => g.id === first.id);
  const goals = isNew ? [...path.goals, goal] : path.goals.map((g) => (g.id === goal.id ? goal : g));
  const plans = useMemo(() => planGoals({ goals, order: path.order }, getFreeAhead(path, room, today), cofrinhos, debts, today), [goal, path, room, cofrinhos, debts, today]);
  const plan = plans.find((p) => p.goal.id === goal.id)!;
  const fits = round2(getFreeIn(getFreeAhead(path, room, today), 1) - plans.reduce((sum, p) => (p === plan ? sum : sum + p.now), 0));
  const debt = goal.kind === 'DEBT' ? getGoalDebt(goal, debts) : null;
  const words = getGoalWords(goal, plan, debt, money);
  const at = Math.min(word, words.length - 1);
  const isLast = at === words.length - 1;
  const canSave = goal.kind === 'DEBT' ? (debt?.left ?? 0) > 0 && debt!.installment > 0 : plan.price > 0;

  const save = async () => {
    if (!canSave || isSaving) return;
    setSaving(true);
    await onSave({ ...goal, name: goal.name.trim() });
    setSaving(false);
  };

  const p = goal.purchase;
  const setPurchase = (next: Partial<Purchase>) => patch({ purchase: { ...p!, ...next } });
  const free = getFreeCofrinhos(goals.slice(0, goals.findIndex((g) => g.id === goal.id)), cofrinhos);

  const editors: Record<WordId, () => React.ReactNode> = {
    what: () => (
      <>
        <Choices
          options={(Object.keys(PURCHASES) as PurchaseType[]).map((value) => ({ value, label: PURCHASES[value].label }))}
          value={p!.type}
          onChange={(type) => setGoal((g) => withPurchaseType(g, type))}
        />
        <OwnWords value={goal.name} onChange={(name) => patch({ name })} />
      </>
    ),
    price: () => {
      const { maxPrice } = PURCHASES[p!.type];
      const trip = p!.trip;
      return (
        <>
          {p!.type === 'TRIP' && (
            <SegmentedControl
              layoutId="goal-trip"
              value={trip ? 'parts' : 'total'}
              onChange={(v) =>
                v === 'total'
                  ? setGoal((g) => {
                      const { trip: _, ...rest } = g.purchase!;
                      return { ...g, price: getPrice(g), purchase: rest };
                    })
                  : setPurchase({ trip: { people: 2, days: 10, fare: 1400, daily: 350 } })
              }
              options={[
                { value: 'parts', label: 'Somar por partes' },
                { value: 'total', label: 'Já sei o total' },
              ]}
            />
          )}
          {trip ? (
            <>
              <Field label="Pessoas" prefix="" value={trip.people} min={1} step={1} onChange={(people) => setPurchase({ trip: { ...trip, people } })} />
              <Field label="Dias" prefix="" value={trip.days} min={1} picks={[7, 10, 15, 30].map((n) => ({ value: n, label: `${n} dias` }))} step={1} onChange={(days) => setPurchase({ trip: { ...trip, days } })} />
              <Field label="Passagem, por pessoa" value={trip.fare} max={8000} step={50} masked={masked} onChange={(fare) => setPurchase({ trip: { ...trip, fare } })} />
              <Field label="Por dia, por pessoa" value={trip.daily} max={1500} step={10} masked={masked} onChange={(daily) => setPurchase({ trip: { ...trip, daily } })} />
            </>
          ) : (
            <Field label="Preço" value={goal.price} max={maxPrice} step={maxPrice > 500_000 ? 5000 : 100} masked={masked} onChange={(price) => patch({ price })} />
          )}
        </>
      );
    },
    costs: () => {
      const { onceLabel, afterLabel } = PURCHASES[p!.type];
      return (
        <>
          <Field label={onceLabel} note="uma vez" value={p!.once} max={Math.max(2000, plan.price * 0.2)} step={100} masked={masked} onChange={(once) => setPurchase({ once })} />
          <Field label={afterLabel} note="todo mês" value={p!.after} max={3000} step={10} masked={masked} onChange={(after) => setPurchase({ after })} />
          <Field label="O que entra na troca" value={p!.tradeIn} max={Math.max(1000, plan.price)} step={500} masked={masked} onChange={(tradeIn) => setPurchase({ tradeIn })} />
        </>
      );
    },
    payment: () => (
      <>
        <SegmentedControl
          layoutId="goal-payment"
          value={p!.payment}
          onChange={(payment) => setPurchase({ payment })}
          options={[
            { value: 'CASH', label: 'À vista' },
            { value: 'INSTALLMENTS', label: 'Parcelado' },
            { value: 'FINANCED', label: 'Financiado' },
          ]}
        />
        {p!.payment !== 'CASH' && (
          <>
            <Field label="Entrada" value={Math.min(p!.down, plan.price)} limit={plan.price} step={100}
              picks={onlyOnce([0, 0.1, 0.2, 0.3, 0.5].map((part) => ({ value: Math.round(plan.price * part), label: part === 0 ? 'nada' : `${part * 100}%` })))} masked={masked} onChange={(down) => setPurchase({ down: Math.min(down, plan.price) })} />
            <Field label="Parcelas" prefix="" suffix="x" value={p!.installments} min={1} limit={600} step={1}
              picks={(p!.type === 'HOME' ? [120, 180, 240, 360, 420] : [6, 12, 24, 36, 48, 60]).map((n) => ({ value: n, label: `${n}x` }))} onChange={(n) => setPurchase({ installments: Math.min(600, n) })} />
          </>
        )}
        {p!.payment === 'FINANCED' && <Rate value={p!.rate} max={6} onChange={(rate) => setPurchase({ rate })} />}
      </>
    ),
    have: () => {
      const own = cofrinhos.filter(isOwnCofrinho);
      if (own.length === 0) return <p className="text-[15px] text-[var(--text-secondary)]">Você não tem cofrinhos. O destino começa do zero.</p>;
      return own.map((c) => {
        const left = Math.floor(free.get(c.id) ?? 0);
        const used = goal.cofrinhos.find((x) => x.id === c.id);
        const value = used ? Math.min(left, used.amount ?? left) : 0;
        if (left < 1) {
          return (
            <p key={c.id} className="mt-4 text-[15px] text-[var(--text-secondary)]">
              {c.name} {c.currentBalance >= 1 ? 'já é de outro destino.' : 'está vazio.'}
            </p>
          );
        }
        return (
          <Field
            key={c.id}
            label={c.name}
            note={left < Math.floor(c.currentBalance) ? `livres ${money(left)}` : `tem ${money(left)}`}

            value={value}
            limit={left}
            picks={onlyOnce([{ value: 0, label: 'nada' }, { value: left, label: 'tudo' }, { value: Math.round(left / 2), label: 'metade' }, { value: Math.round(left / 4), label: 'um quarto' }]).sort((a, b) => a.value - b.value)}
            step={left > 1000 ? 100 : 1}
            masked={masked}
            onChange={(v) => {
              const amount = Math.min(v, left);
              const others = goal.cofrinhos.filter((x) => x.id !== c.id);
              // All of it: what comes into the cofrinho later counts too
              patch({ cofrinhos: amount <= 0 ? others : [...others, amount >= left ? { id: c.id } : { id: c.id, amount }] });
            }}
          />
        );
      });
    },
    name: () => (
      <>
        <Choices options={REASONS.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) }))} value={goal.name} onChange={(name) => patch({ name })} />
        <OwnWords value={goal.name} onChange={(name) => patch({ name })} />
      </>
    ),
    value: () => {
      const month = getReserveMonth(room, base);
      const all = getReserveMonth(room, 'ALL');
      return (
        <>
          <AmountPicker
            label="Valor a juntar"
            value={goal.price}
            step={100}
            adds={[100, 500, 1000, 5000]}
            masked={masked}
            onChange={(price) => patch({ price })}
            data-testid="goal-price"
            className="gap-y-4"
            fieldClassName="text-[42px] font-medium leading-tight tracking-[-0.03em]"
          />
          {month > 0 && (
            <div className="mt-5 grid grid-cols-12 gap-1" aria-label="Meses cobertos" role="group">
              {Array.from({ length: 12 }, (_, i) => {
                const value = Math.round(month * (i + 1));
                const isOn = Math.abs(value - goal.price) <= 50;
                // How much of this month the value already pays
                const part = Math.min(1, Math.max(0, goal.price / month - i));
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={isOn}
                    aria-label={`${i + 1} ${i === 0 ? 'mês' : 'meses'}, ${money(value)}`}
                    onClick={() => patch({ price: value })}
                    className={cn('group flex flex-col items-center gap-1.5 rounded-[4px] text-[13px] hover:text-[var(--text-primary)]', isOn ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]')}
                    {...bind(<TipContent title={`${i + 1} ${i === 0 ? 'mês' : 'meses'}`} amount={value} masked={masked} />)}
                  >
                    <span aria-hidden className="relative block h-9 w-full overflow-hidden rounded-[4px] bg-[var(--bg-elevated)] outline outline-1 -outline-offset-1 outline-transparent group-hover:outline-[var(--text-primary)]">
                      <span className="fh-grow absolute inset-y-0 left-0 bg-[var(--semantic-save)]" style={{ width: `${part * 100}%` }} />
                    </span>
                    {i + 1}
                  </button>
                );
              })}
            </div>
          )}
          {all > 0 && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-[13px] text-[var(--text-secondary)]">meses de</span>
              <SegmentedControl<ReserveBase>
                layoutId="goal-base"
                size="sm"
                value={base}
                onChange={setBase}
                options={[
                  { value: 'BILLS', label: 'contas fixas' },
                  ...(room.essentialBills > 0 ? [{ value: 'ESSENTIAL' as const, label: 'só o essencial' }] : []),
                  { value: 'ALL', label: 'tudo que sai' },
                ]}
              />
            </div>
          )}
          {month > 0 && (
            <p data-testid="goal-covers" className="mt-5 text-[15px] text-[var(--text-secondary)]">
              Cobre <b className="font-semibold text-[var(--text-primary)]">{(goal.price / month).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses</b> {COVERED[base]}.
            </p>
          )}
        </>
      );
    },
    debt: () => {
      const active = debts.filter((d) => d.status === 'ACTIVE');
      const typed: GoalDebt = goal.debt ?? { installment: 300, left: 12, rate: 2 };
      const setDebt = (next: Partial<GoalDebt>) => patch({ debt: { ...typed, ...next } });
      return (
        <>
          {active.length > 0 && (
            <Choices
              options={[...active.map((d) => ({ value: d.id, label: d.name })), { value: '', label: 'Outra' }]}
              value={goal.debtId ?? ''}
              onChange={(id) => {
                const found = active.find((d) => d.id === id);
                setGoal((g) => {
                  const { debtId: _, ...rest } = g;
                  return found
                    ? { ...rest, name: found.name, debtId: found.id, debt: { installment: found.monthlyInstallment, left: found.totalInstallments - found.paidInstallments, rate: found.interestRateMonthly } }
                    : { ...rest, name: 'Dívida', debt: { installment: 300, left: 12, rate: 2 } };
                });
              }}
            />
          )}
          {goal.debtId ? (
            <p className="mt-5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
              Parcela de {money(debt?.installment ?? 0)}, com juros de {(debt?.rate ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}% por mês. Estes valores vêm de Dívidas.
            </p>
          ) : (
            <>
              <OwnWords label="Nome" value={goal.name} onChange={(name) => patch({ name })} />
              <Field label="Parcela" value={typed.installment} max={5000} step={10} masked={masked} onChange={(installment) => setDebt({ installment })} />
              <Field label="Quantas faltam" prefix="" value={typed.left} min={1} limit={600} step={1} onChange={(left) => setDebt({ left: Math.min(600, left) })} />
              <Rate value={typed.rate} max={16} onChange={(rate) => setDebt({ rate })} />
            </>
          )}
        </>
      );
    },
    when: () => {
      const isDebt = goal.kind === 'DEBT';
      return (
        <>
          <SegmentedControl
            layoutId="goal-pace"
            value={goal.pace}
            onChange={(pace) =>
              patch({
                pace,
                by: pace === 'DATE' ? (goal.by ?? plan.end ?? shiftMonth(now, 24)) : undefined,
                monthly: pace === 'AMOUNT' ? (goal.monthly ?? Math.max(50, Math.round(Math.max(0, fits) / 50) * 50)) : undefined,
                ...(pace === 'FREE' ? { isFirm: undefined } : {}),
              })
            }
            options={[
              { value: 'FREE', label: 'O que couber' },
              { value: 'DATE', label: 'Tem data' },
              { value: 'AMOUNT', label: 'Valor por mês' },
            ]}
          />
          {goal.pace === 'DATE' && (
            <Field
              label="Até"
              text={getWhenLong(goal.by!)}
              value={Math.max(1, countMonths(now, goal.by!))}
              min={1}
              limit={isDebt ? Math.max(2, debt?.left ?? 2) : 600}
              picks={isDebt ? undefined : [[6, '6 meses'], [12, '1 ano'], [24, '2 anos'], [36, '3 anos'], [60, '5 anos'], [120, '10 anos']].map(([n, name]) => ({ value: n as number, label: name }))}
              step={1}
              onChange={(n) => patch({ by: shiftMonth(now, n) })}
            />
          )}
          {goal.pace === 'AMOUNT' && (
            <Field
              label={isDebt ? 'A mais por mês' : 'Por mês'}

              value={goal.monthly ?? 0}
              max={Math.max(1000, Math.ceil(fits / 500) * 1000)}
              step={10}
              masked={masked}
              onChange={(monthly) => patch({ monthly })}
            />
          )}
          {goal.pace === 'FREE' ? (
            <p className="mt-5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
              Usa o que sobra do mês, hoje <b className="font-semibold text-[var(--text-primary)]">{money(Math.max(0, fits))}</b>. Se a sobra mudar, a data muda junto.
            </p>
          ) : (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[15px]">
              <span>Se o mês apertar</span>
              <SegmentedControl
                layoutId="goal-firm"
                size="sm"
                value={goal.isFirm ? 'date' : 'wait'}
                onChange={(v) => patch({ isFirm: v === 'date' ? true : undefined })}
                options={[
                  { value: 'wait', label: 'a data espera' },
                  { value: 'date', label: 'a data fica' },
                ]}
              />
            </div>
          )}
        </>
      );
    },
  };

  return (
    <Modal
      code="GER-24"
      open
      onClose={onClose}
      title={isNew ? 'Novo destino' : 'Mudar o destino'}
      maxWidth="max-w-[1180px]"
      footer={
        <div className="flex w-full items-center gap-3" data-ref="GER-24.c">
          {onRemove && !isNew ? (
            <Button variant="ghost" onClick={onRemove} data-testid="goal-remove">Tirar este destino</Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>Desistir</Button>
          )}
          <span className="ml-auto text-[13px] text-[var(--text-secondary)]">{at + 1} de {words.length}</span>
          {!isLast && <Button variant="secondary" disabled={!canSave} loading={isSaving} onClick={() => void save()} data-testid="goal-done">Pronto</Button>}
          <Button variant="primary" disabled={isLast && !canSave} loading={isLast && isSaving} data-testid="goal-next" onClick={() => (isLast ? void save() : setWord(at + 1))}>
            {isLast ? 'Pronto' : 'Continuar'}
          </Button>
        </div>
      }
    >
      <div data-testid="goal-editor" className="px-3 pb-2 pt-3">
        <p data-ref="GER-24.a" data-testid="goal-sentence" className="min-h-[84px] text-[25px] font-light leading-[1.6] tracking-[-0.02em]">
          {words.map((w, i) => (
            <React.Fragment key={w.id}>
              {w.lead}
              <Word on={i === at} onClick={() => setWord(i)}>{w.text}</Word>
            </React.Fragment>
          ))}
          .
        </p>
        <div className="mt-5 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <div className="min-h-[350px]" data-testid={`goal-word-${words[at].id}`}>{editors[words[at].id]()}</div>
          <div data-ref="GER-24.b">
            <GoalFigure plan={plan} debt={debt} fits={fits} now={now} masked={masked} />
          </div>
        </div>
      </div>
    </Modal>
  );
}

const Rate = ({ value, max, onChange }: { value: number; max: number; onChange: (value: number) => void }) => (
  <Field label="Juros por mês" text={`${value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%`} value={value} limit={max} step={0.05} onChange={onChange} />
);

const OwnWords = ({ value, onChange, label = 'Com as suas palavras' }: { value: string; onChange: (value: string) => void; label?: string }) => (
  <label className="mt-6 block">
    <span className="text-[13px] text-[var(--text-secondary)]">{label}</span>
    <input value={value} maxLength={40} onChange={(e) => onChange(e.target.value)} className={UNDERLINE} />
  </label>
);
