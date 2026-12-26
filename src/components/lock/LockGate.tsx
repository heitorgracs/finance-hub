import React, { useEffect, useState } from 'react';
import {
  createPassword,
  loadLock,
  openWithPassword,
  recoverPassword,
  stopAsking,
  useLock,
  watchLock,
} from '../../data/lockApi';
import { Button } from '../ui/DataTableControls';
import { Logo } from '../ui/Logo';
import { Headline, Lead } from '../ui/PageHeader';
import { PasswordForm, RecoveryCode } from './PasswordForms';

function Screen({ code, title, text, children }: { code: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <main data-ref={code} data-testid="lock-screen" className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="mx-auto w-full max-w-[1360px] px-4 sm:px-8">
        <p className="flex h-[68px] items-center gap-2.5 text-lg font-semibold tracking-tight">
          <Logo className="h-[22px] w-auto shrink-0" />
          Finance Hub
        </p>
        <div className="max-w-3xl py-10">
          <Headline as="h1">{title}</Headline>
          <Lead className="mb-8 mt-3">{text}</Lead>
          {children}
        </div>
      </div>
    </main>
  );
}

const LATER = 'finance_hub_password_later';

/** Stays in front of the whole app: behind it, nothing was read yet. */
export function LockGate({ children }: { children: React.ReactNode }) {
  const lock = useLock();
  const [code, setCode] = useState<string | null>(null);
  const [isRecovering, setIsRecovering] = useState(false);
  const [isLater, setIsLater] = useState(() => window.sessionStorage.getItem(LATER) === '1');
  const state = lock?.state;

  useEffect(() => {
    void loadLock();
  }, []);
  useEffect(() => (state === 'OPEN' ? watchLock() : undefined), [state]);

  if (!lock) return null;
  if (code) {
    return (
      <Screen code="GER-21.b" title="Guarde o código de recuperação." text="Ele abre o app se você esquecer a senha.">
        <RecoveryCode
          code={code}
          onDone={() => {
            setCode(null);
            void loadLock();
          }}
        />
      </Screen>
    );
  }
  if (state === 'LOCKED') {
    return isRecovering ? (
      <Screen code="GER-21.c" title="Crie outra senha." text="Digite o código que o app mostrou quando você criou a senha. Ele vale uma vez: no fim, você recebe outro.">
        <PasswordForm
          key="code"
          first="code"
          wantsNew
          action="Trocar a senha"
          onSubmit={async ({ first, password }) => setCode((await recoverPassword(first, password)).recoveryCode)}
        >
          <Button variant="ghost" onClick={() => setIsRecovering(false)}>
            Voltar
          </Button>
        </PasswordForm>
      </Screen>
    ) : (
      <Screen code="GER-21" title="Digite a sua senha." text="Os seus dados estão criptografados neste computador.">
        <PasswordForm
          key="open"
          first="password"
          wantsNew={false}
          action="Abrir"
          onSubmit={async ({ first }) => void (await openWithPassword(first))}
        >
          <Button variant="ghost" onClick={() => setIsRecovering(true)} data-testid="forgot-password">
            Esqueci a senha
          </Button>
        </PasswordForm>
      </Screen>
    );
  }
  // Whoever already used the app before there was a password sees this once each time it opens
  if (state === 'NONE' && (lock.isAsking || (lock.hasData && !isLater))) {
    return (
      <Screen
        code="GER-21.a"
        title="Proteja os seus dados com uma senha."
        text={
          lock.hasData
            ? 'Ela criptografa o banco, os backups e as chaves que estão no .env, e o app passa a pedir a senha para abrir. Os arquivos sem criptografia são apagados depois de conferidos.'
            : 'Ela criptografa tudo que o app salvar neste computador, inclusive as chaves que estão no .env, e passa a ser pedida para abrir.'
        }
      >
        <PasswordForm
          key="create"
          wantsNew
          action="Criar a senha"
          onSubmit={async ({ password }) => setCode((await createPassword(password)).recoveryCode)}
        >
          <Button
            variant="ghost"
            onClick={() => {
              window.sessionStorage.setItem(LATER, '1');
              setIsLater(true);
              stopAsking();
            }}
            data-testid="password-later"
          >
            Agora não
          </Button>
        </PasswordForm>
      </Screen>
    );
  }
  return <>{children}</>;
}
