import React, { useCallback, useMemo, useState } from 'react';
import {
  CalendarClock,
  ChevronDown,
  ExternalLink,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Unlink,
} from 'lucide-react';
import { RunwayChart } from '../components/accounts/RunwayChart';
import { getRunway } from '../domain/ahead';
import { CardDaysModal } from '../components/accounts/CardDaysModal';
import { EditAccountModal } from '../components/accounts/EditAccountModal';
import { getPlaceColors, MoneyBar } from '../components/accounts/MoneyBar';
import { NewAccountModal } from '../components/accounts/NewAccountModal';
import { Story, type StoryFigure } from '../components/accounts/Story';
import { useInfoTip } from '../components/accounts/useInfoTip';
import { PluggyConnectButton } from '../components/integrations/PluggyConnectButton';
import { Button, DropdownMenu, type DropdownMenuItem } from '../components/ui/DataTableControls';
import { TipContent } from '../components/ui/HoverTip';
import { InlineSelect } from '../components/ui/InlineSelect';
import { getAccountName } from '../components/ui/accountName';
import { InstitutionBadge, resolveInstitutionDisplay } from '../components/ui/InstitutionBadge';
import { SpringProgressBar } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';
import {
  getAccountBalancesSummary,
  getCreditCardInvoices,
  round2,
  type CreditCardInvoicesGroup,
} from '../domain/calculations';
import { todayIso } from '../domain/localDate';
import { getMonthTitle } from '../domain/narrative';
import { getAccountsStory, getMoneyPlaces } from '../domain/stories/accounts';
import type { FinancialAccount, PluggyItemConnection } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { formatCardDays, getOwedBills } from '../utils/billStatus';
import { cn, formatBRL, formatDateBR, formatPercent, formatSyncTimestampBR } from '../utils/format';

type SortKey = 'balance' | 'name' | 'institution';

const displayOf = (account: FinancialAccount) =>
  resolveInstitutionDisplay(account.institutionName, account.name, account.type, account.accentColor);
const labelOf = (account: FinancialAccount) => displayOf(account).accountLabel;

const isEmpty = (account: FinancialAccount) =>
  Math.abs(account.availableBalance) < 0.005 && account.reservesBalance < 0.005;

const compareBy = (sortBy: SortKey, a: FinancialAccount, b: FinancialAccount) =>
  sortBy === 'balance'
    ? 0
    : (sortBy === 'institution' ? a.institutionName.localeCompare(b.institutionName, 'pt-BR') : 0) ||
      a.name.localeCompare(b.name, 'pt-BR');

function SectionTitle({ id, children, aside }: { id: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-4 pb-2">
      <h2 id={id} className="text-xl font-normal tracking-tight">
        {children}
      </h2>
      {aside}
    </div>
  );
}

function Mark({ account }: { account: FinancialAccount }) {
  return (
    <InstitutionBadge
      name={account.institutionName}
      accountName={account.name}
      accountType={account.type}
      color={account.accentColor}
      size="sm"
    />
  );
}

const LIST = 'divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]';

