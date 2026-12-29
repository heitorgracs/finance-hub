import React, { useState } from 'react';
import { askForPassword, changePassword, loadLock, lockApp, useLock } from '../../data/lockApi';
import { useFinance } from '../../store/FinanceContext';
import { PasswordForm, RecoveryCode } from '../lock/PasswordForms';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';
import { FormRow, FormSection } from './FormSection';

const LOCK_AFTER = [
  { value: '5', label: '5 minutos' },
  { value: '15', label: '15 minutos' },
  { value: '60', label: '1 hora' },
  { value: '0', label: 'Nunca' },
];

/** The password that opens the app and encrypts the data. */
export function PasswordSettings() {
  const { state, updatePreferences } = useFinance();
  const lock = useLock();
  const [isChanging, setIsChanging] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  if (!lock || lock.state === 'OFF' || lock.state === 'LOCKED') return null;

  const close = () => {
    setIsChanging(false);
    setCode(null);
    void loadLock();
  };
  return (
    <FormSection title="Senha do app" data-ref="CFG-22">
      {lock.state === 'NONE' ? (
        <FormRow
          label="O app abre sem senha"
          note="A senha é opcional e ajuda quem divide o computador: ela criptografa o banco, os backups e as chaves da Pluggy e da Binance."
        >
          <Button variant="primary" onClick={askForPassword} data-testid="password-create">
            Criar senha
          </Button>
        </FormRow>
      ) : (
        <>
          <FormRow label="Os seus dados estão criptografados" note="Só a senha ou o código de recuperação abre o banco e os backups.">
            <Button variant="secondary" onClick={() => setIsChanging(true)} data-testid="password-change">
              Trocar a senha
            </Button>
          </FormRow>
          <FormRow label="Bloquear depois de um tempo sem uso" note="O app também fica bloqueado sempre que é fechado.">
            <InlineSelect
              value={String(state.preferences.autoLockMinutes ?? 15)}
              options={LOCK_AFTER}
              ariaLabel="Bloquear depois de um tempo sem uso"
              onChange={(value) => updatePreferences({ autoLockMinutes: Number(value) })}
            />
          </FormRow>
          {lock.hasData && (
            <FormRow label="Bloquear agora">
              <Button variant="secondary" onClick={() => void lockApp()} data-testid="lock-now">
                Bloquear
              </Button>
            </FormRow>
          )}
        </>
      )}
      <Modal
        open={isChanging}
        onClose={close}
        title={code ? 'Guarde o código de recuperação' : 'Trocar a senha'}
        code="CFG-22.a"
      >
        {code ? (
          <RecoveryCode code={code} onDone={close} />
        ) : (
          <PasswordForm
            first="current"
            wantsNew
            action="Trocar a senha"
            onSubmit={async ({ first, password }) => setCode((await changePassword(first, password)).recoveryCode)}
          />
        )}
      </Modal>
    </FormSection>
  );
}
