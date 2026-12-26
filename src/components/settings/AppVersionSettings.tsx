import React from 'react';
import { checkAppVersion, openUpdateWindow, useAppUpdate } from '../../data/appUpdate';
import { useFinance } from '../../store/FinanceContext';
import { formatSyncTimestampBR } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { FormRow, FormSection, Switch } from './FormSection';

/** Which version is open and whether there is a newer one. */
export function AppVersionSettings() {
  const { state, updatePreferences } = useFinance();
  const { info, isChecking } = useAppUpdate();
  if (!info) return null;

  const { latest, checkedAt, checkError, canUpdate } = info;
  const isDev = info.kind === 'DEV';
  const isOn = state.preferences.checkForUpdates !== false;
  const when = checkedAt ? `Verificado em ${formatSyncTimestampBR(checkedAt)}.` : 'Ainda não verificado.';
  return (
    <FormSection
      title="Versão do app"
      data-ref="CFG-21"
      note={
        !isDev && (
          <button
            type="button"
            data-testid="app-version-check"
            disabled={isChecking}
            onClick={() => void checkAppVersion()}
            className="underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
          >
            {isChecking ? 'Verificando…' : 'Verificar agora'}
          </button>
        )
      }
    >
      {isDev ? (
        <FormRow label={`Versão ${info.version}`} note="Esta é a pasta de desenvolvimento: ela muda pelo Git, não pelo app." />
      ) : (
        <>
          <FormRow
            label={
              latest
                ? `Versão ${latest.version} disponível`
                : checkedAt && !checkError
                  ? 'Você está na última versão disponível'
                  : `Versão ${info.version}`
            }
            note={
              <span data-testid="app-version-note">
                {latest || (checkedAt && !checkError) ? `Você está na ${info.version}. ` : ''}
                {checkError ? `${checkError} ${checkedAt ? when.replace('Verificado', 'Última verificação') : ''}` : when}
                {latest && !canUpdate && ' Para atualizar por aqui, abra o app com npm start.'}
              </span>
            }
          >
            {latest && canUpdate && (
              <Button variant="primary" data-testid="app-version-open" onClick={openUpdateWindow}>
                Ver e atualizar
              </Button>
            )}
          </FormRow>
          <FormRow
            label="Avisar quando houver versão nova"
            note="O app pergunta ao GitHub uma vez por dia. Nenhum dado seu é enviado."
          >
            <Switch
              checked={isOn}
              label="Avisar quando houver versão nova"
              data-testid="app-version-switch"
              onChange={() => updatePreferences({ checkForUpdates: !isOn })}
            />
          </FormRow>
        </>
      )}
    </FormSection>
  );
}
