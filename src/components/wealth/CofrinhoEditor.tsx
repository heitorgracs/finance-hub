import React, { useLayoutEffect, useMemo, useState } from 'react';
import type { CofrinhoYieldSummary } from '../../domain/calculations';
import { getCofrinhoSuccessions, isReportedByBank } from '../../domain/cofrinhos';
import { todayIso } from '../../domain/localDate';
import type { CofrinhoPurpose, CofrinhoSnapshot } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Checkbox } from '../ui/Checkbox';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { InfoTooltip, Modal, SegmentedControl } from '../ui/MotionPrimitives';

export interface CofrinhoEditorProps {
  /** The one being edited. Null closes the editor. */
  cofrinho: CofrinhoYieldSummary | null;
  snapshot?: CofrinhoSnapshot;
  onClose: () => void;
}

/**
 * Name, rate, owner and purpose of a cofrinho, and what to do when the bank replaces or drops it.
 * Saving also clears its "needs review" mark.
 */
export function CofrinhoEditor({ cofrinho, snapshot, onClose }: CofrinhoEditorProps) {
  const { state, privacyMode: masked, updateCofrinho, joinCofrinho, separateCofrinho } = useFinance();
  const [formName, setFormName] = useState('');
  const [continues, setContinues] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [formBalance, setFormBalance] = useState('');
  const [formCdiPercent, setFormCdiPercent] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formExclude, setFormExclude] = useState(false);
  const [formOwnerLabel, setFormOwnerLabel] = useState('');
  const [formPurpose, setFormPurpose] = useState<CofrinhoPurpose>('INVESTMENT');
  const [formCountYield, setFormCountYield] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Only when another cofrinho is opened: a refresh in the background must not undo what was typed
  useLayoutEffect(() => {
    if (!cofrinho) return;
    setFormName(cofrinho.name);
    setContinues(getCofrinhoSuccessions(state).find((s) => s.newId === cofrinho.id)?.oldId ?? '');
    setFormPurpose(snapshot?.purpose ?? 'INVESTMENT');
    setFormCountYield(Boolean(snapshot?.countYieldAsIncome));
    setFormBalance(String(cofrinho.currentBalance ?? Math.max(0, cofrinho.netFlow)).replace('.', ','));
    setFormCdiPercent(cofrinho.cdiPercent > 0 ? String(cofrinho.cdiPercent).replace('.', ',') : '');
    setFormDate(cofrinho.lastUpdatedDate ?? todayIso());
    setFormExclude(cofrinho.excludeFromTotals);
    setFormOwnerLabel(cofrinho.ownerLabel ?? '');
    setFormError(null);
  }, [cofrinho]);

  // The bank's own balance comes back at the next sync, so it is not a field
  const isReported = Boolean(snapshot && isReportedByBank(state, snapshot));
  /** Cofrinhos this one may continue: the ones the bank no longer lists. */
  const older = useMemo(
    () =>
      (state.cofrinhos ?? []).filter(
        (c) => c.id !== cofrinho?.id && !c.closed && !isReportedByBank(state, c)
      ),
    [state, cofrinho?.id]
  );
  const kept = isReported ? older.find((c) => c.id === continues) : undefined;
  const succession = useMemo(
    () => getCofrinhoSuccessions(state).find((s) => s.newId === cofrinho?.id && s.oldId === continues),
    [state, cofrinho?.id, continues]
  );
  const run = async (action: Promise<boolean>) => {
    setIsSaving(true);
    const saved = await action;
    setIsSaving(false);
    if (saved) onClose();
  };

  const handleSaveCofrinho = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cofrinho || isSaving) return;
    if (kept) {
      void run(joinCofrinho(cofrinho.id, kept.id));
      return;
    }

    const name = formName.trim();
    const sameName = (n: string) => n.trim().toLowerCase() === name.toLowerCase();
    if (!name) {
      setFormError('Informe um nome.');
      return;
    }
    if (
      name !== cofrinho.name &&
      state.cofrinhos?.some((c) => c.id !== cofrinho.id && [c.name, ...(c.sourceAliases ?? [])].some(sameName))
    ) {
      setFormError('Outro cofrinho já usa ou já usou este nome.');
      return;
    }

    const balanceVal = parseMoney(formBalance);
    const cdiVal = formCdiPercent.trim() ? parseMoney(formCdiPercent.replace('%', '')) : 0;
    if (!isReported && (!formBalance.trim() || !Number.isFinite(balanceVal) || balanceVal < 0)) {
      setFormError('Informe um saldo válido (maior ou igual a zero).');
      return;
    }
    if (!Number.isFinite(cdiVal) || cdiVal < 0 || cdiVal > 500) {
      setFormError('Informe um percentual do CDI válido (ex.: 120), ou deixe em branco.');
      return;
    }

    updateCofrinho(cofrinho.id, {
      name,
      ...(isReported ? {} : { currentBalance: balanceVal, lastUpdatedDate: formDate || todayIso() }),
      cdiPercent: cdiVal,
      rateLabel: cdiVal > 0 ? `${cdiVal}% CDI` : '',
      excludeFromTotals: formExclude,
      // '' clears the label on the server; undefined would be dropped from the JSON
      ownerLabel: formExclude ? formOwnerLabel.trim() || 'Terceiros' : '',
      purpose: formPurpose,
      countYieldAsIncome: !formExclude && formCountYield,
      needsReview: false,
    });
    onClose();
  };

  return (
    <Modal
      code="REN-07"
      open={Boolean(cofrinho)}
      onClose={onClose}
      title={cofrinho?.name ?? 'Cofrinho'}
      subtitle={
        isReported
          ? `${formatBRL(cofrinho?.currentBalance ?? 0, { decimals: 2, masked })}, informado pelo banco${
              cofrinho?.lastUpdatedDate ? ` em ${formatDateBR(cofrinho.lastUpdatedDate)}` : ''
            }.`
          : snapshot?.pluggyReserveId
            ? 'O banco não informa mais este cofrinho.'
            : 'O saldo e a taxa entram no cálculo do rendimento estimado.'
      }
      footer={
        <>
          {snapshot && !isReported && (
            <Button
              variant="ghost"
              className="mr-auto"
              data-testid="cofrinho-close-btn"
              data-ref="REN-07.b"
              onClick={() => {
                updateCofrinho(snapshot.id, { closed: true, currentBalance: 0, needsReview: false });
                onClose();
              }}
            >
              Encerrar cofrinho
            </Button>
          )}
          {snapshot?.joined && !kept && (
            <Button
              variant="ghost"
              className="mr-auto"
              data-testid="cofrinho-separate-btn"
              data-ref="REN-07.c"
              disabled={isSaving}
              onClick={() => void run(separateCofrinho(snapshot.id))}
            >
              Separar os dois
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="cofrinho-editor-form"
            data-testid="cofrinho-save-btn"
            disabled={isSaving}
          >
            {kept ? 'Juntar os dois' : 'Salvar alterações'}
          </Button>
        </>
      }
    >
      <form id="cofrinho-editor-form" onSubmit={handleSaveCofrinho} className="space-y-4">
        {formError && (
          <div className="rounded-[10px] border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-soft)] px-3.5 py-2.5 text-xs text-[var(--semantic-expense)]">
            {formError}
          </div>
        )}

        {isReported && older.length > 0 && (
          <div className="space-y-1.5" data-ref="REN-07.a">
            <span className="block text-xs font-medium text-[var(--text-secondary)]">Este cofrinho é</span>
            <InlineSelect
              value={continues}
              ariaLabel="Este cofrinho é"
              data-testid="cofrinho-continues"
              size="md"
              className="w-full"
              onChange={setContinues}
              options={[
                { value: '', label: 'Um cofrinho novo' },
                ...older.map((c) => ({ value: c.id, label: `A continuação de ${c.name}` })),
              ]}
            />
          </div>
        )}

        {kept && cofrinho && (
          <div className="space-y-2 text-sm text-[var(--text-secondary)]" data-testid="cofrinho-join-summary">
            {succession && (
              <p>
                Em {formatDateBR(succession.date)}, {formatBRL(succession.amount, { decimals: 2, masked })} saíram de {kept.name} e
                entraram em {cofrinho.name}.
              </p>
            )}
            <p>
              Fica um cofrinho só: {cofrinho.name}, com{' '}
              {formatBRL(cofrinho.currentBalance ?? 0, { decimals: 2, masked })} e o histórico dos dois.
            </p>
            <p>
              Continua valendo o que você definiu em {kept.name}:{' '}
              {[
                kept.excludeFromTotals
                  ? `${kept.ownerLabel || 'de outra pessoa'}, fora das suas somas`
                  : kept.purpose === 'SAVINGS'
                    ? 'fora dos Limites'
                    : 'conta na meta de investimento',
                kept.rateLabel && `taxa de ${kept.rateLabel}`,
              ]
                .filter(Boolean)
                .join(', ')}
              . Dá para mudar ou separar depois.
            </p>
          </div>
        )}

        {!kept && (
          <>
          <div className="space-y-1.5">
            <label htmlFor="cof-name-input" className="block text-xs font-medium text-[var(--text-secondary)]">
              Nome no app
            </label>
            <input
              id="cof-name-input"
              type="text"
              maxLength={60}
              value={formName}
              onChange={(e) => {
                setFormName(e.target.value);
                if (formError) setFormError(null);
              }}
              data-testid="cofrinho-name-input"
              className="fh-input h-10 w-full px-3 text-sm"
            />
          </div>

          <div className={cn('grid grid-cols-1 gap-3', !isReported && 'sm:grid-cols-2')}>
            {!isReported && (
              <div className="space-y-1.5">
                <label
                  htmlFor="cof-balance-input"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Saldo atual (R$)
                </label>
                <input
                  id="cof-balance-input"
                  type="text"
                  inputMode="decimal"
                  value={formBalance}
                  onChange={(e) => {
                    setFormBalance(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  data-testid="cofrinho-balance-input"
                  className="fh-input h-10 w-full px-3 font-mono-num text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="cof-cdi-input"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Taxa (% do CDI)
              </label>
              <input
                id="cof-cdi-input"
                type="text"
                inputMode="decimal"
                value={formCdiPercent}
                onChange={(e) => {
                  setFormCdiPercent(e.target.value);
                  if (formError) setFormError(null);
                }}
                data-testid="cofrinho-cdi-input"
                className="fh-input h-10 w-full px-3 font-mono-num text-sm"
              />
            </div>
          </div>

          {!isReported && (
          <div className="space-y-1.5">
              <label
                htmlFor="cof-date-input"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Data de referência do saldo
              </label>
              <input
                id="cof-date-input"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="fh-input h-10 w-full px-3 font-mono-num text-sm"
              />
            </div>
          )}

          <div className="space-y-2.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
            <div className="flex items-center gap-2.5">
              <Checkbox
                checked={formExclude}
                onChange={() => setFormExclude((prev) => !prev)}
                ariaLabel="Excluir este cofrinho dos totais próprios"
              />
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Cofrinho de terceiros (excluir dos meus totais próprios)
              </span>
            </div>
            {formExclude && (
              <input
                type="text"
                maxLength={28}
                value={formOwnerLabel}
                onChange={(e) => setFormOwnerLabel(e.target.value)}
                placeholder="Ex: Terceiros · Mãe"
                className="fh-input h-9 w-full px-3 text-xs"
              />
            )}
            <div className="flex items-center gap-2.5">
              <Checkbox
                checked={!formExclude && formCountYield}
                disabled={formExclude}
                onChange={setFormCountYield}
                ariaLabel="Contar rendimento como renda do mês"
                data-testid="cofrinho-count-yield"
              />
              <span
                className={cn(
                  'text-xs font-medium',
                  formExclude ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                )}
              >
                Contar rendimento como renda do mês
              </span>
              <InfoTooltip content="Soma o rendimento líquido estimado à sua renda e ao valor guardado do mês. O dinheiro continua no cofrinho." />
            </div>
          </div>

          {!formExclude && (
            <div className="space-y-1.5" data-testid="cofrinho-purpose">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <span>Conta na meta de investimento?</span>
                <InfoTooltip content="Muda só os Limites. Em Mês, todo cofrinho seu aparece como Guardado." />
              </div>
              <SegmentedControl<CofrinhoPurpose>
                layoutId="cofrinho-purpose"
                size="sm"
                fullWidth
                value={formPurpose}
                onChange={setFormPurpose}
                options={[
                  { value: 'INVESTMENT', label: 'Conta' },
                  { value: 'SAVINGS', label: 'Não conta' },
                ]}
              />
            </div>
          )}
          </>
        )}
      </form>
    </Modal>
  );
}
