import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { isCardRefund } from '../../domain/calculations';
import { getTagsFor, getTransactionDirection } from '../../domain/classification';
import { getPlaceOf } from '../../domain/habits';
import { getMonthName } from '../../domain/narrative';
import { getPayee, getRecurringShares } from '../../domain/recurrences';
import { replacePrimaryTag } from '../../domain/replacePrimaryTag';
import { getFrequency, getStreakText } from '../../domain/stories/habits';
import { getTransactionOrigin } from '../../domain/stories/transactionOrigin';
import type { ClassificationRule, Transaction } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL, formatDateBR } from '../../utils/format';
import { RuleEditor } from '../settings/RuleEditor';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { resolveInstitutionDisplay } from '../ui/InstitutionBadge';
import { TransactionHistory } from './TransactionHistory';

const LINK = 'underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-[var(--text-primary)]';
const SHOWN = 5;

/** Everything about one transaction, beside the table: what it is, why, and how often it happens. */
export function TransactionDetail({ tx, onClose, onEdit, onSplit }: { tx: Transaction; onClose: () => void; onEdit: () => void; onSplit: () => void }) {
  const { state, privacyMode: masked, updateTransaction, backendStatus, openHabit, setActiveRoute, navigateToTransactions } = useFinance();
  const [isRuling, setRuling] = useState(false);
  const account = state.accounts.find((a) => a.id === tx.accountId);
  const place = resolveInstitutionDisplay(account?.institutionName ?? 'Conta', account?.name, account?.type, account?.accentColor);
  const isIncome = tx.type === 'INCOME';
  const month = tx.date.slice(0, 7);
  const habit = useMemo(() => getPlaceOf(state, tx.id), [state, tx.id]);
  const isBill = useMemo(() => getRecurringShares(state, [(tx.invoiceMonth ?? tx.date).slice(0, 7)])?.has(tx.id) ?? false, [state, tx]);
  const visits = habit?.visits.filter((v) => v.date.startsWith(month)) ?? [];
  const primary = tx.tagIds[0] ?? '';
  const weekday = new Date(`${tx.date}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });

  const start: ClassificationRule = {
    id: 'new',
    name: getPayee(tx).name.slice(0, 60),
    enabled: true,
    priority: state.rules.length > 0 ? Math.max(...state.rules.map((r) => r.priority)) + 1 : 1,
    match: { descriptionContains: getPayee(tx).name, transactionType: tx.type },
    action: { ...(tx.bucketId ? { setBucketId: tx.bucketId } : {}), ...(primary ? { addTagId: primary } : {}) },
  };

  return (
    <aside
      data-ref="TRA-21"
      data-testid="tx-detail"
      aria-label={`Detalhes de ${tx.description}`}
      className="sticky top-[92px] max-h-[calc(100vh-108px)] self-start overflow-y-auto border-l border-[var(--border-subtle)] pl-8 text-[15px]"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="pt-1 text-[13px] text-[var(--text-secondary)]">{weekday}, {formatDateBR(tx.date)}</p>
        <button type="button" aria-label="Fechar detalhes" onClick={onClose} className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]">
          <X className="h-4 w-4" />
        </button>
      </div>
      <h2 className="mt-1 break-words text-xl font-semibold leading-snug">{tx.description}</h2>
      <p className="mt-1 text-[30px] font-light tabular-nums tracking-[-0.02em]">{formatBRL(isIncome ? Math.abs(tx.amount) : -Math.abs(tx.amount), { decimals: 2, masked, showSign: true })}</p>

      <dl className="mt-5 space-y-1.5">
        <Fact label="Tag">
          <InlineSelect
            value={primary}
            ariaLabel="Tag do lançamento aberto"
            onChange={(val) => updateTransaction(tx.id, { tagIds: replacePrimaryTag(tx.tagIds, val) })}
            className="w-full"
            options={[
              { value: '', label: 'Sem tag', color: 'var(--border-strong)', muted: true },
              ...getTagsFor(state.tags, getTransactionDirection(tx, state.accounts), [primary]).map((tag) => ({ value: tag.id, label: tag.name, color: tag.color })),
            ]}
          />
        </Fact>
        <Fact label="Meta">
          {isIncome ? (
            <span data-testid="tx-income-meta-badge" className="text-[var(--text-secondary)]">{isCardRefund(tx, state.accounts) ? 'Estorno, reduz os gastos' : 'Entrada'}</span>
          ) : (
            <InlineSelect
              data-ref="TRA-21.a"
              value={tx.bucketId ?? ''}
              ariaLabel={`Meta de ${tx.description}`}
              onChange={(val) => updateTransaction(tx.id, { bucketId: val || null })}
              className="w-full"
              options={[
                { value: '', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
                ...state.buckets.map((b) => ({ value: b.id, label: b.name, color: b.color })),
              ]}
            />
          )}
        </Fact>
        <Fact label="Conta">{place.accountLabel}</Fact>
        {getTransactionOrigin(state, tx).map((fact) => <Fact key={fact.label} label={fact.label === 'Meta' || fact.label === 'Tag' ? `Por que a ${fact.label.toLowerCase()}` : fact.label}>{fact.text}</Fact>)}
      </dl>

      {isBill ? (
        <p className="mt-6 text-[var(--text-secondary)]">
          É uma conta fixa. <button type="button" className={LINK} onClick={() => setActiveRoute('bills')}>Ver em Contas fixas</button>
        </p>
      ) : (
        habit && (
          <section data-ref="TRA-21.b" className="mt-6">
            {visits.length > 1 && (
              <>
                <h3 className="font-medium">{visits.length} vezes em {getMonthName(month)}</h3>
                <ul className="mt-1.5 text-[13px]">
                  {visits.slice(0, SHOWN).map((v) => (
                    <li key={v.id} className="flex min-h-7 items-center justify-between tabular-nums text-[var(--text-secondary)]">
                      <span>{formatDateBR(v.date)}</span>
                      <span>{formatBRL(v.amount, { decimals: 2, masked })}</span>
                    </li>
                  ))}
                </ul>
                {visits.length > SHOWN && (
                  <button type="button" className={`mt-1 text-[13px] ${LINK}`} onClick={() => navigateToTransactions({ only: { label: habit.name, ids: visits.map((v) => v.id) } })}>Ver as {visits.length}</button>
                )}
              </>
            )}
            <p className="mt-3 text-[var(--text-secondary)]">
              {habit.streak > 1 ? `${getStreakText(habit.streak)}, ${getFrequency(habit)}. ` : habit.visits.length === 1 ? 'Primeira vez neste lugar em um ano. ' : `${habit.visits.length} vezes em um ano. `}
              {habit.visits.length > 1 && <button type="button" data-testid="tx-to-habit" className={LINK} onClick={() => openHabit(habit.key)}>Ver em Hábitos</button>}
            </p>
          </section>
        )
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <Button size="sm" onClick={onEdit}>Editar</Button>
        <Button size="sm" onClick={onSplit}>Dividir</Button>
        <Button size="sm" data-testid="tx-make-rule" onClick={() => setRuling(true)}>Criar regra</Button>
      </div>
      {backendStatus.online && <TransactionHistory key={tx.id} tx={tx} masked={masked} />}
      <p className="mt-6 text-[13px] text-[var(--text-secondary)]">↑ ↓ troca de linha, espaço marca</p>
      <RuleEditor open={isRuling} rule={null} start={start} onClose={() => setRuling(false)} />
    </aside>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid min-h-9 grid-cols-[92px_minmax(0,1fr)] items-center gap-3">
    <dt className="text-[13px] text-[var(--text-secondary)]">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);
