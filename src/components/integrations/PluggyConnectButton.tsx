import React, { useCallback, useState } from 'react';
import { START_COMMAND } from '../../utils/startCommand';
import { PluggyConnect } from 'pluggy-connect-sdk';
import { AlertTriangle, RefreshCw, Settings, ShieldCheck } from 'lucide-react';
import { useFinance } from '../../store/FinanceContext';
import { Button, type ButtonProps } from '../ui/DataTableControls';
import { cn } from '../../utils/format';

export interface PluggyConnectButtonProps {
  reconnectItemId?: string;
  label?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  fullWidth?: boolean;
  className?: string;
  onConnected?: (itemId: string) => void;
  onGoToSettings?: () => void;
}

export function PluggyConnectButton({
  reconnectItemId,
  label,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className,
  onConnected,
  onGoToSettings,
}: PluggyConnectButtonProps) {
  const {
    theme,
    backendStatus,
    createPluggyConnectToken,
    connectPluggyItem,
    pushToast,
    setActiveRoute,
  } = useFinance();

  const [launching, setLaunching] = useState(false);

  const handleLaunch = useCallback(async () => {
    if (launching) return;
    setLaunching(true);

    try {
      const connectToken = await createPluggyConnectToken(reconnectItemId);

      const widget = new PluggyConnect({
        connectToken,
        includeSandbox: backendStatus.sandbox,
        updateItem: reconnectItemId,
        language: 'pt',
        theme,
        onSuccess: async (itemData) => {
          try {
            const itemId = itemData?.item?.id;
            if (itemId) {
              await connectPluggyItem(itemId);
              onConnected?.(itemId);
            }
          } finally {
            setLaunching(false);
          }
        },
        onError: (error) => {
          setLaunching(false);
          pushToast({
            title: 'Erro no widget Pluggy Connect',
            description: error?.message || 'Não foi possível concluir a autenticação.',
            variant: 'error',
          });
        },
        onClose: () => {
          setLaunching(false);
        },
      });

      await widget.init();
    } catch (err) {
      setLaunching(false);
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível iniciar o widget Pluggy Connect.';
      pushToast({
        title: 'Pluggy Connect indisponível',
        description: msg,
        variant: 'error',
      });
    }
  }, [
    launching,
    createPluggyConnectToken,
    reconnectItemId,
    backendStatus.sandbox,
    theme,
    connectPluggyItem,
    onConnected,
    pushToast,
  ]);

  if (!backendStatus.online) {
    return (
      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
        <p className="font-medium text-[var(--text-primary)]">Backend local offline</p>
        <p className="mt-1 leading-relaxed">
          Inicie o servidor local com <code className="font-mono-num text-[var(--accent)]">{START_COMMAND}</code> para conectar instituições reais via Open Finance Pluggy.
        </p>
      </div>
    );
  }

  if (!backendStatus.pluggyConfigured) {
    return (
      <div className="space-y-3 rounded-[12px] border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning)]/10 p-4 text-xs">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-warning)]" />
          <div className="space-y-1">
            <p className="font-semibold text-[var(--text-primary)]">
              Credenciais da Pluggy ainda não configuradas
            </p>
            <p className="leading-relaxed text-[var(--text-secondary)]">
              Copie <code className="font-mono-num text-[var(--text-primary)]">.env.example</code> para{' '}
              <code className="font-mono-num text-[var(--text-primary)]">.env</code> na raiz do projeto, preencha{' '}
              <code className="font-mono-num text-[var(--accent)]">PLUGGY_CLIENT_ID</code> e{' '}
              <code className="font-mono-num text-[var(--accent)]">PLUGGY_CLIENT_SECRET</code> e reinicie o servidor.
            </p>
          </div>
        </div>
        <div className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Settings className="h-3.5 w-3.5" />}
            onClick={() => {
              if (onGoToSettings) {
                onGoToSettings();
              } else {
                setActiveRoute('settings');
              }
            }}
          >
            Ver instruções em Configurações
          </Button>
        </div>
      </div>
    );
  }

  const buttonLabel =
    label ??
    (reconnectItemId
      ? 'Reconectar via Pluggy'
      : 'Conectar via Pluggy (Open Finance)');

  return (
    <Button
      variant={variant}
      size={size}
      loading={launching}
      leftIcon={
        reconnectItemId ? (
          <RefreshCw className="h-3.5 w-3.5" />
        ) : (
          <ShieldCheck className="h-4 w-4" />
        )
      }
      onClick={() => void handleLaunch()}
      className={cn(fullWidth && 'w-full', className)}
      data-testid={
        reconnectItemId
          ? `pluggy-reconnect-btn-${reconnectItemId}`
          : 'pluggy-connect-real-btn'
      }
    >
      {buttonLabel}
    </Button>
  );
}
