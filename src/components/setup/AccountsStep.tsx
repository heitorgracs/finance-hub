import React from 'react';
import type { CofrinhoSnapshot } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';
import { MAX_COFRINHO_NAME, isUnnamed } from '../../domain/cofrinhos';
import { SegmentedControl } from '../ui/MotionPrimitives';
import { Headline, Lead } from '../ui/PageHeader';

export interface CofrinhoAnswer {
  /** Empty keeps the name it has. */
  name: string;
  isMine: boolean;
  cdi: string;
}

export const LIST = 'divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]';

export function AccountsStep({
  cofrinhos,
  answerOf,
  isTaken,
  onChange,
}: {
  cofrinhos: CofrinhoSnapshot[];
  answerOf: (id: string) => CofrinhoAnswer;
  /** Another cofrinho already has the name typed here. */
  isTaken: (id: string) => boolean;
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
                  <input
                    value={answer.name}
                    maxLength={MAX_COFRINHO_NAME}
                    placeholder={isUnnamed(c.name) ? 'Dê um nome' : c.name}
                    aria-label={`Nome do cofrinho ${c.name}`}
                    aria-invalid={isTaken(c.id)}
                    onChange={(e) => onChange(c.id, { ...answer, name: e.target.value })}
                    className="fh-input h-10 w-full max-w-[300px] px-3 text-base font-medium"
                  />
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">
                    {formatBRL(c.currentBalance, { masked })}
                    {isTaken(c.id) && <span className="text-[var(--semantic-warning)]"> · Outro cofrinho já tem este nome.</span>}
                  </p>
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
