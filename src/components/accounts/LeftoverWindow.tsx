import React from 'react';
import { ChevronRight } from 'lucide-react';
import { round2 } from '../../domain/calculations';
import type { LeftoverPlaces } from '../../domain/leftoverPlaces';
import type { FinancialAccount } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { getAccountName } from '../ui/accountName';
import { TipContent, type TipRow } from '../ui/HoverTip';
import { InstitutionBadge } from '../ui/InstitutionBadge';
import { Modal } from '../ui/MotionPrimitives';

/** How much each account changed and, inside it, what stayed there and what it earned. */
export function listAccountChanges(places: LeftoverPlaces, all: readonly FinancialAccount[]): TipRow[] {
  return places.accounts.flatMap(({ account, change, yielded, dividends, tickers }) => {
    const moved = round2(change - yielded - dividends);
    const parts = [
      { label: moved < 0 ? 'Saldo que saiu' : 'Saldo que ficou', amount: moved },
      { label: 'Rendimento do saldo', amount: yielded },
      { label: tickers.length > 0 ? `Dividendos, ${tickers.join(', ')}` : 'Dividendos', amount: dividends },
    ].filter((part) => part.amount !== 0);
    return [
      { label: getAccountName(all, account), amount: change },
      ...(yielded !== 0 || dividends !== 0 ? parts.map((part) => ({ ...part, part: true })) : []),
    ];
  });
}

/** The accounts part of the hover of a leftover, the same on Home and on the budget. */
export function LeftoverPlacesTip({ places }: { places: LeftoverPlaces }) {
  const { state, privacyMode: masked } = useFinance();
  return (
    <div data-testid="leftover-places" className="mt-3">
      <TipContent
        masked={masked}
        title={places.leftover < 0 ? 'De onde saiu' : 'Onde está'}
        rows={[
          ...listAccountChanges(places, state.accounts),
          ...places.others,
        ]}
        action="Clique para ver conta por conta."
      />
    </div>
  );
}

export interface LeftoverWindowProps {
  open: boolean;
  onClose: () => void;
  places: LeftoverPlaces;
  /** "dezembro", or "outubro a dezembro". */
  period: string;
  /** The period ends today, so the last balance is the current one. */
  isCurrent: boolean;
}

/** Where the leftover is, account by account. Each one opens the transactions that changed it. */
export function LeftoverWindow({ open, onClose, places, period, isCurrent }: LeftoverWindowProps) {
  const { state, privacyMode: masked, navigateToTransactions } = useFinance();
  const money = (value: number) => formatBRL(value, { masked });
  const signed = (value: number) => (masked ? money(0) : formatBRL(value, { showSign: value > 0 }));
  const { accounts, others, leftover } = places;
  const short = leftover < 0;

  return (
    <Modal
      code="GER-14"
      open={open}
      onClose={onClose}
      maxWidth="max-w-2xl"
      title={`${short ? 'Faltaram' : 'Sobraram'} ${money(Math.abs(leftover))} em ${period}`}
      subtitle={short ? 'De quais contas o dinheiro saiu.' : 'Em quais contas o dinheiro está.'}
    >
      <div data-testid="leftover-window" className="text-sm">
        {accounts.length === 0 && (
          <p className="pb-3 text-[var(--text-secondary)]">O saldo das suas contas não mudou no período.</p>
        )}
        <ul>
          {accounts.map(({ account, opening, closing, incoming, outgoing, change, yielded, dividends, tickers, transactionIds }) => {
            const name = getAccountName(state.accounts, account);
            return (
              <li key={account.id} className="border-b border-[var(--border-subtle)]">
                <button
                  type="button"
                  data-ref="GER-14.a"
                  data-testid={`leftover-account-${account.id}`}
                  aria-label={`${name}: ${signed(change)}. Ver os lançamentos`}
                  onClick={() => {
                    onClose();
                    navigateToTransactions({
                      only: { label: `${name} em ${period}`, ids: transactionIds },
                      includeInternal: true,
                      includeHidden: true,
                    });
                  }}
                  className="group -mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-[8px] px-2 py-[7px] text-left transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <InstitutionBadge name={account.institutionName} accountName={account.name} accountType={account.type} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-4 font-semibold">
                      <span className="truncate">{name}</span>
                      <span className="shrink-0 tabular-nums">{signed(change)}</span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap justify-between gap-x-4 text-xs tabular-nums text-[var(--text-secondary)]">
                      <span>
                        tinha {money(opening)}, {isCurrent ? 'tem' : 'ficou com'} {money(closing)}
                      </span>
                      <span>
                        entraram {money(incoming)}, saíram {money(outgoing)}
                      </span>
                      {(yielded !== 0 || dividends !== 0) && (
                        <span className="basis-full">
                          {[
                            yielded !== 0 && `${money(yielded)} são rendimento do saldo`,
                            dividends !== 0 && `${money(dividends)} são dividendos${tickers.length > 0 ? ` de ${tickers.join(', ')}` : ''}`,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)]" />
                </button>
              </li>
            );
          })}
        </ul>
        {others.length > 0 && (
          <div data-ref="GER-14.b" className="border-b border-[var(--border-subtle)] py-[7px] pr-7">
            <p className="mb-1.5 text-xs text-[var(--text-secondary)]">
              Mudaram o saldo, mas não são entrada nem gasto do período
            </p>
            {others.map(({ label, amount }) => (
              <p key={label} className="flex justify-between gap-4 py-0.5">
                <span>{label}</span>
                <span className="shrink-0 tabular-nums">{signed(amount)}</span>
              </p>
            ))}
          </div>
        )}
        <p className="flex justify-between gap-4 pr-7 pt-3 font-semibold">
          <span>{short ? 'Faltou' : 'Sobrou'}</span>
          <span className="tabular-nums">{signed(leftover)}</span>
        </p>
      </div>
    </Modal>
  );
}
