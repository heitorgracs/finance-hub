import React, { useLayoutEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { FinancialAccount, PluggyItemConnection } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { parseNumberInput } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { InstitutionBadge } from '../ui/InstitutionBadge';
import { Modal, SegmentedControl } from '../ui/MotionPrimitives';
import { IS_DEMO } from '../../data/demo';
import { isDemoSession } from '../../data/demoSession';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';
import { PluggyLinkExistingItem } from '../integrations/PluggyLinkExistingItem';

type NewAccountTab = 'pluggy' | 'manual';

interface MockPluggyInstitution {
  name: string;
  monogram: string;
  color: string;
  category: PluggyItemConnection['category'];
  description: string;
}

const MOCK_PLUGGY_INSTITUTIONS: MockPluggyInstitution[] = [
  {
    name: 'Itaú Unibanco',
    monogram: 'IT',
    color: '#EC7000',
    category: 'BANK',
    description: 'Conta Corrente, Poupança e Cartões Personnalité / Uniclass',
  },
  {
    name: 'XP Investimentos',
    monogram: 'XP',
    color: '#D4AF37',
    category: 'BROKERAGE',
    description: 'Conta Digital, Cartão Visa Infinite e Custódia',
  },
  {
    name: 'Bradesco',
    monogram: 'BR',
    color: '#CC092F',
    category: 'BANK',
    description: 'Conta Corrente Prime e Cartões de Crédito',
  },
  {
    name: 'C6 Bank',
    monogram: 'C6',
    color: '#525866',
    category: 'BANK',
    description: 'Conta Global, C6 Carbon e CDBs com liquidez',
  },
  {
    name: 'Santander',
    monogram: 'SA',
    color: '#EC0000',
    category: 'BANK',
    description: 'Conta Select e Cartões Unique / Unlimited',
  },
  {
    name: 'Banco do Brasil',
    monogram: 'BB',
    color: '#EAB308',
    category: 'BANK',
    description: 'Conta Estilo, Poupança e Ourocard',
  },
];

export function NewAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, backendStatus, canResetDemo, addAccount, connectMockPluggyInstitution, setActiveRoute } = useFinance();
  const [newModalTab, setNewModalTab] = useState<NewAccountTab>('pluggy');
  const [manualType, setManualType] = useState<FinancialAccount['type']>('CHECKING');
  const [manualInstitution, setManualInstitution] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualDigits, setManualDigits] = useState('');
  const [manualAvailable, setManualAvailable] = useState('0');
  const [manualReserves, setManualReserves] = useState('0');
  const [manualReservesCount, setManualReservesCount] = useState('0');
  const [manualLimit, setManualLimit] = useState('10000');
  const [manualClosingDay, setManualClosingDay] = useState('22');
  const [manualDueDay, setManualDueDay] = useState('2');
  const [manualNetwork, setManualNetwork] = useState<'VISA' | 'MASTERCARD' | 'ELO'>('VISA');

  const [manualError, setManualError] = useState<string | null>(null);

  const connectedInstitutionNames = useMemo(
    () => new Set(state.connections.map((c) => c.institutionName.toLowerCase())),
    [state.connections]
  );

  useLayoutEffect(() => {
    if (open) setNewModalTab('pluggy');
  }, [open]);

  const resetManualForm = () => {
    setManualType('CHECKING');
    setManualInstitution('');
    setManualName('');
    setManualDigits('');
    setManualAvailable('0');
    setManualReserves('0');
    setManualReservesCount('0');
    setManualLimit('10000');
    setManualClosingDay('22');
    setManualDueDay('2');
    setManualNetwork('VISA');
    setManualError(null);
  };

  const handleCreateManualAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const institution = manualInstitution.trim();
    const name = manualName.trim();
    if (!institution || !name) return;

    const cleanDigits = manualDigits.replace(/\D/g, '').slice(-4) || '0000';
    const isCard = manualType === 'CREDIT_CARD';
    const availableVal = isCard ? 0 : parseNumberInput(manualAvailable);
    const reservesVal = isCard ? 0 : parseNumberInput(manualReserves);
    const limitVal = isCard ? parseNumberInput(manualLimit) : 0;
    if (Number.isNaN(availableVal) || !(reservesVal >= 0) || !(limitVal >= 0)) {
      setManualError(
        isCard
          ? 'Informe um limite válido (maior ou igual a zero).'
          : 'Informe um saldo e um valor em reservas válidos.'
      );
      return;
    }
    const reservesCountVal = isCard
      ? 0
      : reservesVal > 0
        ? Math.max(1, Math.round(Number(manualReservesCount) || 1))
        : 0;

    addAccount({
      itemId: '',
      createConnection: false,
      institutionName: institution,
      name,
      type: manualType,
      maskedNumber: `•••• ${cleanDigits}`,
      availableBalance: availableVal,
      reservesBalance: reservesVal,
      reservesCount: reservesCountVal,
      creditLimit: isCard ? limitVal : undefined,
      closingDay: isCard
        ? Math.max(1, Math.min(28, Number(manualClosingDay) || 22))
        : undefined,
      dueDay: isCard ? Math.max(1, Math.min(28, Number(manualDueDay) || 2)) : undefined,
      network: isCard ? manualNetwork : undefined,
    });

    resetManualForm();
    onClose();
  };

  const showsExamples = (IS_DEMO || isDemoSession()) && !backendStatus.online;

  const handleConnectPluggyMock = (inst: MockPluggyInstitution) => {
    connectMockPluggyInstitution(inst.name, inst.category);
    onClose();
  };

  return (
    <Modal
      code="CON-09"
      open={open}
      onClose={onClose}
      title="Nova conta"
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <SegmentedControl<NewAccountTab>
          layoutId="new-account-modal-tab"
          size="sm"
          fullWidth
          value={newModalTab}
          onChange={setNewModalTab}
          options={[
            {
              value: 'pluggy',
              label: showsExamples ? 'Conexão de exemplo' : 'Conectar banco',
            },
            {
              value: 'manual',
              label: 'Conta manual',
            },
          ]}
        />

        {newModalTab === 'pluggy' ? (
          !showsExamples ? (
            <div className="space-y-4">
              <div className="space-y-2 text-sm text-[var(--text-secondary)]">
                <p>
                  Você entra no banco pela janela da Pluggy. O Finance Hub só lê os dados e nunca vê a sua
                  senha.{backendStatus.sandbox && ' O ambiente atual é de testes.'}
                </p>
                {canResetDemo && (
                  <p>
                    A primeira conta real apaga os dados de exemplo. Suas metas, tags e regras ficam.
                  </p>
                )}
              </div>

              <PluggyConnectButton
                fullWidth
                size="lg"
                onConnected={onClose}
                onGoToSettings={() => {
                  onClose();
                  setActiveRoute('settings');
                }}
              />

              {backendStatus.pluggyConfigured && (
                <>
                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-[var(--border-subtle)]" />
                    <span className="mx-3 shrink-0 text-xs font-medium text-[var(--text-tertiary)]">
                      ou use uma conexão que já existe
                    </span>
                    <div className="flex-grow border-t border-[var(--border-subtle)]" />
                  </div>

                  <PluggyLinkExistingItem onLinked={onClose} />
                </>
              )}
            </div>
          ) : (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Conexões de exemplo: a conta escolhida é criada na hora, com dados inventados.
            </p>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {MOCK_PLUGGY_INSTITUTIONS.map((inst) => {
                const alreadyConnected = connectedInstitutionNames.has(
                  inst.name.toLowerCase()
                );
                return (
                  <button
                    key={inst.name}
                    type="button"
                    onClick={() => handleConnectPluggyMock(inst)}
                    data-testid={`pluggy-connect-${inst.monogram.toLowerCase()}`}
                    className="group flex items-start gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3 text-left transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-elevated)]"
                  >
                    <InstitutionBadge name={inst.name} color={inst.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                          {inst.name}
                        </span>
                        {alreadyConnected ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--semantic-income)]" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[var(--text-secondary)]">
                        {inst.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          )
        ) : (
          <form
            id="manual-account-form"
            onSubmit={handleCreateManualAccount}
            className="space-y-4"
          >
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Tipo de conta
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 'CHECKING', label: 'Corrente' },
                    { value: 'SAVINGS', label: 'Poupança' },
                    { value: 'CREDIT_CARD', label: 'Cartão' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setManualType(opt.value)}
                    className={cn(
                      'rounded-[10px] border px-3 py-2 text-xs font-medium transition-colors',
                      manualType === opt.value
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Instituição
                </label>
                <input
                  required
                  type="text"
                  value={manualInstitution}
                  onChange={(e) => setManualInstitution(e.target.value)}
                  placeholder="Ex: Itaú, BTG, Nubank"
                  className="fh-input h-9 w-full px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Nome da conta
                </label>
                <input
                  required
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder={
                    manualType === 'CREDIT_CARD'
                      ? 'Ex: Visa Infinite'
                      : 'Ex: Conta Principal'
                  }
                  className="fh-input h-9 w-full px-3 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Últimos 4 dígitos
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={manualDigits}
                  onChange={(e) => setManualDigits(e.target.value.replace(/\D/g, ''))}
                  placeholder="4821"
                  className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                />
              </div>

              {manualType === 'CREDIT_CARD' ? (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Bandeira
                  </label>
                  <InlineSelect
                    size="md"
                    ariaLabel="Bandeira do cartão"
                    value={manualNetwork}
                    onChange={(val) =>
                      setManualNetwork(val as 'VISA' | 'MASTERCARD' | 'ELO')
                    }
                    className="w-full"
                    options={[
                      { value: 'VISA', label: 'VISA' },
                      { value: 'MASTERCARD', label: 'MASTERCARD' },
                      { value: 'ELO', label: 'ELO' },
                    ]}
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Saldo disponível (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={manualAvailable}
                    onChange={(e) => setManualAvailable(e.target.value)}
                    className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                  />
                </div>
              )}
            </div>

            {manualType === 'CREDIT_CARD' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Limite total (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={manualLimit}
                    onChange={(e) => setManualLimit(e.target.value)}
                    className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Dia de fechamento
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={manualClosingDay}
                    onChange={(e) => setManualClosingDay(e.target.value)}
                    className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Dia de vencimento
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={manualDueDay}
                    onChange={(e) => setManualDueDay(e.target.value)}
                    className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Guardado em reservas / caixinhas (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={manualReserves}
                    onChange={(e) => setManualReserves(e.target.value)}
                    className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    Quantidade de reservas
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="30"
                    value={manualReservesCount}
                    onChange={(e) => setManualReservesCount(e.target.value)}
                    className="fh-input h-9 w-full px-3 font-mono-num text-sm"
                  />
                </div>
              </div>
            )}

            {manualError && (
              <div
                role="alert"
                className="rounded-[9px] border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-soft)] px-3 py-2 text-xs text-[var(--semantic-expense)]"
              >
                {manualError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit">
                Criar conta
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
