import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ShieldCheck } from 'lucide-react';
import { closeDemo, openDemo } from '../../data/demoSession';
import { getCloudWarning } from '../../domain/stories/privacy';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { START_COMMAND } from '../../utils/startCommand';
import { Button } from '../ui/DataTableControls';
import { Headline } from '../ui/PageHeader';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';
import { WelcomeFlow } from './WelcomeFlow';

const Code = ({ children }: { children: string }) => (
  <code className="whitespace-nowrap text-[var(--text-primary)]">{children}</code>
);

const Out = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-[var(--text-primary)]">
    {children}
  </a>
);

/** What to do outside the app before the button can open the window of Pluggy. */
const KEY_STEPS = [
  { title: 'Junte seus bancos na Pluggy', text: <>Entre em <Out href="https://meu.pluggy.ai">meu.pluggy.ai</Out> e conecte cada banco. É grátis para uso pessoal.</> },
  { title: 'Pegue as suas chaves', text: <>Crie uma aplicação em <Out href="https://dashboard.pluggy.ai">dashboard.pluggy.ai</Out> e copie o Client ID e o Client Secret.</> },
  { title: 'Guarde as chaves neste computador', text: <>Na pasta do app, copie <Code>.env.example</Code> para <Code>.env</Code> e preencha <Code>PLUGGY_CLIENT_ID</Code> e <Code>PLUGGY_CLIENT_SECRET</Code>.</> },
  { title: 'Abra o app de novo', text: <>Feche no terminal, rode <Code>{START_COMMAND}</Code> e volte a este botão. Ele abre a janela da Pluggy: escolha MeuPluggy.</> },
];

const Note = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-[var(--text-secondary)]">{children}</p>;
const BIG = 'h-[52px] gap-2.5 px-7 text-[17px]';

/** In place of the pages about money while there is none to show. */
export function Welcome() {
  const { state, backendStatus, setSetupStatus, saveSetupDraft } = useFinance();
  const configured = backendStatus.pluggyConfigured;
  const [showsSteps, setShowsSteps] = useState(false);
  const { cloudFolder } = backendStatus;
  const connect = 'Conectar meus bancos';
  const shield = <ShieldCheck className="h-5 w-5" />;
  const areStepsOpen = !configured && showsSteps;

  return (
    <section data-testid="welcome" data-ref="GER-15" className="flex min-h-[calc(100vh-124px)] flex-col justify-between gap-10 pt-8 short:gap-5 short:pt-0">
      <div>
        <Headline as="h1" className="max-w-none text-[clamp(28px,4vw,54px)] leading-[1.08] short:text-[42px]">Seu dinheiro em um só lugar.</Headline>
        <div data-ref="GER-15.a" className="mt-7 w-fit short:mt-5">
          {configured ? (
            <PluggyConnectButton size="lg" label={connect} className={BIG} />
          ) : (
            <Button
              variant="primary"
              size="lg"
              className={BIG}
              leftIcon={shield}
              rightIcon={<ChevronDown className={cn('h-5 w-5 transition-transform', showsSteps && 'rotate-180')} />}
              aria-expanded={showsSteps}
              onClick={() => setShowsSteps((prev) => !prev)}
              data-testid="connect-steps-btn"
            >
              {connect}
            </Button>
          )}
        </div>
      </div>
      {cloudFolder && (
        <p role="alert" data-testid="cloud-folder-warning" data-ref="GER-15.d" className="max-w-[100ch] text-sm font-medium leading-relaxed text-[var(--semantic-alert)]">
          {getCloudWarning(cloudFolder)}
        </p>
      )}
      {areStepsOpen ? (
        <ol data-testid="connect-steps" className="grid min-h-[390px] content-center gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4 short:min-h-[340px]">
          {KEY_STEPS.map((step, i) => (
            <li key={step.title} className="border-t border-[var(--border-strong)] pt-5">
              <span aria-hidden className="text-[44px] font-light leading-none tabular-nums">{i + 1}</span>
              <p className="mt-5 text-lg font-semibold leading-snug">{step.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{step.text}</p>
            </li>
          ))}
        </ol>
      ) : (
        <WelcomeFlow />
      )}
      <div data-ref="GER-15.b" className="flex flex-wrap gap-x-12 gap-y-4 border-t border-[var(--border-subtle)] pt-6 short:pt-4">
        <div className="flex items-center gap-4">
          <Button
            variant="secondary"
            data-testid="welcome-type"
            onClick={() => {
                // Whoever left halfway goes on from there
              if (!state.setupDraft) saveSetupDraft({ step: 1, seen: 1, answers: {} });
              setSetupStatus('PENDING');
            }}
          >
            Começar sem banco
          </Button>
          <Note>Registro manual de renda e gastos.</Note>
        </div>
        <div className="flex items-center gap-4">
          <Button variant="secondary" rightIcon={<ArrowRight className="h-4 w-4" />} onClick={openDemo} data-testid="open-demo">
            Ver a demonstração
          </Button>
          <Note>Dados fictícios.</Note>
        </div>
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
