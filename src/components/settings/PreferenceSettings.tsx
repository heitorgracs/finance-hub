import React, { useEffect, useState } from 'react';
import { START_COMMAND } from '../../utils/startCommand';
import type { CreditCardReferenceMode, PluggyItemConnection } from '../../domain/types';
import { isDemoSession } from '../../data/demoSession';
import { useLock } from '../../data/lockApi';
import { DATABASE_FILE, ENCRYPTED_FILE, DATA_PROMISES, getCloudWarning } from '../../domain/stories/privacy';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatSyncTimestampBR } from '../../utils/format';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';
import { PluggyLinkExistingItem } from '../integrations/PluggyLinkExistingItem';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { AccountingAuditCard } from './AccountingAuditCard';
import { AppVersionSettings } from './AppVersionSettings';
import { PasswordSettings } from './PasswordSettings';
import { FormRow, FormSection, Switch } from './FormSection';

const CATEGORY_LABELS: Record<PluggyItemConnection['category'], string> = {
  BANK: 'Banco',
  BROKERAGE: 'Corretora',
  B3_DIRECT: 'B3',
};
const STATUS_LABELS: Record<PluggyItemConnection['status'], string> = {
  UPDATED: 'Atualizado',
  UPDATING: 'Atualizando',
  LOGIN_ERROR: 'Precisa entrar de novo',
};
const CARD_MODES: { value: CreditCardReferenceMode; title: string; note: string; testId: string }[] = [
  {
    value: 'purchase_month',
    title: 'No mês da compra',
    note: 'O gasto aparece quando você compra.',
    testId: 'cc-mode-purchase',
  },
  {
    value: 'invoice_month',
    title: 'No mês da fatura',
    note: 'O gasto aparece quando a fatura vence.',
    testId: 'cc-mode-invoice',
  },
];
const DAYS = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `Dia ${i + 1}` }));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function PreferenceSettings() {
  const {
    state,
    privacyMode,
    isSyncing,
    updatePreferences,
    setSetupStatus,
    setActiveRoute,
    syncAll,
    resetDemoData,
    canResetDemo,
    restoreDeletedTransactions,
    pushToast,
    backendStatus,
    refreshBackendStatus,
    disconnectPluggyItem,
    reclassifyNoise,
  } = useFinance();
  const { preferences, connections } = state;
  const { hasDatabase, filesProtected, cloudFolder } = backendStatus;
  const isUnborn = hasDatabase === false && state.accounts.length === 0 && state.transactions.length === 0;
  const { online, mode, pluggyConfigured, binanceConfigured, sandbox, b3ImportLogs } = backendStatus;
  const isReal = online && mode === 'REAL';
  const isDemo = isDemoSession();
  const isEncrypted = useLock()?.state === 'OPEN';
  const deleted = state.deletedPluggyTransactionIds?.length ?? 0;
  const memory = state.merchantMemory?.length ?? 0;

  const [name, setName] = useState(preferences.userName);
  useEffect(() => setName(preferences.userName), [preferences.userName]);
  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === preferences.userName) return;
    updatePreferences({ userName: trimmed });
    pushToast({ title: 'Nome atualizado', variant: 'success' });
  };

  return (
    <div>
      <FormSection
        title="Conexões" data-ref="CFG-12"
        note={
          connections.length > 0 && (isReal ? 'Pelo Open Finance, via Pluggy.' : 'Instituições de exemplo.')
        }
      >
        {connections.map((conn) => (
          <FormRow
            key={conn.id}
            label={conn.institutionName}
            note={
              <>
                {CATEGORY_LABELS[conn.category]} ·{' '}
                <span className={cn(conn.status === 'LOGIN_ERROR' && 'font-medium text-[var(--semantic-warning)]')}>
                  {STATUS_LABELS[conn.status]}
                </span>{' '}
                · {formatSyncTimestampBR(conn.lastSyncedAt)}
              </>
            }
          >
            {online && (
              <span className="flex items-center gap-2">
                {conn.status === 'LOGIN_ERROR' && (
                  <PluggyConnectButton reconnectItemId={conn.id} label="Reconectar" variant="secondary" size="md" />
                )}
                <Button
                  variant="ghost"
                  onClick={() => void disconnectPluggyItem(conn.id)}
                  className={cn('-mr-4', conn.status !== 'LOGIN_ERROR' && '-ml-4')}
                  aria-label={`Desconectar ${conn.institutionName}`}
                >
                  Desconectar
                </Button>
              </span>
            )}
          </FormRow>
        ))}
        <div className="space-y-4 py-4">
          <Button loading={isSyncing} onClick={() => void syncAll()} data-testid="settings-sync-all-btn">
            Sincronizar tudo
          </Button>
          <PluggyLinkExistingItem />
        </div>
      </FormSection>

      {state.transactions.length > 0 && (
        <FormSection title="Pré-configuração" data-ref="CFG-20" note="Cofrinhos, renda, tags, contas fixas e limites, com sugestões.">
          <div className="py-4">
            <Button
              data-testid="settings-open-setup"
              onClick={() => {
                setSetupStatus('REVIEW');
                setActiveRoute('home');
              }}
            >
              Rever as sugestões
            </Button>
          </div>
        </FormSection>
      )}

      <FormSection title="Mês e cartões" data-ref="CFG-13">
        <FormRow label="Dia em que o mês começa">
          <InlineSelect
            size="md"
            ariaLabel="Início do mês financeiro"
            value={String(preferences.financialMonthStartDay)}
            onChange={(value) => {
              updatePreferences({ financialMonthStartDay: Number(value) });
              pushToast({ title: `Mês financeiro inicia no dia ${value}`, variant: 'info' });
            }}
            data-testid="financial-month-start-select"
            className="w-32"
            menuMinWidth={128}
            options={DAYS}
          />
        </FormRow>
        <div className="py-4">
          <p className="text-base text-[var(--text-primary)]" id="card-mode-label">
            Compra no cartão entra
          </p>
          <div role="radiogroup" aria-labelledby="card-mode-label" className="mt-3 grid gap-x-8 gap-y-1 sm:grid-cols-2">
            {CARD_MODES.map((option) => {
              const selected = preferences.creditCardReferenceMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={option.testId}
                  onClick={() => {
                    if (selected) return;
                    updatePreferences({ creditCardReferenceMode: option.value });
                    pushToast({
                      title: `Compras no cartão entram ${option.title.toLowerCase()}`,
                      description: 'Início, Orçamento e Transações já foram recalculados.',
                      variant: 'info',
                    });
                  }}
                  className="group flex items-start gap-3 rounded-[8px] py-2 text-left"
                >
                  <span
                    className={cn(
                      'mt-0.5 h-5 w-5 shrink-0 rounded-full border transition-[border-width,border-color]',
                      selected
                        ? 'border-[6px] border-[var(--accent)]'
                        : 'border-[var(--border-strong)] group-hover:border-[var(--text-primary)]'
                    )}
                  />
                  <span>
                    <span className="block text-base text-[var(--text-primary)]">{option.title}</span>
                    <span className="block text-sm text-[var(--text-secondary)]">{option.note}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </FormSection>

      <FormSection title="Classificação" data-ref="CFG-14">
        <FormRow label="Aplicar as regras ao sincronizar" note="Lançamentos novos já chegam com meta e tag.">
          <Switch
            checked={preferences.autoClassifyOnSync}
            label="Classificar metas automaticamente ao sincronizar"
            data-testid="auto-classify-switch"
            onChange={() => updatePreferences({ autoClassifyOnSync: !preferences.autoClassifyOnSync })}
          />
        </FormRow>
        {(memory > 0 || online) && (
          <FormRow
            label={plural(memory, 'estabelecimento lembrado', 'estabelecimentos lembrados')}
            note="A meta e a tag que você já escolheu para cada um valem para os próximos."
          >
            {online && (
              <Button loading={isSyncing} onClick={() => void reclassifyNoise()} data-testid="reclassify-noise-btn">
                Reclassificar lançamentos
              </Button>
            )}
          </FormRow>
        )}
      </FormSection>

      {deleted > 0 && (
        <FormSection title="Lançamentos excluídos" data-ref="CFG-15">
          <FormRow
            label={`${plural(deleted, 'lançamento do banco excluído', 'lançamentos do banco excluídos')} por você`}
            note="Eles não voltam na sincronização. Ao liberar, voltam os dos últimos 90 dias."
          >
            <Button variant="secondary" onClick={restoreDeletedTransactions} data-testid="restore-deleted-btn">
              Deixar voltar
            </Button>
          </FormRow>
        </FormSection>
      )}

      <FormSection title="Perfil" data-ref="CFG-16">
        <FormRow label="Nome" htmlFor="user-name-input">
          <input
            id="user-name-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            aria-label="Nome do titular"
            className="fh-input h-10 w-full px-3 text-base sm:w-64"
          />
        </FormRow>
      </FormSection>

      <AccountingAuditCard state={state} privacyMode={privacyMode} />

      <PasswordSettings />

      <AppVersionSettings />

      <FormSection
        title="Dados neste computador"
        data-testid="local-integration-status-card" data-ref="CFG-18"
        note={
          <button
            type="button"
            onClick={() => void refreshBackendStatus()}
            className="underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
          >
            Verificar status
          </button>
        }
      >
        <StatusRow
          label="Banco de dados"
          status={online ? (isUnborn ? 'Ainda não criado' : 'Ligado') : isDemo ? 'Fora de uso' : 'Desligado'}
          attention={!online && !isDemo}
          note={
            online
              ? isUnborn
                ? DATA_PROMISES[0].text
                : `Cada alteração é salva em ${isEncrypted ? ENCRYPTED_FILE : DATABASE_FILE}, neste computador.`
              : isDemo
                ? 'A demonstração não lê nem grava nele.'
                : `As alterações ficam só neste navegador. Para ligar, rode ${START_COMMAND}.`
          }
        />
        <StatusRow
          label="O que sai deste computador"
          status={cloudFolder ? `Pasta no ${cloudFolder}` : 'Nenhum dado seu'}
          attention={Boolean(cloudFolder)}
          note={cloudFolder ? getCloudWarning(cloudFolder) : DATA_PROMISES[1].text}
        />
        {online && typeof filesProtected === 'boolean' && (
          <StatusRow
            label="Quem abre os arquivos"
            status={filesProtected ? 'Só a sua conta' : 'Sem restrição'}
            attention={!filesProtected}
            note={
              filesProtected
                ? DATA_PROMISES[2].text
                : 'O app não conseguiu restringir o banco e o .env. Outra pessoa que use este computador pode abri-los.'
            }
          />
        )}
        <StatusRow
          label="Dados"
          status={isUnborn ? 'Nenhum ainda' : mode === 'REAL' ? 'Reais' : 'De exemplo'}
          note={mode === 'REAL' || isDemo ? undefined : 'Ao conectar a primeira conta, os dados de exemplo saem.'}
        />
        <StatusRow
          label="Pluggy"
          status={pluggyConfigured ? (sandbox ? 'Modo de teste' : 'Configurada') : 'Falta configurar'}
          attention={!pluggyConfigured}
          note={
            pluggyConfigured ? undefined : (
              <>
                Copie <Code>.env.example</Code> para <Code>.env</Code>, crie uma aplicação em dashboard.pluggy.ai,
                preencha <Code>PLUGGY_CLIENT_ID</Code> e <Code>PLUGGY_CLIENT_SECRET</Code> e reinicie com{' '}
                <Code>{START_COMMAND}</Code>.
              </>
            )
          }
        />
        <StatusRow
          label="Binance"
          status={binanceConfigured ? 'Configurada' : 'Sem chave'}
          note={
            binanceConfigured ? (
              'Saldo e cotação chegam ao sincronizar. A chave só lê.'
            ) : (
              <>
                Crie na Binance uma chave só de leitura, preencha <Code>BINANCE_API_KEY</Code> e{' '}
                <Code>BINANCE_API_SECRET</Code> no arquivo <Code>.env</Code> e reinicie com <Code>{START_COMMAND}</Code>.
              </>
            )
          }
        />
        <StatusRow
          label="Planilhas da B3"
          status={b3ImportLogs.length > 0 ? plural(b3ImportLogs.length, 'arquivo', 'arquivos') : 'Nenhuma importada'}
          note={b3ImportLogs.length > 0 ? undefined : 'A importação fica em Investimentos.'}
        />
        {b3ImportLogs.slice(0, 5).map((log) => (
          <div key={log.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3 text-sm">
            <span className="min-w-0 break-all text-[var(--text-primary)]">{log.filename}</span>
            <span className="text-[var(--text-secondary)] tabular-nums">
              {log.reportType} · {plural(log.positionsMerged, 'posição', 'posições')} ·{' '}
              {plural(log.dividendsAdded, 'provento', 'proventos')} · {formatSyncTimestampBR(log.importedAt)}
            </span>
          </div>
        ))}
      </FormSection>

      {/* Never offered over real data */}
      {canResetDemo && (
        <FormSection title="Recomeçar o exemplo" data-ref="CFG-19">
          <FormRow
            label="Voltar aos dados de exemplo originais"
            note="Apaga o que você mudou em contas, lançamentos, metas, tags e regras."
          >
            <Button variant="danger" onClick={resetDemoData} data-testid="reset-demo-btn">
              Resetar dados demo
            </Button>
          </FormRow>
        </FormSection>
      )}
    </div>
  );
}

function Code({ children }: { children: string }) {
  return <code className="whitespace-nowrap text-[var(--text-primary)]">{children}</code>;
}

function StatusRow({
  label,
  status,
  note,
  attention = false,
}: {
  label: string;
  status: string;
  note?: React.ReactNode;
  attention?: boolean;
}) {
  return (
    <FormRow label={label} note={note}>
      <span className={cn('text-base', attention ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-secondary)]')}>
        {status}
      </span>
    </FormRow>
  );
}
