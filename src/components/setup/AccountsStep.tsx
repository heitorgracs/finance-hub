import React from 'react';
import type { CofrinhoSnapshot } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';
import { SegmentedControl } from '../ui/MotionPrimitives';
import { Headline, Lead } from '../ui/PageHeader';

export interface CofrinhoAnswer {
  isMine: boolean;
  cdi: string;
}

export const LIST = 'divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]';

export function AccountsStep({
  cofrinhos,
  answerOf,
  onChange,
}: {
  cofrinhos: CofrinhoSnapshot[];
  answerOf: (id: string) => CofrinhoAnswer;
  onChange: (id: string, answer: CofrinhoAnswer) => void;
}) {
  const { state, privacyMode: masked, backendStatus } = useFinance();
  const banks = state.connections.map((c) => c.institutionName);
  return (
    <div data-ref="GER-18.b">
      <Headline as="h1">{cofrinhos.length > 0 ? 'De quem são estes cofrinhos?' : 'Falta conectar algum banco?'}</Headline>
      <Lead className="mt-3">
        {cofrinhos.length > 0 && 'O dinheiro de outra pessoa fica fora das suas somas. '}
        Nada é gravado antes da última etapa.
      </Lead>
      {cofrinhos.length > 0 && (
        <ul className={`mt-8 ${LIST}`}>
          {cofrinhos.map((c) => {
            const answer = answerOf(c.id);
            return (
              <li key={c.id} data-testid="setup-cofrinho" className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
                <div className="min-w-0 flex-1 basis-[200px]">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="text-sm text-[var(--text-secondary)]">{formatBRL(c.currentBalance, { masked })}</p>
                </div>
                <SegmentedControl
                  layoutId={`setup-owner-${c.id}`}
                  value={answer.isMine ? 'me' : 'other'}
                  onChange={(value) => onChange(c.id, { ...answer, isMine: value === 'me' })}
                  options={[
                    { value: 'me', label: 'É meu' },
                    { value: 'other', label: 'De outra pessoa' },
                  ]}
                />
                <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                  Rende
                  <input
                    value={answer.cdi}
                    inputMode="decimal"
                    aria-label={`Quanto do CDI rende ${c.name}`}
                    onChange={(e) => onChange(c.id, { ...answer, cdi: e.target.value })}
                    className="fh-input h-10 w-16 px-2 text-right text-sm tabular-nums"
                  />
                  % do CDI
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {cofrinhos.length > 0 && (
        <p className="mt-3 text-sm text-[var(--text-secondary)]">Sem a taxa, o app não estima o rendimento.</p>
      )}
      {banks.length > 0 && (
        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-[var(--text-secondary)]">
          <span>
            {banks.length === 1 ? 'Conectado: ' : 'Conectados: '}
            <span className="text-[var(--text-primary)]">{banks.join(', ')}</span>
          </span>
          {backendStatus.online && backendStatus.pluggyConfigured && <PluggyConnectButton label="Conectar outro banco" variant="secondary" />}
        </div>
      )}
    </div>
  );
}
