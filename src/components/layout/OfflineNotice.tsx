import React, { useState } from 'react';
import { START_COMMAND } from '../../utils/startCommand';
import { useFinance } from '../../store/FinanceContext';
import { formatDateTimeBR } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { Headline, Lead } from '../ui/PageHeader';

function useRetry() {
  const { reconnect } = useFinance();
  const [trying, setTrying] = useState(false);
  const retry = async () => {
    setTrying(true);
    await reconnect();
    setTrying(false);
  };
  return { trying, retry };
}

/** Above the pages: they show an old copy, and nothing changed on it is kept. */
export function OfflineBanner({ savedAt }: { savedAt: string | null }) {
  const { trying, retry } = useRetry();
  return (
    <div
      role="status"
      data-testid="offline-banner" data-ref="GER-06"
      className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-y border-[var(--border-subtle)] py-3 text-sm"
    >
      <p className="flex items-baseline gap-3">
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[var(--semantic-warning)]" />
        <span>
          O servidor está desligado. Esta é uma cópia{' '}
          {savedAt ? `de ${formatDateTimeBR(new Date(savedAt))}` : 'antiga'}, e o que você mudar nela não
          será salvo.
        </span>
      </p>
      <Button variant="secondary" size="sm" loading={trying} onClick={() => void retry()}>
        Tentar de novo
      </Button>
    </div>
  );
}

/** In place of the pages: there is nothing true to show. */
export function OfflineScreen() {
  const { trying, retry } = useRetry();
  return (
    <section data-testid="offline-screen" data-ref="GER-07" className="max-w-2xl py-10">
      <Headline>O servidor está desligado.</Headline>
      <Lead className="mt-3">
        Seus dados continuam salvos neste computador. Para vê-los, rode{' '}
        <code className="whitespace-nowrap text-[var(--text-primary)]">{START_COMMAND}</code> na pasta do Finance
        Hub. Esta página se conecta sozinha.
      </Lead>
      <Button className="mt-6" variant="secondary" loading={trying} onClick={() => void retry()}>
        Tentar de novo
      </Button>
    </section>
  );
}
