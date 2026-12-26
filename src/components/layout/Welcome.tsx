import React from 'react';
import { ArrowRight, Check, Play } from 'lucide-react';
import { closeDemo, openDemo } from '../../data/demoSession';
import { askForPassword, useLock } from '../../data/lockApi';
import { DATA_PROMISES, getCloudWarning } from '../../domain/stories/privacy';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { Headline, Lead } from '../ui/PageHeader';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';

const Code = ({ children }: { children: string }) => (
  <code className="whitespace-nowrap text-[var(--text-primary)]">{children}</code>
);

/** In place of the pages about money while there is none to show. */
export function Welcome() {
  const { backendStatus, setActiveRoute } = useFinance();
  const configured = backendStatus.pluggyConfigured;
  const lock = useLock()?.state;
  const needsPassword = lock === 'NONE';
  const steps = [
    {
      title: 'Crie seu acesso à Pluggy',
      text: 'É ela que lê seus bancos, pelo Open Finance. O passo a passo está no README do projeto.',
      done: configured,
    },
    {
      title: 'Guarde as chaves neste computador',
      text: (
        <>
          Copie <Code>.env.example</Code> para <Code>.env</Code>, preencha <Code>PLUGGY_CLIENT_ID</Code> e{' '}
          <Code>PLUGGY_CLIENT_SECRET</Code> e abra o app de novo.
        </>
      ),
      done: configured,
    },
    ...(needsPassword || lock === 'OPEN'
      ? [
          {
            title: 'Crie a senha do app',
            text: 'Ela criptografa os seus dados neste computador e abre o app.',
            done: !needsPassword,
            action: needsPassword && (
              <Button variant={configured ? 'primary' : 'secondary'} className="mt-4" onClick={askForPassword} data-testid="password-create">
                Criar senha
              </Button>
            ),
          },
        ]
      : []),
    {
      title: 'Conecte seus bancos',
      text: 'Você entra pela janela da Pluggy. O Finance Hub só lê os dados e nunca vê a senha do banco.',
      done: false,
      action: configured && !needsPassword && <PluggyConnectButton className="mt-4" label="Conectar um banco" />,
    },
  ];
  const { cloudFolder } = backendStatus;
  const next = steps.findIndex((s) => !s.done);

  return (
    <section data-testid="welcome" data-ref="GER-15" className="max-w-3xl py-10">
      <Headline as="h1">Conecte seus bancos para começar.</Headline>
      <Lead className="mt-3">
        O Finance Hub mostra de onde seu dinheiro veio e para onde foi. Tudo fica salvo só neste computador.
      </Lead>
      {cloudFolder && (
        <p role="alert" data-testid="cloud-folder-warning" data-ref="GER-15.d" className="mt-6 max-w-[60ch] text-sm font-medium leading-relaxed text-[var(--semantic-alert)]">
          {getCloudWarning(cloudFolder)}
        </p>
      )}
      <ol data-ref="GER-15.a" className="mt-10 space-y-6">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-4">
            <span
              aria-hidden
              className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                i === next
                  ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                  : 'border border-[var(--border-default)] text-[var(--text-secondary)]'
              )}
            >
              {step.done ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <div className="pt-1">
              <p className="font-semibold">{step.title}</p>
              <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">{step.text}</p>
              {'action' in step && step.action}
            </div>
          </li>
        ))}
      </ol>
      <div data-ref="GER-15.b" className="mt-10 flex flex-wrap items-center gap-3 border-t border-[var(--border-subtle)] pt-6">
        <Button
          variant={configured ? 'secondary' : 'primary'}
          leftIcon={<Play className="h-4 w-4" />}
          onClick={openDemo}
          data-testid="open-demo"
        >
          Ver a demonstração
        </Button>
        <Button variant="ghost" rightIcon={<ArrowRight className="h-4 w-4" />} onClick={() => (needsPassword ? askForPassword() : setActiveRoute('accounts'))}>
          Cadastrar contas à mão
        </Button>
      </div>
      <div data-testid="data-promises" data-ref="GER-15.c" className="mt-10 border-t border-[var(--border-subtle)] pt-8">
        <h2 className="text-xl font-semibold">Seus dados ficam com você.</h2>
        <dl className="mt-5 space-y-5">
          {DATA_PROMISES.map((promise) => (
            <div key={promise.title}>
              <dt className="font-semibold">{promise.title}</dt>
              <dd className="mt-1 max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">{promise.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Always in sight: nobody should take an invented number for a real one. */
export function DemoBanner({ onOpenGuide }: { onOpenGuide: () => void }) {
  return (
    <div
      role="status"
      data-testid="demo-banner" data-ref="GER-16"
      className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-y border-[var(--border-subtle)] py-3 text-sm"
    >
      <p className="flex items-baseline gap-3">
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
        <span>Demonstração com dados inventados. Nada daqui se mistura com os seus dados.</span>
      </p>
      <span className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={onOpenGuide}>
          Abrir o guia
        </Button>
        <Button variant="secondary" size="sm" onClick={closeDemo} data-testid="close-demo">
          Sair da demonstração
        </Button>
      </span>
    </div>
  );
}
