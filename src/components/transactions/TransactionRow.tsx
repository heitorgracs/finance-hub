import React from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Edit3,
  Eye,
  EyeOff,
  GitFork,
  HandCoins,
  MoreVertical,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { TransactionPatch } from '../../data/provider';
import { getCoverOwner, isCardRefund, isInvestmentAporte, round2, type CoverSuggestion } from '../../domain/calculations';
import { getTagsFor, getTransactionDirection } from '../../domain/classification';
import { getTransactionOrigin } from '../../domain/stories/transactionOrigin';

import type { BudgetBucket, ReserveUse, Transaction, TransactionReviewReason } from '../../domain/types';
import { getReserveUsePatch, useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { useInfoTip } from '../accounts/useInfoTip';
import { DropdownMenu } from '../ui/DataTableControls';
import { Checkbox } from '../ui/Checkbox';
import { TipContent } from '../ui/HoverTip';
import { InlineSelect } from '../ui/InlineSelect';
import { InstitutionBadge, resolveInstitutionDisplay } from '../ui/InstitutionBadge';
import { TransactionHistory } from './TransactionHistory';

const REVIEW_REASON_LABELS: Record<TransactionReviewReason, string> = {
  OWNER_TRANSFER_UNPAIRED: 'Pix no seu nome sem a outra ponta',
  POSSIBLE_13TH: 'Pode ser o 13º salário',
};

const THIRTEENTH_TAG_ID = 'tag-decimo-terceiro';

/** A select that reads as plain text until the pointer or the keyboard reaches it. */
const QUIET_SELECT =
  '-ml-2 w-[calc(100%+8px)] border-transparent bg-transparent hover:border-[var(--border-default)] hover:bg-[var(--bg-canvas)] aria-expanded:border-[var(--border-strong)] ' +
  '[&>span>span:first-child:not(:last-child)]:hidden [&>svg]:hidden md:[&>svg]:block md:[&>svg]:opacity-0 md:group-hover:[&>svg]:opacity-60 [&:is(:hover,:focus-visible,[aria-expanded=true])>svg]:!opacity-100';

export const ROW_GRID =
  'max-md:grid max-md:grid-cols-[28px_minmax(0,1fr)_minmax(0,1fr)_96px_32px] max-md:items-center max-md:gap-x-2';

function useReviewActions() {
  const { state, updateTransaction, pushToast } = useFinance();
  const answer = (tx: Transaction, title: string, patch: TransactionPatch) => {
    updateTransaction(tx.id, { ...patch, review: null });
    pushToast({ title, description: tx.description, variant: 'success' });
  };
  return (tx: Transaction) => {
    if (tx.review === 'POSSIBLE_13TH') {
      const hasTag = state.tags.some((tag) => tag.id === THIRTEENTH_TAG_ID);
      return [
        {
          label: 'É 13º',
          onClick: () =>
            answer(
              tx,
              hasTag ? 'Marcado como 13º' : 'Confirmado, mas a tag de 13º não existe',
              hasTag ? { tagIds: [...new Set([THIRTEENTH_TAG_ID, ...tx.tagIds])] } : {}
            ),
        },
        { label: 'É salário normal', onClick: () => answer(tx, 'Confirmado como salário', {}) },
      ];
    }
    const kind = tx.type === 'INCOME' ? 'renda' : 'gasto';
    return [
      {
        label: 'É transferência minha',
        onClick: () => answer(tx, 'Marcado como transferência sua', { isInternalTransfer: true }),
      },
      {
        label: `É ${kind}`,
        onClick: () => answer(tx, `Confirmado como ${kind}`, { isInternalTransfer: false }),
      },
    ];
  };
}

export interface TransactionRowProps {
  tx: Transaction;
  bucketMap: Map<string, BudgetBucket>;
  /** False when the row already sits under its day. */
  showDate: boolean;
  /** Someone else's money that may have paid part of it. */
  coverSuggestion?: CoverSuggestion;
  /** Owner of the cofrinho, when the money went into someone else's. */
  reservedFor?: string;
  /** What someone else paid of it, already confirmed. */
  covered: number;
  selected: boolean;
  onToggleSelected: () => void;
  onEdit: () => void;
  onSplit: () => void;
}

export function TransactionRow({
  tx,
  bucketMap,
  showDate,
  coverSuggestion,
  reservedFor,
  covered,
  selected,
  onToggleSelected,
  onEdit,
  onSplit,
}: TransactionRowProps) {
  const {
    state,
    privacyMode: masked,
    updateTransaction,
    deleteTransaction,
    toggleInternalTransfer,
    toggleHiddenFromReports,
    pushToast,
    backendStatus,
    newTransactionIds,
  } = useFinance();
  const { bind, info, action } = useInfoTip();
  const getReviewActions = useReviewActions();

  const account = state.accounts.find((a) => a.id === tx.accountId);
  const place = resolveInstitutionDisplay(
    account?.institutionName ?? 'Conta',
    account?.name,
    account?.type,
    account?.accentColor
  );
  const primaryTagId = tx.tagIds[0] ?? '';
  const isIncome = tx.type === 'INCOME';
  const isRefund = isCardRefund(tx, state.accounts);
  const isAporte = isInvestmentAporte(tx, bucketMap);
  const isInvestment = isAporte || tx.cashFlowCategory === 'RESGATE';
  const isMuted = tx.isInternalTransfer || tx.isHiddenFromReports;

  const reserveUses: Record<ReserveUse, { fact: string; label: string }> = {
    SPENDING: { fact: `Pago para ${reservedFor}`, label: 'Foi um gasto meu' },
    DEBT: { fact: `Dívida paga para ${reservedFor}`, label: 'Paguei uma dívida' },
    TRANSFER: { fact: `Transferência para ${reservedFor}`, label: 'Só transferi, sem gasto nem dívida' },
  };
  const reserveActions = reservedFor
    ? (Object.keys(reserveUses) as ReserveUse[])
        .filter((use) => use !== tx.reserveUse)
        .map((use) => ({
          label: reserveUses[use].label,
          icon: <HandCoins className="h-3.5 w-3.5" />,
          onClick: () => {
            updateTransaction(tx.id, getReserveUsePatch(use));
            pushToast({
              title: reserveUses[use].fact,
              description: use === 'SPENDING' ? 'Agora escolha a meta e a tag.' : tx.description,
              variant: 'success',
            });
          },
        }))
    : [];

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      pushToast({ title: `${code} copiado`, description: tx.description, variant: 'success' });
    } catch {
      pushToast({ title: 'O navegador não deixou copiar', description: `O código é ${code}.`, variant: 'warning' });
    }
  };

  const facts = [
    showDate && formatDateBR(tx.date),
    tx.installment && `Parcela ${tx.installment.current} de ${tx.installment.total}`,
    reservedFor && tx.reserveUse
      ? reserveUses[tx.reserveUse].fact
      : tx.isInternalTransfer && 'Transferência interna',
    tx.isHiddenFromReports && 'Oculta',
    isAporte && !tx.isInternalTransfer && 'Aporte',
    tx.cashFlowCategory === 'RESGATE' && 'Resgate',
    tx.splitParentId && 'Dividida',
    covered > 0 &&
      `Sua parte: ${formatBRL(round2(tx.amount - covered), { masked })}. ${getCoverOwner(state, tx.coveredBy!)} pagou ${formatBRL(covered, { masked })}`,
  ].filter(Boolean);

  return (
    <tr
      data-testid="tx-row" data-ref="TRA-08.b"
      data-tx-id={tx.id}
      className={cn(
        'group text-sm transition-colors hover:bg-[var(--bg-subtle)]',
        ROW_GRID,
        'max-md:border-b max-md:border-[var(--border-subtle)] max-md:py-2.5',
        selected && 'bg-[var(--accent-soft)]'
      )}
    >
      <td className="max-md:col-start-1 max-md:row-start-2 max-md:justify-self-center md:rounded-l-[8px] md:pl-2">
        <Checkbox
          checked={selected}
          onChange={onToggleSelected}
          ariaLabel={`Selecionar ${tx.description}`}
          className={cn(
            'flex transition-opacity max-md:opacity-70',
            !selected && 'md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100'
          )}
        />
      </td>

      <td className="max-md:col-start-1 max-md:row-start-1 md:py-2">
        <span
          className={cn('flex w-fit', isMuted && 'opacity-60')}
          {...bind(
            <TipContent
              title={place.accountLabel}
              facts={[place.institution !== place.accountLabel && place.institution, account?.maskedNumber]}
            />
          )}
        >
          <InstitutionBadge
            name={account?.institutionName ?? 'Conta'}
            accountName={account?.name}
            accountType={account?.type}
            color={account?.accentColor}
            size="xs"
          />
          <span className="sr-only">{place.accountLabel}</span>
        </span>
      </td>

      <td className="min-w-0 max-md:col-span-2 max-md:col-start-2 max-md:row-start-1 md:py-2 md:pr-4">
        <div className="flex items-center gap-2.5">
        {tx.code && (
          <button
            type="button"
            data-testid="tx-code" data-ref="TRA-08.h"
            aria-label={`Copiar o código ${tx.code}`}
            className="min-w-[3.25rem] shrink-0 rounded-[6px] border border-[var(--border-default)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--text-secondary)] transition-colors hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]"
            {...action(
              <TipContent title={`Código ${tx.code}`} note="Nunca muda. Digite na busca para achar em qualquer mês." action="Clique para copiar." />,
              () => void copyCode(tx.code!)
            )}
          >
            {tx.code}
          </button>
        )}
        <button
          type="button"
          data-testid="tx-origin" data-ref="TRA-08.c"
          className={cn(
            'block min-w-0 max-w-full truncate rounded-[4px] text-left',
            isMuted ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'
          )}
          {...info(() => (
            <>
              <TipContent title={tx.description} rows={getTransactionOrigin(state, tx)} masked={masked} />
              {backendStatus.online && <TransactionHistory key={tx.id} tx={tx} masked={masked} />}
            </>
          ))}
        >
          {tx.description}
        </button>
        {newTransactionIds.has(tx.id) && (
          <span data-testid="tx-new" data-ref="TRA-08.i" className="ml-auto shrink-0 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-xs">
            novo
          </span>
        )}
        </div>
        {facts.length > 0 && (
          <p className="truncate text-xs text-[var(--text-tertiary)]">{facts.join(' · ')}</p>
        )}
        {coverSuggestion && (
          <DropdownMenu
            align="left"
            trigger={
              <button
                type="button"
                data-testid="tx-cover-badge" data-ref="TRA-08.f"
                className="inline-flex max-w-full items-center gap-1 rounded-[4px] text-left text-xs font-medium text-[var(--semantic-warning)] underline decoration-dotted underline-offset-[3px] hover:decoration-solid"
              >
                <span className="truncate">
                  {coverSuggestion.owner} pagou {formatBRL(coverSuggestion.amount, { masked })}? Confirmar
                </span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </button>
            }
            items={[
              {
                label: 'Sim, contar só a minha parte',
                onClick: () => {
                  updateTransaction(tx.id, { coveredBy: coverSuggestion.withdrawalId });
                  pushToast({ title: 'Só a sua parte conta como gasto', description: tx.description, variant: 'success' });
                },
              },
              { label: 'Não, o gasto é todo meu', onClick: () => updateTransaction(tx.id, { coveredBy: null }) },
            ]}
          />
        )}
        {reservedFor && !tx.reserveUse && (
          <DropdownMenu
            align="left"
            trigger={
              <button
                type="button"
                data-testid="tx-reserve-badge" data-ref="TRA-08.g"
                className="inline-flex max-w-full items-center gap-1 rounded-[4px] text-left text-xs font-medium text-[var(--semantic-warning)] underline decoration-dotted underline-offset-[3px] hover:decoration-solid"
              >
                <span className="truncate">Foi para {reservedFor}. Para quê?</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </button>
            }
            items={[
              ...reserveActions,
              { label: 'Mais de uma coisa: dividir', icon: <GitFork className="h-3.5 w-3.5" />, onClick: onSplit },
            ]}
          />
        )}
        {tx.review && (
          <DropdownMenu
            align="left"
            trigger={
              <button
                type="button"
                data-testid="tx-review-badge" data-ref="TRA-08.d"
                aria-label={`A confirmar: ${REVIEW_REASON_LABELS[tx.review]}`}
                className="inline-flex max-w-full items-center gap-1 rounded-[4px] text-left text-xs font-medium text-[var(--semantic-warning)] underline decoration-dotted underline-offset-[3px] hover:decoration-solid"
              >
                <span className="truncate">{REVIEW_REASON_LABELS[tx.review]}. Confirmar</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </button>
            }
            items={getReviewActions(tx)}
          />
        )}
      </td>

      <td className="min-w-0 max-md:col-start-2 max-md:row-start-2 md:pr-3">
        {isIncome ? (
          <span
            data-testid="tx-income-meta-badge"
            title={isRefund ? 'Reduz os gastos do mês; não conta como renda.' : undefined}
            className="text-xs text-[var(--text-tertiary)]"
          >
            {isRefund ? 'Estorno' : 'Entrada'}
          </span>
        ) : (
          <InlineSelect
            value={tx.bucketId ?? ''}
            ariaLabel={`Meta de ${tx.description}`}
            onChange={(val) => updateTransaction(tx.id, { bucketId: val || null })}
            className={QUIET_SELECT}
            options={[
              { value: '', label: 'Sem meta', color: 'var(--border-strong)', muted: true },
              ...state.buckets.map((b) => ({ value: b.id, label: b.name, color: b.color })),
            ]}
          />
        )}
      </td>

      <td className="min-w-0 max-md:col-span-3 max-md:col-start-3 max-md:row-start-2 md:pr-3">
        <div className="flex items-center gap-1">
          <InlineSelect
            value={primaryTagId}
            ariaLabel={`Tag de ${tx.description}`}
            onChange={(val) => updateTransaction(tx.id, { tagIds: val ? [val] : [] })}
            className={cn(QUIET_SELECT, 'min-w-0')}
            options={[
              { value: '', label: 'Sem tag', color: 'var(--border-strong)', muted: true },
              ...getTagsFor(state.tags, getTransactionDirection(tx, state.accounts), [primaryTagId]).map((tag) => ({
                value: tag.id,
                label: tag.name,
                color: tag.color,
              })),
            ]}
          />
          {tx.tagIds.length > 1 && (
            <span
              className="text-xs text-[var(--text-tertiary)] tabular-nums"
              title={tx.tagIds
                .slice(1)
                .map((id) => state.tags.find((t) => t.id === id)?.name)
                .filter(Boolean)
                .join(', ')}
            >
              +{tx.tagIds.length - 1}
            </span>
          )}
        </div>
      </td>

      <td
        className={cn(
          'whitespace-nowrap text-right tabular-nums max-md:col-start-4 max-md:row-start-1',
          isMuted
            ? 'text-[var(--text-tertiary)]'
            : isInvestment
              ? 'text-[var(--semantic-invest)]'
              : isIncome && !isRefund
                ? 'text-[var(--semantic-income)]'
                : 'text-[var(--text-primary)]'
        )}
      >
        {masked
          ? formatBRL(0, { masked })
          : formatBRL(isIncome || tx.type === 'TRANSFER' ? tx.amount : -tx.amount, {
              showSign: isIncome,
            })}
      </td>

      <td className="text-right max-md:col-start-5 max-md:row-start-1 md:rounded-r-[8px] md:pr-1">
        <DropdownMenu
          align="right"
          trigger={
            <button
              type="button"
              data-testid="tx-actions-btn" data-ref="TRA-08.e"
              aria-label={`Ações para ${tx.description}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          }
          items={[
            { label: 'Editar', icon: <Edit3 className="h-3.5 w-3.5" />, onClick: onEdit },
            { label: 'Dividir transação', icon: <GitFork className="h-3.5 w-3.5" />, onClick: onSplit },
            ...(covered > 0
              ? [
                  {
                    label: 'Contar o valor inteiro como gasto',
                    icon: <Undo2 className="h-3.5 w-3.5" />,
                    onClick: () => updateTransaction(tx.id, { coveredBy: null }),
                  },
                ]
              : []),
            ...(reservedFor
              ? reserveActions
              : [
                  {
                    label: tx.isInternalTransfer ? 'Desmarcar transferência interna' : 'Marcar transferência interna',
                    icon: <ArrowLeftRight className="h-3.5 w-3.5" />,
                    onClick: () => toggleInternalTransfer(tx.id),
                  },
                ]),
            {
              label: tx.isHiddenFromReports ? 'Mostrar nos relatórios' : 'Ocultar nos relatórios',
              icon: tx.isHiddenFromReports ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />,
              onClick: () => toggleHiddenFromReports(tx.id),
            },
            {
              label: 'Excluir',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              onClick: () => deleteTransaction(tx.id),
              danger: true,
              dividerBefore: true,
            },
          ]}
        />
      </td>
    </tr>
  );
}
