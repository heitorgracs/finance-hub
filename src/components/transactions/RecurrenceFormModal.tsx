import React, { useLayoutEffect, useMemo, useState } from 'react';
import { replacePrimaryTag } from '../../domain/replacePrimaryTag';
import { round2 } from '../../domain/calculations';
import { getBucketsFor, getTagsFor } from '../../domain/classification';
import { currentMonth } from '../../domain/localDate';
import { getMonthTitle } from '../../domain/narrative';
import {
  getRecurrenceCandidates,
  getRecurrenceViews,
  type RecurrenceSuggestion,
} from '../../domain/recurrences';
import type { RecurrenceShare, RecurringTemplate } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR, shiftMonth } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Checkbox } from '../ui/Checkbox';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { resolveInstitutionDisplay } from '../ui/InstitutionBadge';
import { Modal, SegmentedControl } from '../ui/MotionPrimitives';

export type RecurrenceTarget = 'new' | { suggestion: RecurrenceSuggestion } | { rec: RecurringTemplate };

type Part = '1' | '2' | '3' | '4' | 'CUSTOM';
type Draft = {
  description: string;
  type: 'INCOME' | 'EXPENSE';
  amount: string;
  accountId: string;
  bucketId: string | null;
  tagIds: string[];
  frequency: 'MONTHLY' | 'SOMETIMES';
  part: Part;
  custom: string;
  who: string;
  settle: RecurrenceShare['settle'];
  essential: boolean;
  endsOn: string;
  match?: RecurringTemplate['match'];
  linked: Record<string, string>;
};

const toText = (value: number) => value.toFixed(2).replace('.', ',');
const LABEL = 'mb-1.5 block text-xs font-medium text-[var(--text-secondary)]';
const HISTORY = 6;
const PREVIEW_ID = 'rec-preview';

function toDraft(target: RecurrenceTarget, accountId: string): Draft {
  const source = target === 'new' ? null : 'rec' in target ? target.rec : target.suggestion;
  const rec = target !== 'new' && 'rec' in target ? target.rec : null;
  const share = source?.share;
  return {
    description: rec?.description ?? (source && 'name' in source ? source.name : ''),
    type: rec?.type ?? 'EXPENSE',
    amount: source ? toText(source.amount) : '',
    accountId: source?.accountId ?? accountId,
    bucketId: source ? source.bucketId : 'fixed',
    tagIds: source?.tagIds ?? [],
    frequency: rec?.frequency ?? 'MONTHLY',
    part: share ? (share.amount !== undefined ? 'CUSTOM' : (String(share.parts ?? 1) as Part)) : '1',
    custom: share?.amount !== undefined ? toText(share.amount) : '',
    who: share?.with ?? '',
    settle: share?.settle ?? 'VARIES',
    essential: rec?.essential ?? false,
    endsOn: source?.endsOn ?? '',
    match: source?.match,
    linked: rec?.linked ?? {},
  };
}

