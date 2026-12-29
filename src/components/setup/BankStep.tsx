import React, { useState } from 'react';
import { MAX_COFRINHO_NAME, getNameOwner, isUnnamed, renameCofrinho } from '../../domain/cofrinhos';
import { getCofrinhoAnswer, isTyped, type CofrinhoAnswer } from '../../domain/setupAnswers';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { PluggyConnectButton } from '../integrations/PluggyConnectButton';
import { SegmentedControl } from '../ui/MotionPrimitives';
import { Months, ROW, StepTitle, type StepProps } from './parts';

/** Another cofrinho already has a name typed here. */
export function getTakenNames({ state, answers }: Pick<StepProps, 'state' | 'answers'>): Set<string> {
  const open = (state.cofrinhos ?? []).filter((c) => !c.closed);
  const renamed = open.map((c) => renameCofrinho(c, getCofrinhoAnswer(state, answers, c.id).name));
  // Two the bank left without a name are not a conflict of the user's
  return new Set(renamed.filter((c) => !isUnnamed(c.name) && getNameOwner(renamed, c.id, c.name)).map((c) => c.id));
}

const isFullName = (name?: string) => (name ?? '').trim().includes(' ');

export function BankStep({ state, answers, change, month }: StepProps) {
  const { backendStatus, privacyMode: masked } = useFinance();
  const cofrinhos = (state.cofrinhos ?? []).filter((c) => !c.closed);
  const taken = getTakenNames({ state, answers });
  const { history } = month.room;
  const banks = [...new Set(state.connections.map((c) => c.institutionName))];
  const canConnect = backendStatus.online && backendStatus.pluggyConfigured;
  const set = (id: string, patch: Partial<CofrinhoAnswer>) =>
    change({ cofrinhos: { ...answers.cofrinhos, [id]: { ...getCofrinhoAnswer(state, answers, id), ...patch } } });
  const userName = answers.userName ?? (isFullName(state.preferences.userName) ? state.preferences.userName! : state.accounts.find((a) => isFullName(a.ownerName))?.ownerName ?? state.preferences.userName ?? '');
  const count = state.transactions.length.toLocaleString('pt-BR');

  return (
    <div data-ref="GER-18.b">
      {isTyped(state) ? (
        <StepTitle title={'Sem banco,\nvocê digita.'} lead="O banco pode entrar depois, e as somas se ajustam ao que ele trouxer." />
      ) : (
        <StepTitle
          title={history.length > 0 ? `${history.length} ${history.length === 1 ? 'mês lido' : 'meses lidos'},\n${count} lançamentos.` : `${count} lançamentos lidos.`}
          lead="Com isso, os próximos passos já chegam preenchidos."
        />
      )}
      {history.length > 0 && <div className="mt-6"><Months list={history} /></div>}
      {cofrinhos.length > 0 && (
        <div className="mt-6">
          <h2 className="font-medium">De quem é cada cofrinho</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">O dinheiro de outra pessoa fica fora das suas somas. Sem a taxa, o app não estima o rendimento.</p>
          <ul className="mt-3 border-b border-[var(--border-subtle)]">
            {cofrinhos.map((c) => {
              const answer = getCofrinhoAnswer(state, answers, c.id);
              return (
                <li key={c.id} data-testid="setup-cofrinho" className={cn(ROW, 'min-h-[46px] grid-cols-[minmax(0,1fr)_120px_150px_auto]')}>
                  <span className="min-w-0">
                    <input
                      value={answer.name}
                      maxLength={MAX_COFRINHO_NAME}
                      placeholder={isUnnamed(c.name) ? 'Dê um nome' : c.name}
                      aria-label={`Nome do cofrinho ${c.name}`}
                      aria-invalid={taken.has(c.id)}
                      onChange={(e) => set(c.id, { name: e.target.value })}
                      className="h-9 w-full max-w-[320px] border-b border-dashed border-[var(--border-strong)] bg-transparent font-medium !shadow-none outline-none focus:border-solid focus:border-[var(--text-primary)]"
                    />
                    {taken.has(c.id) && <span className="text-[13px] text-[var(--semantic-warning)]">Outro cofrinho já tem este nome.</span>}
                  </span>
                  <span className="text-right text-sm tabular-nums">{formatBRL(c.currentBalance, { decimals: 2, masked })}</span>
                  <Rate value={answer.cdi} label={`Quanto do CDI rende ${c.name}`} onChange={(cdi) => set(c.id, { cdi })} />
                  <SegmentedControl
                    layoutId={`setup-owner-${c.id}`}
                    size="sm"
                    value={answer.isMine ? 'me' : 'other'}
                    onChange={(v) => set(c.id, { isMine: v === 'me' })}
                    options={[
                      { value: 'me', label: 'É meu' },
                      { value: 'other', label: 'De outra pessoa' },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!isTyped(state) && (
        <label className="mt-5 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <span className="font-medium">Seu nome completo</span>
          <input
            value={userName}
            maxLength={80}
            autoComplete="name"
            placeholder="Como está no banco"
            data-testid="setup-user-name"
            onChange={(e) => change({ userName: e.target.value })}
            className="h-9 w-[320px] border-b border-dashed border-[var(--border-strong)] bg-transparent !shadow-none outline-none focus:border-solid focus:border-[var(--text-primary)]"
          />
          <span className="text-sm text-[var(--text-secondary)]">Ajuda a reconhecer o que você passa de uma conta sua para outra.</span>
        </label>
      )}
      {(banks.length > 0 || canConnect) && (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-[15px] text-[var(--text-secondary)]">
          {banks.length > 0 && <span>{banks.length === 1 ? 'Conectado: ' : 'Conectados: '}<span className="text-[var(--text-primary)]">{banks.join(', ')}</span></span>}
          {canConnect && <PluggyConnectButton label={banks.length > 0 ? 'Conectar outro banco' : 'Conectar um banco'} variant="secondary" />}
        </div>
      )}
    </div>
  );
}

function Rate({ value, label, onChange }: { value: number | null; label: string; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value ? String(value).replace('.', ',') : '');
  const read = (t: string) => (t.trim() ? parseMoney(t.replace('%', '')) : null);
  const now = read(text);
  const isBad = now !== null && !(now >= 0 && now <= 500);
  return (
    <label className="flex items-center justify-end gap-2 text-[13px] text-[var(--text-secondary)]">
      <input
        value={text}
        inputMode="decimal"
        aria-label={label}
        aria-invalid={isBad}
        onChange={(e) => {
          setText(e.target.value);
          const next = read(e.target.value);
          if (next === null || (next >= 0 && next <= 500)) onChange(next);
        }}
        onBlur={() => isBad && setText(value ? String(value).replace('.', ',') : '')}
        className="fh-input h-9 w-16 px-2 text-right text-sm tabular-nums"
      />
      % do CDI
    </label>
  );
}