export function AccountsPage() {
  const {
    state,
    selectedMonth,
    privacyMode: masked,
    isSyncing,
    syncPluggy,
    setActiveRoute,
    navigateToTransactions,
    deleteAccount,
    backendStatus,
    canResetDemo,
    disconnectPluggyItem,
  } = useFinance();
  const { info, action } = useInfoTip();
  const today = todayIso();
  const currentYear = today.slice(0, 4);

  const [sortBy, setSortBy] = useState<SortKey>('balance');
  const [focus, setFocus] = useState<string | null>(null);
  const [emptyOpen, setEmptyOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialAccount | null>(null);
  const [daysOf, setDaysOf] = useState<FinancialAccount | null>(null);

  const summary = useMemo(() => getAccountBalancesSummary(state, selectedMonth, today), [state, selectedMonth, today]);
  const groups = useMemo(() => getCreditCardInvoices(state, selectedMonth, today), [state, selectedMonth, today]);
  const runway = useMemo(() => getRunway(state, today), [state, today]);
  const story = useMemo(() => getAccountsStory(state, today, runway), [state, today, runway]);
  const nameOf = useCallback(
    (account: FinancialAccount) => getAccountName(state.accounts, account),
    [state.accounts]
  );
  const places = useMemo(() => getMoneyPlaces(state, nameOf), [state, nameOf]);
  const colors = useMemo(() => getPlaceColors(places), [places]);
  const connections = useMemo(() => new Map(state.connections.map((c) => [c.id, c])), [state.connections]);

  const banks = useMemo(
    () =>
      state.accounts
        .filter((a) => a.type !== 'CREDIT_CARD')
        .sort((a, b) => compareBy(sortBy, a, b) || b.availableBalance - a.availableBalance),
    [state.accounts, sortBy]
  );
  const cards = useMemo(
    () => [...groups].sort((a, b) => compareBy(sortBy, a.account, b.account) || b.totalUnpaid - a.totalUnpaid),
    [groups, sortBy]
  );
  const withMoney = banks.filter((a) => !isEmpty(a));
  const empty = banks.filter(isEmpty);
  const reserveAccounts = banks.filter((a) => a.reservesBalance > 0).length;
  const othersMoney = (state.cofrinhos ?? []).filter((c) => c.excludeFromTotals && c.currentBalance > 0);

  const owed = useMemo(() => {
    const all = groups.map(getOwedBills);
    const sum = (key: 'open' | 'closed' | 'future') => round2(all.reduce((acc, o) => acc + o[key], 0));
    return { open: sum('open'), closed: sum('closed'), future: sum('future') };
  }, [groups]);

  const figures: Partial<Record<string, StoryFigure>> = {
    available: { color: 'var(--text-primary)', tip: <TipContent masked={masked} title="Nas contas hoje" rows={places.filter((p) => p.kind === 'account').map((p) => ({ label: p.label, amount: p.amount }))} /> },
    reserves: {
      color: 'var(--semantic-save)',
      tip: (
        <TipContent
          masked={masked}
          title="Fora do saldo das contas"
          rows={places.filter((p) => p.kind === 'reserve').map((p) => ({ label: p.label, amount: p.amount }))}
        />
      ),
    },
    cards: {
      color: 'var(--semantic-expense)',
      onClick: () => setActiveRoute('invoices'),
      tip: (
        <TipContent
          masked={masked}
          title="Do que se forma"
          rows={[
            ...(owed.closed > 0 ? [{ label: 'Faturas fechadas', amount: owed.closed }] : []),
            ...(owed.open > 0 ? [{ label: 'Fatura aberta', amount: owed.open }] : []),
            ...(owed.future > 0 ? [{ label: 'Parcelas futuras', amount: owed.future }] : []),
            { label: 'Total no cartão', amount: summary.totalCardDebts, total: true },
            { label: 'Saldo das contas menos o cartão', amount: summary.netLiquidToday },
          ]}
          action="Clique para ver as faturas."
        />
      ),
    },
  };

  const disconnectItem = (account: FinancialAccount): DropdownMenuItem[] =>
    connections.has(account.itemId) && backendStatus.online
      ? [
          {
            label: 'Desconectar Open Finance',
            icon: <Unlink className="h-3.5 w-3.5" />,
            danger: true,
            dividerBefore: true,
            onClick: () => void disconnectPluggyItem(account.itemId),
          },
        ]
      : [];

  const menu = (account: FinancialAccount, label: string, items: DropdownMenuItem[]) => {
    const disconnect = disconnectItem(account);
    return (
      <DropdownMenu
        trigger={
          <button
            type="button"
            aria-label={label}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        }
        items={[
          ...items,
          {
            label: 'Ver transações',
            icon: <ExternalLink className="h-3.5 w-3.5" />,
            onClick: () => navigateToTransactions({ accountId: account.id }),
          },
          ...disconnect,
          {
            label: account.type === 'CREDIT_CARD' ? 'Excluir cartão' : 'Excluir conta',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            dividerBefore: disconnect.length === 0,
            onClick: () => deleteAccount(account.id),
          },
        ]}
      />
    );
  };

  const renderBank = (account: FinancialAccount) => {
    const label = labelOf(account);
    const { institution } = displayOf(account);
    const color = colors.get(`account-${account.id}`);
    return (
      <li
        key={account.id}
        data-testid={`account-card-${account.id}`} data-ref="CON-05.a"
        onPointerEnter={(e) => e.pointerType !== 'touch' && !isEmpty(account) && setFocus(account.id)}
        onPointerLeave={() => setFocus(null)}
        className={cn(
          'grid grid-cols-[32px_minmax(0,1fr)_auto_36px] items-center gap-x-3 py-[7px] transition-[background-color,opacity] duration-150 hover:bg-[var(--bg-subtle)] sm:grid-cols-[32px_minmax(0,1fr)_minmax(0,220px)_150px_36px]',
          focus !== null && focus !== account.id && 'opacity-45'
        )}
      >
        <Mark account={account} />
        <button
          type="button"
          onClick={() => navigateToTransactions({ accountId: account.id })}
          aria-label={`Extrato de ${label}`}
          title="Ver o extrato"
          className="min-w-0 rounded-[6px] text-left"
        >
          <span className="flex items-center gap-2 text-sm">
            <span className="truncate">{label}</span>
            {color && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: color }} />}
          </span>
          <span className="block truncate text-xs text-[var(--text-tertiary)]">
            {[
              !label.includes(institution) && institution,
              !/poupança|conta/i.test(label) && (account.type === 'SAVINGS' ? 'Poupança' : 'Conta corrente'),
              account.maskedNumber,
              !connections.has(account.itemId) && 'manual',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </button>
        <span className="truncate text-xs text-[var(--text-secondary)] max-sm:hidden">
          {account.reservesBalance > 0 && (reserveAccounts > 1
            ? `mais ${formatBRL(account.reservesBalance, { masked })} guardados`
            : 'os cofrinhos ficam aqui')}
        </span>
        <span
          className={cn(
            'text-right text-base tabular-nums',
            account.availableBalance < 0 && 'text-[var(--semantic-expense)]'
          )}
        >
          {formatBRL(account.availableBalance, { masked })}
        </span>
        {menu(account, `Menu da conta ${account.name}`, [
          {
            label: 'Editar saldo e reservas',
            icon: <Pencil className="h-3.5 w-3.5" />,
            onClick: () => setEditing(account),
          },
        ])}
      </li>
    );
  };

  const renderCard = (group: CreditCardInvoicesGroup) => {
    const { account: card, openBill, totalUnpaid, creditLimitUsagePercent: usage } = group;
    const limit = card.creditLimit ?? 0;
    const amount = openBill?.remainingAmount ?? 0;
    const cardOwed = getOwedBills(group);
    return (
      <li
        key={card.id}
        data-testid={`account-card-${card.id}`} data-ref="CON-06.a"
        className="grid grid-cols-[32px_minmax(0,1fr)_auto_36px] items-center gap-x-3 gap-y-3 py-[7px] transition-colors hover:bg-[var(--bg-subtle)] sm:grid-cols-[32px_minmax(0,1fr)_minmax(0,220px)_150px_36px]"
      >
        <Mark account={card} />
        <div className="min-w-0">
          <p className="truncate text-sm">
            {labelOf(card)}{' '}
            <span className="text-xs text-[var(--text-tertiary)]">{card.maskedNumber}</span>
          </p>
          <button
            type="button"
            onClick={() => setDaysOf(card)}
            data-testid={`card-closing-btn-${card.id}`} data-ref="CON-06.b"
            title="Mudar os dias de fechamento e vencimento"
            className="max-w-full truncate rounded-[4px] text-left text-xs text-[var(--text-tertiary)] underline decoration-dotted underline-offset-[3px] hover:text-[var(--text-primary)]"
          >
            {card.closingDay && card.dueDay ? formatCardDays(card) : 'Informar fechamento e vencimento'}
          </button>
        </div>
        {limit > 0 ? (
          <button
            type="button"
            className="min-w-0 rounded-[4px] text-left max-sm:order-last max-sm:col-span-2 max-sm:col-start-2"
            aria-label={`Limite usado: ${formatPercent(usage, { decimals: 0, masked })}`}
            {...info(
              <TipContent
                masked={masked}
                title="Limite do cartão"
                rows={[
                  ...(cardOwed.closed > 0 ? [{ label: 'Faturas fechadas', amount: cardOwed.closed }] : []),
                  ...(cardOwed.open > 0 ? [{ label: 'Fatura aberta', amount: cardOwed.open }] : []),
                  ...(cardOwed.future > 0 ? [{ label: 'Parcelas futuras', amount: cardOwed.future }] : []),
                  { label: 'Usado', amount: totalUnpaid, total: true },
                  { label: 'Livre', amount: Math.max(0, limit - totalUnpaid) },
                ]}
              />
            )}
          >
            <span className="mb-1.5 block text-xs text-[var(--text-secondary)]">
              {formatPercent(usage, { decimals: 0, masked })} do limite
            </span>
            <SpringProgressBar value={usage} color="var(--semantic-expense)" height={4} className="border-0" />
          </button>
        ) : (
          <span className="max-sm:hidden" />
        )}
        <button
          type="button"
          onClick={() => setActiveRoute('invoices')}
          title="Ver as faturas"
          className="rounded-[6px] text-right"
        >
          <span className="block text-base tabular-nums">{formatBRL(amount, { masked })}</span>
          <span className="block text-xs text-[var(--text-tertiary)]">
            {!openBill || amount === 0
              ? 'nada a pagar'
              : openBill.dueDateKnown
                ? openBill.dueDate < today
                  ? `venceu em ${formatDateBR(openBill.dueDate)}`
                  : `vence em ${formatDateBR(openBill.dueDate)}`
                : `fatura de ${getMonthTitle(openBill.month, currentYear)}`}
          </span>
        </button>
        {menu(card, `Ações para ${card.name}`, [
          {
            label: 'Configurar fechamento',
            icon: <CalendarClock className="h-3.5 w-3.5" />,
            onClick: () => setDaysOf(card),
          },
          {
            label: 'Editar limite e nome',
            icon: <Pencil className="h-3.5 w-3.5" />,
            onClick: () => setEditing(card),
          },
        ])}
      </li>
    );
  };

  const renderConnection = (conn: PluggyItemConnection) => {
    const broken = conn.status === 'LOGIN_ERROR';
    return (
      <li key={conn.id} data-testid={`pluggy-connection-${conn.id}`} data-ref="CON-07.a" className="flex min-h-10 items-center gap-3 py-1.5 text-sm">
        <span className="min-w-0 flex-1 truncate">{conn.institutionName}</span>
        <span className={cn('text-right text-xs', broken ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-tertiary)]')}>
          {conn.status === 'UPDATING'
            ? 'Atualizando'
            : broken
              ? `Precisa entrar de novo · ${formatSyncTimestampBR(conn.lastSyncedAt)}`
              : `Atualizado ${formatSyncTimestampBR(conn.lastSyncedAt).toLowerCase()}`}
          {conn.nextSyncAt && !broken && conn.status !== 'UPDATING' && (
            <span className="max-sm:block">
              <span className="max-sm:hidden"> · </span>próxima a partir de {formatSyncTimestampBR(conn.nextSyncAt)}
            </span>
          )}
        </span>
        {broken && backendStatus.online && (
          <PluggyConnectButton reconnectItemId={conn.id} label="Reconectar" variant="secondary" size="sm" />
        )}
        {backendStatus.online && (
          <button
            type="button"
            onClick={() => void disconnectPluggyItem(conn.id)}
            aria-label={`Desconectar ${conn.institutionName}`}
            title="Desconectar"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--semantic-expense-soft)] hover:text-[var(--semantic-expense)]"
          >
            <Unlink className="h-4 w-4" />
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-7">
      <PageHeader
        title="Contas"
        code="CON"
        headline={<Story headline masked={masked} parts={story.headline} />}
        detail={
          story.detail.length > 0 ? (
            <Story masked={masked} parts={story.detail} figures={figures} />
          ) : (
            state.accounts.length === 0 && 'Conecte um banco ou cadastre uma conta para ver o saldo aqui.'
          )
        }
        aside={
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setNewOpen(true)}
            data-testid="add-account-btn" data-ref="CON-03"
          >
            Nova conta
          </Button>
        }
      />

      {runway && runway.events.length > 0 && runway.start > 0 && <RunwayChart runway={runway} today={today} />}

      {places.length > 0 && (
        <MoneyBar
          places={places}
          colors={colors}
          focus={focus}
          onFocus={setFocus}
          accountName={(id) => {
            const account = state.accounts.find((a) => a.id === id);
            return account ? nameOf(account) : '';
          }}
          masked={masked}
        />
      )}

      {banks.length > 0 && (
        <section aria-labelledby="bank-accounts-heading" data-ref="CON-05">
          <SectionTitle
            id="bank-accounts-heading"
            aside={
              state.accounts.length > 2 && (
                <InlineSelect
                  ariaLabel="Ordenar contas"
                  value={sortBy}
                  onChange={(val) => setSortBy(val as SortKey)}
                  className="border-transparent bg-transparent [&>span>span]:!text-[var(--text-secondary)]"
                  options={[
                    { value: 'balance', label: 'Maior valor primeiro' },
                    { value: 'name', label: 'Por nome' },
                    { value: 'institution', label: 'Por banco' },
                  ]}
                />
              )
            }
          >
            Contas
          </SectionTitle>
          <ul className={LIST}>
            {withMoney.map(renderBank)}
            {empty.length > 0 && (
              <li>
                <button
                  type="button"
                  aria-expanded={emptyOpen}
                  data-ref="CON-05.b"
                  onClick={() => setEmptyOpen((prev) => !prev)}
                  className="flex min-h-10 w-full items-center gap-2 text-left text-sm text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                >
                  <ChevronDown className={cn('h-4 w-4 transition-transform', emptyOpen && 'rotate-180')} />
                  <span className="truncate">
                    {empty.length === 1 ? '1 conta sem saldo' : `${empty.length} contas sem saldo`}
                    {!emptyOpen && `: ${empty.map(nameOf).join(', ')}`}
                  </span>
                </button>
              </li>
            )}
            {emptyOpen && empty.map(renderBank)}
          </ul>
          {othersMoney.length > 0 && (
            <p data-ref="CON-05.c" className="mt-3 text-xs text-[var(--text-tertiary)]">
              Fora das somas, por ser de outra pessoa:{' '}
              {othersMoney
                .map((c) => `${c.name}, ${formatBRL(c.currentBalance, { masked })}${c.ownerLabel ? ` (${c.ownerLabel})` : ''}`)
                .join('; ')}
              .
            </p>
          )}
        </section>
      )}

      {cards.length > 0 && (
        <section aria-labelledby="cards-heading" data-ref="CON-06">
          <SectionTitle
            id="cards-heading"
            aside={
              <Button variant="ghost" size="sm" onClick={() => setActiveRoute('invoices')}>
                Ver faturas
              </Button>
            }
          >
            Cartões
          </SectionTitle>
          <ul className={LIST}>{cards.map(renderCard)}</ul>
        </section>
      )}

      <section aria-labelledby="connections-heading" data-ref="CON-07">
        <SectionTitle
          id="connections-heading"
          aside={
            <Button
              variant="secondary"
              size="sm"
              loading={isSyncing}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              data-testid="accounts-sync-btn" data-ref="CON-07.b"
              {...action(<TipContent title="Lê saldos, compras e faturas que a Pluggy já buscou nos bancos." />, () => void syncPluggy())}
            >
              Sincronizar
            </Button>
          }
        >
          Conexões
          {canResetDemo && (
            <span className="text-sm text-[var(--text-tertiary)]"> de exemplo</span>
          )}
        </SectionTitle>
        {state.connections.length > 0 ? (
          <ul className={LIST}>{state.connections.map(renderConnection)}</ul>
        ) : (
          <p className="border-t border-[var(--border-subtle)] pt-3 text-sm text-[var(--text-secondary)]">
            Nenhum banco conectado. Os saldos são os que você digitar.
          </p>
        )}
      </section>

      {state.debts.length === 0 && (
        <p className="text-sm text-[var(--text-secondary)]">
          Tem um financiamento ou empréstimo?{' '}
          <button
            type="button"
            data-testid="accounts-open-debts" data-ref="CON-08"
            onClick={() => setActiveRoute('debts')}
            className="rounded-[4px] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
          >
            Cadastrar dívida
          </button>
        </p>
      )}

      <NewAccountModal open={newOpen} onClose={() => setNewOpen(false)} />
      <EditAccountModal account={editing} onClose={() => setEditing(null)} />
      <CardDaysModal card={daysOf} onClose={() => setDaysOf(null)} />
    </div>
  );
}