/** Creates, confirms or edits what repeats, and says which part of it is the user's. */
export function RecurrenceFormModal({ target, onClose }: { target: RecurrenceTarget | null; onClose: () => void }) {
  const { state, privacyMode: masked, addRecurrence, updateRecurrence } = useFinance();
  const firstAccount = state.accounts[0]?.id ?? '';
  const [draft, setDraft] = useState<Draft>(() => toDraft('new', firstAccount));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => {
    setError(null);
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  useLayoutEffect(() => {
    if (!target) return;
    setDraft(toDraft(target, firstAccount));
    setError(null);
  }, [target, firstAccount]);

  const editing = target && target !== 'new' && 'rec' in target ? target.rec : null;
  const amount = parseMoney(draft.amount);
  const custom = parseMoney(draft.custom);
  const isShared = draft.type === 'EXPENSE' && draft.part !== '1';
  const share: RecurrenceShare | undefined = isShared
    ? {
        ...(draft.part === 'CUSTOM' ? { amount: round2(custom) } : { parts: Number(draft.part) }),
        ...(draft.who.trim() ? { with: draft.who.trim() } : {}),
        settle: draft.settle,
      }
    : undefined;
  const account = state.accounts.find((a) => a.id === (draft.accountId || firstAccount));
  // Without a bank the app writes the payment, so it needs the amount
  const needsAmount = account !== undefined && !account.itemId;
  const isAmountValid = Number.isFinite(amount) && amount > 0;
  const isShareValid = !isShared || draft.part !== 'CUSTOM' || (Number.isFinite(custom) && custom > 0);
  const bucket = state.buckets.find((b) => b.id === draft.bucketId);

  const values: Omit<RecurringTemplate, 'id'> = {
    description: draft.description.trim(),
    amount: isAmountValid ? round2(amount) : 0,
    type: draft.type,
    accountId: draft.accountId || firstAccount,
    bucketId: draft.type === 'EXPENSE' ? draft.bucketId : null,
    tagIds: draft.tagIds,
    cashFlowCategory:
      draft.type === 'EXPENSE' ? (bucket?.kind === 'INVESTMENT' ? 'APORTE' : 'CONSUMPTION') : undefined,
    enabled: editing?.enabled ?? true,
    frequency: draft.frequency,
    share,
    essential: draft.type === 'EXPENSE' && draft.essential,
    endsOn: draft.endsOn || undefined,
    match: draft.match,
    linked: Object.keys(draft.linked).length > 0 ? draft.linked : undefined,
  };

  // The last months as they would be with what is on the form
  const now = currentMonth();
  const key = JSON.stringify([values.match, values.linked, values.share, values.amount, values.type, draft.match ? '' : values.description]);
  const view = useMemo(() => {
    if (!target || !values.description || !isShareValid) return null;
    const preview = { ...values, id: editing?.id ?? PREVIEW_ID, enabled: true, frequency: 'MONTHLY' as const };
    return getRecurrenceViews({ ...state, recurrences: [preview] }, now, HISTORY)[0];
    // `key` holds every value the months depend on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, state, now, key]);
  const history = view ? view.months.filter((m) => m.status !== 'NONE').reverse() : [];
  const own = view && view.own > 0 ? view.own : null;

  const save = () => {
    if (!values.description) return setError('Informe o nome.');
    if (needsAmount && !isAmountValid) return setError('Informe um valor válido.');
    if (!isShareValid) return setError('A sua parte precisa ser maior que zero.');
    if (!values.accountId) return setError('Selecione uma conta.');
    if (editing) updateRecurrence(editing.id, values);
    else addRecurrence(values);
    onClose();
  };

  const who = draft.who.trim() || 'a outra pessoa';
  const ends = Array.from({ length: 60 }, (_, i) => shiftMonth(now, i));
  if (draft.endsOn && !ends.includes(draft.endsOn)) ends.unshift(draft.endsOn);

  return (
    <Modal
      code="TRA-14"
      open={target !== null}
      onClose={onClose}
      title={editing ? 'Editar recorrência' : target === 'new' ? 'Nova recorrência' : 'Confirmar recorrência'}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save}>
            Salvar recorrência
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {target === 'new' && (
          <SegmentedControl<'EXPENSE' | 'INCOME'>
            layoutId="rec-modal-type"
            fullWidth
            value={draft.type}
            onChange={(type) => set({ type, tagIds: [] })}
            options={[
              { value: 'EXPENSE', label: 'Saída fixa' },
              { value: 'INCOME', label: 'Entrada fixa' },
            ]}
          />
        )}

        <p
          role="alert"
          className={error ? 'rounded-[9px] bg-[var(--semantic-expense-soft)] px-3 py-2 text-xs text-[var(--semantic-expense)]' : 'sr-only'}
        >
          {error}
        </p>

        <div className={needsAmount ? 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_130px]' : undefined}>
          <label>
            <span className={LABEL}>Nome</span>
            <input
              type="text"
              placeholder="Ex: Aluguel, Academia, Aporte mensal"
              value={draft.description}
              onChange={(e) => set({ description: e.target.value })}
              className="fh-input h-10 w-full px-3 text-sm"
            />
          </label>
          {needsAmount && (<label>
            <span className={LABEL}>{isShared ? 'Conta inteira' : 'Valor'}</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={draft.amount}
              onChange={(e) => set({ amount: e.target.value })}
              className="fh-input h-10 w-full px-3 font-mono-num text-sm"
            />
          </label>)}
        </div>

        {draft.type === 'EXPENSE' && (
          <div data-ref="TRA-14.a" className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <div>
              <span className={LABEL}>Qual é a sua parte?</span>
              <SegmentedControl<Part>
                layoutId="rec-modal-part"
                fullWidth
                size="sm"
                value={draft.part}
                onChange={(part) => set({ part })}
                options={[
                  { value: '1', label: 'Tudo' },
                  { value: '2', label: 'Metade' },
                  { value: '3', label: 'Um terço' },
                  { value: '4', label: 'Um quarto' },
                  { value: 'CUSTOM', label: 'Outro valor' },
                ]}
              />
            </div>
            {isShared && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  {draft.part === 'CUSTOM' && (
                    <label>
                      <span className={LABEL}>Sua parte</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={draft.custom}
                        onChange={(e) => set({ custom: e.target.value })}
                        className="fh-input h-10 w-full px-3 font-mono-num text-sm"
                      />
                    </label>
                  )}
                  <label>
                    <span className={LABEL}>Com quem</span>
                    <input
                      type="text"
                      placeholder="Ex: Mãe"
                      value={draft.who}
                      onChange={(e) => set({ who: e.target.value })}
                      className="fh-input h-10 w-full px-3 text-sm"
                    />
                  </label>
                  <div>
                    <span className={LABEL}>Como vocês acertam</span>
                    <InlineSelect
                      size="md"
                      ariaLabel="Como vocês acertam"
                      className="h-10 w-full"
                      value={draft.settle}
                      onChange={(settle) => set({ settle: settle as RecurrenceShare['settle'] })}
                      options={[
                        { value: 'VARIES', label: 'Varia por mês' },
                        { value: 'I_PAY', label: `Eu pago, ${who} devolve` },
                        { value: 'THEY_PAY', label: `${who[0].toUpperCase()}${who.slice(1)} paga, eu mando` },
                      ]}
                    />
                  </div>
                </div>
                {own !== null && (
                  <p aria-live="polite" className="text-sm text-[var(--text-secondary)]">
                    {`Sua parte ${view?.current.payment ? 'neste mês' : 'deve ficar em cerca de'}${view?.current.payment ? ':' : ''} `}
                    <strong className="font-medium tabular-nums text-[var(--text-primary)]">
                      {formatBRL(own, { decimals: 2, masked })}
                    </strong>
                  </p>
                )}
              </>
            )}
          </div>
        )}

        <div className="grid gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
          <div>
            <span className={LABEL}>Acontece</span>
            <InlineSelect
              size="md"
              ariaLabel="Com que frequência"
              className="h-10 w-full"
              value={draft.frequency}
              onChange={(frequency) => set({ frequency: frequency as Draft['frequency'] })}
              options={[
                { value: 'MONTHLY', label: 'Todo mês' },
                { value: 'SOMETIMES', label: 'Às vezes' },
              ]}
            />
          </div>
          <div>
            <span className={LABEL}>Termina em</span>
            <InlineSelect
              size="md"
              ariaLabel="Último mês"
              className="h-10 w-full"
              value={draft.endsOn}
              onChange={(endsOn) => set({ endsOn })}
              options={[
                { value: '', label: 'Sem data para acabar', muted: true },
                ...ends.map((m) => ({ value: m, label: getMonthTitle(m, now.slice(0, 4)) })),
              ]}
            />
          </div>
          <div>
            <span className={LABEL}>Conta</span>
            <InlineSelect
              size="md"
              value={draft.accountId}
              onChange={(accountId) => set({ accountId })}
              ariaLabel="Conta da recorrência"
              className="h-10 w-full"
              options={state.accounts.map((acc) => {
                const resolved = resolveInstitutionDisplay(acc.institutionName, acc.name, acc.type, acc.accentColor);
                return {
                  value: acc.id,
                  label:
                    resolved.accountLabel !== resolved.institution
                      ? `${resolved.institution} · ${resolved.accountLabel}`
                      : resolved.accountLabel,
                  color: resolved.color,
                };
              })}
            />
          </div>
          {draft.type === 'EXPENSE' && (
            <div>
              <span className={LABEL}>Meta</span>
              <InlineSelect
                size="md"
                value={draft.bucketId ?? ''}
                onChange={(id) => set({ bucketId: id || null })}
                ariaLabel="Meta da recorrência"
                className="h-10 w-full"
                options={[
                  { value: '', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
                  ...getBucketsFor(state.buckets, 'EXPENSE').map((b) => ({ value: b.id, label: b.name, color: b.color })),
                ]}
              />
            </div>
          )}
          <div>
            <span className={LABEL}>Tag</span>
            <InlineSelect
              size="md"
              value={draft.tagIds[0] ?? ''}
              onChange={(id) => set({ tagIds: replacePrimaryTag(draft.tagIds, id) })}
              ariaLabel="Tag da recorrência"
              className="h-10 w-full"
              options={[
                { value: '', label: 'Sem tag', color: 'var(--border-strong)', muted: true },
                ...getTagsFor(state.tags, draft.type, draft.tagIds).map((t) => ({ value: t.id, label: t.name, color: t.color })),
              ]}
            />
          </div>
        </div>

        {draft.type === 'EXPENSE' && (
          <div data-ref="TRA-14.b" className="flex items-center gap-3 text-sm">
            <Checkbox
              checked={draft.essential}
              onChange={(essential) => set({ essential })}
              ariaLabel="É essencial"
            />
            <span>É essencial: eu continuaria pagando se cortasse todo o resto.</span>
          </div>
        )}

        {history.length > 0 && (
          <div data-ref="TRA-14.c" className="border-t border-[var(--border-subtle)] pt-4">
            <span className={LABEL}>O que chegou do banco</span>
            <ul className="space-y-2 text-sm">
              {history.map((m) => {
                const options = m.payment ? [] : getRecurrenceCandidates(state, m.month, values);
                return (
                  <li key={m.month} className="flex min-h-7 items-center gap-3">
                    <span className="w-32 shrink-0 text-[var(--text-secondary)]">
                      {getMonthTitle(m.month, now.slice(0, 4))}
                    </span>
                    {m.payment ? (
                      <>
                        <span className="min-w-0 flex-1 truncate">
                          {m.payment.paidTo
                            ? `Sua parte, para ${m.payment.paidTo}`
                            : `${formatDateBR(m.payment.date)}${m.payment.covered ? ', com ajuda' : ''}`}
                        </span>
                        {draft.linked[m.month] && (
                          <button
                            type="button"
                            className="text-xs text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
                            onClick={() => {
                              const { [m.month]: _, ...linked } = draft.linked;
                              set({ linked });
                            }}
                          >
                            Desfazer
                          </button>
                        )}
                        <span className="tabular-nums">{formatBRL(m.payment.own, { decimals: 2, masked })}</span>
                      </>
                    ) : (
                      <InlineSelect
                        className="min-w-0 flex-1"
                        ariaLabel={`Escolher o pagamento de ${getMonthTitle(m.month, now.slice(0, 4))}`}
                        placeholder={`${m.status === 'WAITING' ? 'Ainda não chegou' : 'Não achei'}. Escolher o lançamento`}
                        value=""
                        menuMinWidth={320}
                        onChange={(id) => set({ linked: { ...draft.linked, [m.month]: id } })}
                        options={options.map((tx) => ({
                          value: tx.id,
                          label: `${formatDateBR(tx.date)}  ${formatBRL(tx.amount, { decimals: 2, masked })}  ${tx.description}`,
                        }))}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
