import React, { useMemo, useState } from 'react';
import { Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { GoalEffect } from '../components/goals/GoalEffect';
import { RefusedSuggestions, SuggestionList } from '../components/habits/SuggestionList';
import { RecurrenceFormModal, type RecurrenceTarget } from '../components/transactions/RecurrenceFormModal';
import { Button, DropdownMenu } from '../components/ui/DataTableControls';
import { TipContent, useHoverTip } from '../components/ui/HoverTip';
import { PageHeader } from '../components/ui/PageHeader';
import { hatch } from '../components/ui/hatch';
import { round2 } from '../domain/calculations';
import { adjustRoom, getMonthRoom } from '../domain/goals';
import { getBillStories, type BillStory } from '../domain/habits';
import { todayIso } from '../domain/localDate';
import { getMonthName } from '../domain/narrative';
import { getRecurrenceSuggestions, getRecurrenceViews, type RecurrenceView } from '../domain/recurrences';
import { getBillChangeText } from '../domain/stories/habits';
import type { RecurringTemplate } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthShort } from '../utils/format';

const GRID = 'grid grid-cols-[minmax(0,2.2fr)_44px_minmax(0,2fr)_minmax(0,1.2fr)_120px_100px_88px] items-center gap-5';

function getShareText({ share }: Pick<RecurringTemplate, 'share'>): string | null {
  if (!share) return null;
  const part = share.parts === 2 ? 'Metade' : share.parts === 3 ? 'Um terço' : share.parts === 4 ? 'Um quarto' : 'Sua parte';
  return share.with ? `${part}, com ${share.with}` : part;
}

