import React, { useId, useState } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { MIN_PASSWORD } from '../../data/lockApi';
import { Button } from '../ui/DataTableControls';
import { Checkbox } from '../ui/Checkbox';

function PasswordField({
  label,
  value,
  onChange,
  isNew,
  autoFocus,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  isNew?: boolean;
  autoFocus?: boolean;
  testId: string;
}) {
  const id = useId();
  const [isShown, setIsShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-[var(--text-primary)]">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={isShown ? 'text' : 'password'}
          value={value}
          autoFocus={autoFocus}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          onChange={(e) => onChange(e.target.value)}
          data-testid={testId}
          className="fh-input h-11 w-full pl-3 pr-11 text-base"
        />
        <button
          type="button"
          aria-label={isShown ? 'Esconder a senha' : 'Mostrar a senha'}
          onClick={() => setIsShown(!isShown)}
          className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {isShown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

const Problem = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" data-testid="password-error" className="text-sm font-medium text-[var(--semantic-alert)]">
    {children}
  </p>
);

/** One form for every moment with a password. `first` is what must be right before a new one is accepted. */
export function PasswordForm({
  first,
  wantsNew,
  action,
  onSubmit,
  children,
}: {
  first?: 'password' | 'current' | 'code';
  wantsNew: boolean;
  action: string;
  /** Throws with the words to show. */
  onSubmit: (values: { first: string; password: string }) => Promise<void>;
  children?: React.ReactNode;
}) {
  const codeId = useId();
  const [known, setKnown] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (first && !known.trim()) return setError(first === 'code' ? 'Digite o código.' : 'Digite a senha.');
    if (wantsNew && [...password].length < MIN_PASSWORD) return setError(`Use pelo menos ${MIN_PASSWORD} caracteres.`);
    if (wantsNew && password !== again) return setError('As duas senhas estão diferentes.');
    setIsBusy(true);
    setError(null);
    try {
      await onSubmit({ first: known, password });
    } catch (err) {
      setError((err as Error).message);
      if (first !== 'code') setKnown('');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="max-w-[380px] space-y-4">
      {first === 'code' ? (
        <div>
          <label htmlFor={codeId} className="block text-sm font-medium text-[var(--text-primary)]">
            Código de recuperação
          </label>
          <input
            id={codeId}
            value={known}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setKnown(e.target.value)}
            data-testid="recovery-input"
            className="fh-input mt-1.5 h-11 w-full px-3 text-base uppercase"
          />
        </div>
      ) : (
        first && (
          <PasswordField
            label={first === 'current' ? 'Senha atual' : 'Senha'}
            value={known}
            onChange={setKnown}
            autoFocus
            testId="password-input"
          />
        )
      )}
      {wantsNew && (
        <>
          <PasswordField label="Nova senha" value={password} onChange={setPassword} isNew autoFocus={!first} testId="new-password-input" />
          <PasswordField label="Repita a senha" value={again} onChange={setAgain} isNew testId="repeat-password-input" />
        </>
      )}
      {error && <Problem>{error}</Problem>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" variant="primary" loading={isBusy} data-testid="password-submit">
          {action}
        </Button>
        {children}
      </div>
    </form>
  );
}

/** Shown once: the app does not keep it. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [isSaved, setIsSaved] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(code).then(
      () => setIsCopied(true),
      () => undefined
    );
  };
  return (
    <div className="max-w-[520px] space-y-5">
      <p
        data-testid="recovery-code"
        className="select-all rounded-[12px] border border-[var(--border-default)] px-5 py-4 text-xl font-semibold leading-relaxed tracking-[0.06em] text-[var(--text-primary)]"
      >
        {code}
      </p>
      <Button variant="secondary" onClick={() => void copy()} leftIcon={isCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}>
        {isCopied ? 'Copiado' : 'Copiar'}
      </Button>
      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
        Guarde fora deste computador, em papel ou em um gerenciador de senhas. O app não mostra este código de novo. Se você
        perder a senha e o código, ninguém consegue abrir os seus dados.
      </p>
      <div className="flex items-center gap-3">
        <Checkbox checked={isSaved} onChange={() => setIsSaved(!isSaved)} ariaLabel="Guardei o código" data-testid="recovery-saved" />
        <button type="button" onClick={() => setIsSaved(!isSaved)} className="text-base text-[var(--text-primary)]">
          Guardei o código
        </button>
      </div>
      <Button variant="primary" disabled={!isSaved} onClick={onDone} data-testid="recovery-done">
        Continuar
      </Button>
    </div>
  );
}
