import React, { useCallback, useEffect } from 'react';
import { Check, LoaderCircle } from 'lucide-react';
import { closeUpdateWindow, loadAppVersion, startAppUpdate, takeUpdatedVersion, useAppUpdate } from '../../data/appUpdate';
import { UPDATE_PHASES, type UpdatePhase } from '../../domain/appVersion';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

const STEPS: Record<UpdatePhase, string> = {
  BACKUP: 'Guardar uma cópia dos seus dados',
  DOWNLOAD: 'Baixar a versão nova',
  PREPARE: 'Preparar o app',
  RESTART: 'Abrir de novo',
};
const HOUR_MS = 60 * 60 * 1000;

/** Tells about a newer version, changes to it and shows how that goes. */
export function AppUpdateWindow() {
  const { backendStatus, pushToast } = useFinance();
  const { info, isOpen, target, error } = useAppUpdate();
  const { online } = backendStatus;

  useEffect(() => {
    if (!online) return;
    void loadAppVersion();
    // The page may stay open for days. The server decides when to ask GitHub
    const timer = setInterval(() => void loadAppVersion(), HOUR_MS);
    return () => clearInterval(timer);
  }, [online]);

  useEffect(() => {
    const version = takeUpdatedVersion();
    if (version) pushToast({ title: `Finance Hub atualizado para a versão ${version}`, variant: 'success' });
  }, [pushToast]);

  const close = useCallback(() => closeUpdateWindow(), []);
  const at = target ? UPDATE_PHASES.indexOf(info?.phase ?? 'BACKUP') : -1;
  const latest = info?.latest;

  return (
    <Modal
      code="GER-20"
      open={isOpen && Boolean(target || error || latest)}
      onClose={close}
      title={target ? `Atualizando para a versão ${target}` : error ? 'O app não foi atualizado' : `Versão ${latest?.version} disponível`}
      subtitle={target ? 'Não feche o terminal do app.' : info ? `Você está na ${info.version}.` : undefined}
      footer={
        target ? undefined : (
          <>
            <Button variant="ghost" onClick={close}>
              {error ? 'Fechar' : 'Depois'}
            </Button>
            {info?.canUpdate && latest && (
              <Button variant="primary" data-testid="app-update-start" onClick={() => void startAppUpdate()}>
                {error ? 'Tentar de novo' : 'Atualizar agora'}
              </Button>
            )}
          </>
        )
      }
    >
      <div data-testid="app-update-window" className="text-sm">
        {target ? (
          <>
            <ol aria-live="polite" className="space-y-3">
              {UPDATE_PHASES.map((phase, i) => (
                <li
                  key={phase}
                  aria-current={i === at ? 'step' : undefined}
                  className={cn('flex items-center gap-3', i > at && 'text-[var(--text-tertiary)]')}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    {i < at ? (
                      <Check aria-label="Feito" className="h-4 w-4 text-[var(--semantic-income)]" />
                    ) : i === at ? (
                      <LoaderCircle aria-hidden className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <span aria-hidden className="h-2 w-2 rounded-full border border-[var(--border-strong)]" />
                    )}
                  </span>
                  {STEPS[phase]}
                </li>
              ))}
            </ol>
            <p className="mt-5 text-[var(--text-secondary)]">
              Leva cerca de um minuto. Se algo falhar, o app volta para a versão atual.
            </p>
          </>
        ) : error ? (
          <p className="leading-relaxed">{error}</p>
        ) : (
          <>
            <p className="font-semibold">O que muda</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              {latest?.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <p className="mt-5 text-[var(--text-secondary)]">
              O app guarda uma cópia dos seus dados, baixa a versão nova e abre de novo sozinho.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