/** What leaves every month before any choice, how each bill changed, and what stopping one would do. */
export function BillsPage() {
  const { state, selectedMonth: month, privacyMode: masked, generateAllDueRecurrences } = useFinance();
  const today = todayIso();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const [target, setTarget] = useState<RecurrenceTarget | null>(null);
  const bills = useMemo(() => getBillStories(state, month, today), [state, month, today]);
  const incomes = useMemo(() => getRecurrenceViews(state, month, 6, today).filter(({ rec }) => rec.type === 'INCOME' || rec.cashFlowCategory === 'APORTE'), [state, month, today]);
  const suggestions = useMemo(() => getRecurrenceSuggestions(state, today), [state, today]);
  const room = useMemo(() => getMonthRoom(state, today), [state, today]);
  const agreed = useMemo(() => new Set((state.path?.agreements.at(-1)?.cuts ?? []).map((c) => c.id)), [state.path]);
  /** Bills turned on or off here, only to see what it would do. */
  const [turned, setTurned] = useState<Record<string, boolean>>({});

  const monthly = bills.filter(({ view }) => view.rec.enabled && view.rec.frequency !== 'SOMETIMES' && view.usual > 0 && (!view.rec.endsOn || view.rec.endsOn >= today.slice(0, 7)));
  const isOn = (id: string) => turned[id] ?? !agreed.has(id);
  const sum = (list: BillStory[]) => round2(list.reduce((total, b) => total + b.view.usual, 0));
  const total = sum(monthly);
  const off = monthly.filter((b) => !isOn(b.view.rec.id));
  const before = sum(monthly.filter((b) => agreed.has(b.view.rec.id)));
  const freed = sum(off);
  const kept = total - freed;
  const isChanged = Object.entries(turned).some(([id, on]) => on === agreed.has(id));
  const trying = adjustRoom(room, { bills: round2(room.bills + before - freed), limits: Object.fromEntries(room.habits.flatMap((h) => (h.tagId !== null ? [[h.tagId, h.limit]] : []))) });
  const cuts = off.map(({ view }) => ({ id: view.rec.id, name: view.rec.description, amount: view.usual }));

  const top = Math.max(1, ...monthly.map((b) => b.view.usual));
  const { income } = room;
  const share = income > 0 ? Math.round((kept / income) * 100) : null;
  const manual = new Set(state.accounts.filter((a) => !a.itemId).map((a) => a.id));
  const toWrite = [...bills.map((b) => b.view), ...incomes].flatMap(({ rec, current }) =>
    rec.enabled && rec.frequency !== 'SOMETIMES' && manual.has(rec.accountId) && !current.payment ? [rec.id] : []
  );
  const due = monthly.filter((b) => b.view.current.status !== 'NONE');
  const waiting = due.filter((b) => !b.view.current.payment);
  const left = sum(waiting);

  const headline =
    monthly.length === 0
      ? suggestions.length > 0
        ? suggestions.length === 1 ? '1 conta parece se repetir.' : `${suggestions.length} contas parecem se repetir.`
        : 'Nenhuma conta fixa ainda.'
      : share === null
        ? `${money(kept)} saem\ntodo mês.`
        : `De cada R$ 100 de renda,\nR$ ${share} já têm destino.`;
  const detail =
    monthly.length === 0
      ? suggestions.length > 0
        ? 'Confirme as que fazem parte do seu mês. Nada entra sem a sua resposta.'
        : 'O app avisa aqui quando algo se repete por três meses. Você também pode cadastrar.'
      : waiting.length === 0
        ? `Todas as contas de ${getMonthName(month)} já foram pagas.`
        : `Em ${getMonthName(month)}, ${due.length - waiting.length} de ${due.length} já foram pagas. ${waiting.length === 1 ? 'Falta' : 'Faltam'} cerca de ${money(left)}.`;

  return (
    <div>
      <PageHeader
        code="FIX"
        title="Contas fixas"
        headline={headline}
        detail={detail}
        aside={
          <>
            {toWrite.length > 1 && <Button data-ref="FIX-03.a" variant="secondary" onClick={() => generateAllDueRecurrences(month, toWrite)}>Lançar os pendentes</Button>}
            <Button data-ref="FIX-03" data-testid="add-recurrence-btn" variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setTarget('new')}>Nova conta fixa</Button>
          </>
        }
      />

      {monthly.length > 0 && income > 0 && (
        <section data-ref="FIX-04" aria-label="Quanto da renda já tem destino" className="mt-6">
          <div className="flex h-10 gap-[3px]">
            <Part value={kept} income={income} title="Contas fixas" style={{ background: 'var(--semantic-expense)' }} />
            {freed > 0 && <Part value={freed} income={income} title="Contas desligadas" style={{ background: hatch('var(--semantic-expense)'), border: '1px solid var(--semantic-expense)' }} />}
            <Part value={Math.max(0, income - total)} income={income} title="Para escolher" style={{ background: 'var(--semantic-income)', opacity: 0.35 }} />
          </div>
          <p className="mt-2.5 flex justify-between gap-6 text-[15px]">
            <span><b className="font-medium">Contas fixas</b> <span className="tabular-nums text-[var(--text-secondary)]">{money(kept)}</span></span>
            <span><b className="font-medium">{income >= kept ? 'Para escolher' : 'Acima da renda'}</b> <span className="tabular-nums text-[var(--text-secondary)]">{money(Math.abs(income - kept))}</span></span>
          </p>
        </section>
      )}

      {suggestions.length > 0 && <SuggestionList suggestions={suggestions} onOpen={setTarget} className="mt-6" />}

      {bills.length > 0 && (
        <section data-ref="FIX-05" className="mt-6" aria-label="Contas confirmadas" data-ledger>
          <div className={cn(GRID, 'pb-2.5 text-[13px] text-[var(--text-secondary)]')}>
            <span>Conta</span><span>Dia</span><span />
            <span>Em 12 meses</span><span className="text-right">Por mês</span><span className="text-right">Por ano</span><span />
          </div>
          <ul className="border-b border-[var(--border-subtle)]">
            {bills.map((bill) => (
              <BillRow
                key={bill.view.rec.id}
                bill={bill}
                share={monthly.includes(bill) ? bill.view.usual / top : 0}
                on={isOn(bill.view.rec.id)}
                onTurn={monthly.includes(bill) ? () => setTurned((prev) => ({ ...prev, [bill.view.rec.id]: !isOn(bill.view.rec.id) })) : undefined}
                onEdit={() => setTarget({ rec: bill.view.rec })}
              />
            ))}
          </ul>
          {monthly.length > 0 && <p className="mt-3 text-[13px] text-[var(--text-secondary)]">Desligar aqui só mostra o efeito. Nada é cancelado.</p>}
        </section>
      )}

      {incomes.length > 0 && (
        <section data-ref="FIX-07" className="mt-6" data-ledger>
          <h2 className="mb-2 text-lg font-medium">{incomes.every((v) => v.rec.type === 'INCOME') ? 'Entradas que se repetem' : incomes.some((v) => v.rec.type === 'INCOME') ? 'Entradas e aportes que se repetem' : 'Aportes que se repetem'}</h2>
          <ul className="border-b border-[var(--border-subtle)]">{incomes.map((v) => <IncomeRow key={v.rec.id} view={v} onEdit={() => setTarget({ rec: v.rec })} />)}</ul>
        </section>
      )}

      <RefusedSuggestions />
      {isChanged && <GoalEffect data-ref="FIX-08" trying={trying} cuts={cuts} onDone={() => setTurned({})} />}
      <RecurrenceFormModal target={target} onClose={() => setTarget(null)} />
    </div>
  );
}

function Part({ value, income, title, style }: { value: number; income: number; title: string; style: React.CSSProperties }) {
  const { privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  if (value <= 0) return null;
  return (
    <span
      tabIndex={0}
      className="min-w-[4px] rounded-[4px] transition-[flex-grow] duration-500"
      style={{ ...style, flexGrow: value, flexBasis: 0 }}
      {...bind(<TipContent title={title} amount={value} facts={[`${Math.round((value / income) * 100)}% da renda`]} masked={masked} />)}
    />
  );
}

function useStatus(view: RecurrenceView): { text: string; isWarning?: boolean } {
  const { privacyMode: masked, selectedMonth } = useFinance();
  const { rec, current, over } = view;
  if (!rec.enabled) return { text: 'pausada' };
  if (over > 0) return { text: `${formatBRL(over, { decimals: 2, masked })} acima da sua parte`, isWarning: true };
  if (current.payment) return { text: `${rec.type === 'INCOME' ? 'caiu' : 'paga'} em ${formatDateBR(current.payment.date)}` };
  if (current.status === 'MISSING') return { text: `não achei em ${getMonthName(selectedMonth)}`, isWarning: true };
  if (current.status === 'WAITING') return { text: 'ainda não chegou' };
  return { text: rec.frequency === 'SOMETIMES' ? 'só às vezes' : `nada em ${getMonthName(selectedMonth)}` };
}

function RowMenu({ view, onEdit }: { view: RecurrenceView; onEdit: () => void }) {
  const { state, selectedMonth, toggleRecurrence, deleteRecurrence, generateRecurrenceInMonth } = useFinance();
  const { rec, current } = view;
  // The bank sends the others by itself: writing them here would count them twice
  const isManual = state.accounts.some((a) => a.id === rec.accountId && !a.itemId);
  return (
    <DropdownMenu
      align="right"
      trigger={
        <button type="button" data-ref="FIX-06.b" aria-label={`Mudar ${rec.description}`} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      }
      items={[
        { label: 'Editar', icon: <Pencil className="h-3.5 w-3.5" />, onClick: onEdit },
        ...(isManual && rec.enabled && !current.payment ? [{ label: `Lançar em ${getMonthName(selectedMonth)}`, icon: <Plus className="h-3.5 w-3.5" />, onClick: () => void generateRecurrenceInMonth(rec.id, selectedMonth) }] : []),
        { label: rec.enabled ? 'Pausar' : 'Retomar', icon: rec.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />, onClick: () => toggleRecurrence(rec.id) },
        { label: 'Excluir', icon: <Trash2 className="h-3.5 w-3.5" />, onClick: () => deleteRecurrence(rec.id), danger: true, dividerBefore: true },
      ]}
    />
  );
}

function BillName({ view }: { view: RecurrenceView }) {
  const { privacyMode: masked, navigateToTransactions } = useFinance();
  const { bind } = useHoverTip();
  const { rec, months } = view;
  const status = useStatus(view);
  const paid = months.filter((m) => m.payment);
  const facts = [getShareText(rec), rec.essential && 'essencial'].filter(Boolean);
  return (
    <button
      type="button"
      disabled={paid.length === 0}
      onClick={() => navigateToTransactions({ only: { label: rec.description, ids: paid.flatMap((m) => m.payment!.ids) } })}
      className="min-w-0 rounded-[4px] text-left"
      {...bind(
        <TipContent
          masked={masked}
          title={rec.description}
          rows={months.slice(-6).map((m) => (m.payment ? { label: formatMonthShort(m.month), amount: m.payment.own } : { label: formatMonthShort(m.month), text: m.status === 'MISSING' ? 'não achei' : m.status === 'WAITING' ? 'ainda não chegou' : 'nada' }))}
          action={paid.length > 0 ? 'Clique para ver os pagamentos.' : undefined}
        />
      )}
    >
      <span className="block truncate">{rec.description}</span>
      <span data-ref="FIX-06.a" className="block truncate text-[13px] text-[var(--text-secondary)]">
        <span className={cn(status.isWarning && 'text-[var(--semantic-warning)]')}>{status.text}</span>
        {facts.length > 0 && `, ${facts.join(', ')}`}
      </span>
    </button>
  );
}

function BillRow({ bill, share, on, onTurn, onEdit }: { bill: BillStory; share: number; on: boolean; onTurn?: () => void; onEdit: () => void }) {
  const { privacyMode: masked } = useFinance();
  const { view, day, change, perYear } = bill;
  const { rec, usual } = view;
  const dim = !rec.enabled || !on;
  return (
    <li data-testid="recurrence-row" data-ref="FIX-06" className={cn(GRID, 'min-h-[46px] border-t border-[var(--border-subtle)]', dim && 'text-[var(--text-tertiary)]')}>
      <BillName view={view} />
      <span className="tabular-nums text-[var(--text-secondary)]">{day ?? ''}</span>
      <span aria-hidden className="h-2.5">
        {share > 0 && (
          <span className="fh-grow block h-full rounded-[3px]" style={{ width: `${Math.max(1.5, share * 100)}%`, background: on ? 'var(--semantic-expense)' : hatch('var(--semantic-expense)') }} />
        )}
      </span>
      <span className={cn('truncate text-[15px]', change.kind === 'STEP' && change.by > 0 && !dim ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]')}>
        {getBillChangeText(change, (v) => formatBRL(v, { masked, decimals: 0 }), formatMonthShort)}
      </span>
      <span className="text-right font-medium tabular-nums">{usual > 0 ? formatBRL(usual, { decimals: 2, masked }) : <span className="text-[13px] font-normal text-[var(--text-secondary)]">Sem valor ainda</span>}</span>
      <span className="text-right text-[15px] tabular-nums text-[var(--text-secondary)]">{usual > 0 && rec.frequency !== 'SOMETIMES' ? formatBRL(perYear, { masked, decimals: 0 }) : ''}</span>
      <span className="flex items-center justify-end gap-1.5">
        <RowMenu view={view} onEdit={onEdit} />
        {onTurn && (
          <button
            type="button"
            role="switch"
            data-ref="FIX-06.c"
            aria-checked={on}
            aria-label={`Contar com ${rec.description}`}
            onClick={onTurn}
            className={cn('relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors', on ? 'bg-[var(--semantic-income)]' : 'bg-[var(--border-strong)]')}
          >
            <span className={cn('inline-block h-[18px] w-[18px] rounded-full bg-white transition-transform', on ? 'translate-x-[19px]' : 'translate-x-[3px]')} />
          </button>
        )}
      </span>
    </li>
  );
}

function IncomeRow({ view, onEdit }: { view: RecurrenceView; onEdit: () => void }) {
  const { privacyMode: masked } = useFinance();
  return (
    <li data-testid="recurrence-row" className="grid min-h-[46px] grid-cols-[minmax(0,1fr)_140px_40px] items-center gap-5 border-t border-[var(--border-subtle)]">
      <BillName view={view} />
      <span className="text-right font-medium tabular-nums" style={{ color: `var(--semantic-${view.rec.type === 'INCOME' ? 'income' : 'invest'})` }}>{view.own > 0 ? formatBRL(view.own, { decimals: 2, masked, showSign: view.rec.type === 'INCOME' }) : 'Sem valor ainda'}</span>
      <RowMenu view={view} onEdit={onEdit} />
    </li>
  );
}
