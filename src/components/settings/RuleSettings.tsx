import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { CashFlowCategory, ClassificationRule } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { useShortList } from '../ui/ShortList';
import { Switch } from './FormSection';
import { RuleEditor } from './RuleEditor';

export const CASH_FLOW_LABELS: Record<CashFlowCategory, string> = {
  CONSUMPTION: 'Consumo',
  APORTE: 'Aporte',
  RESGATE: 'Resgate',
  DIVIDEND_REINVEST: 'Reinvestimento de proventos',
  INTERNAL: 'Transferência interna',
};

const TYPE_LABELS = { EXPENSE: 'é uma saída', INCOME: 'é uma entrada', TRANSFER: 'é uma transferência' };

const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;

const ICON_BUTTON =
  'inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]';

export function RuleSettings() {
  const { state, privacyMode: masked, toggleRule, deleteRule, previewRulesBatch, runRulesBatch } = useFinance();
  const [editor, setEditor] = useState<{ open: boolean; rule: ClassificationRule | null }>({ open: false, rule: null });

  const rules = useMemo(() => [...state.rules].sort((a, b) => a.priority - b.priority), [state.rules]);
  const pending = useMemo(
    () => previewRulesBatch().updatedCount,
    // Counted again when rules or transactions change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.rules, state.transactions, state.buckets, previewRulesBatch]
  );

  /** The rule as a sentence: when it applies, then what it does. */
  const describe = ({ match, action }: ClassificationRule): [string, string] => {
    const account = state.accounts.find((a) => a.id === match.accountId);
    const bucket = state.buckets.find((b) => b.id === action.setBucketId);
    const tag = state.tags.find((t) => t.id === action.addTagId);
    const when = [
      match.descriptionContains &&
        `a descrição tem ${match.descriptionContains
          .split('|')
          .map((term) => `“${term.trim()}”`)
          .join(' ou ')}`,
      account && `a conta é ${account.name}`,
      match.transactionType && TYPE_LABELS[match.transactionType],
      typeof match.minAmount === 'number' && `o valor é de pelo menos ${formatBRL(match.minAmount, { decimals: 2, masked })}`,
      typeof match.maxAmount === 'number' && `o valor é de até ${formatBRL(match.maxAmount, { decimals: 2, masked })}`,
    ].filter((x): x is string => Boolean(x));
    const then = [
      bucket && `meta ${bucket.name}`,
      tag && `tag ${tag.name}`,
      action.setCashFlowCategory && `tipo ${CASH_FLOW_LABELS[action.setCashFlowCategory]}`,
      action.markInternalTransfer && 'marca como transferência interna',
      action.markHidden && 'oculta dos relatórios',
    ].filter((x): x is string => Boolean(x));
    return [
      when.length > 0 ? `Quando ${list(when)}` : 'Em qualquer lançamento',
      then.length > 0 ? list(then) : 'não muda nada',
    ];
  };

  const { shown: shownRules, more: moreRules } = useShortList(rules, 15, 'regras');

  return (
    <div>
      <div data-ref="CFG-09" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 pb-4">
        <p className="text-base text-[var(--text-secondary)]" data-testid="rules-preview-badge">
          {pending === 0
            ? '0 pendentes: as regras já valem para todos os lançamentos.'
            : pending === 1
              ? '1 transação seria atualizada se você aplicasse as regras agora.'
              : `${pending} transações seriam atualizadas se você aplicasse as regras agora.`}
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Button onClick={() => runRulesBatch()} data-testid="run-rules-btn">
            Aplicar aos lançamentos existentes
          </Button>
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setEditor({ open: true, rule: null })}
            data-testid="add-rule-btn"
          >
            Nova regra
          </Button>
        </div>
      </div>

      {rules.length === 0 ? (
        <p className="border-t border-[var(--border-subtle)] py-5 text-base text-[var(--text-secondary)]">
          Uma regra dá meta e tag sozinha a lançamentos que se repetem.
        </p>
      ) : (
        <ul data-ref="CFG-10" className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {shownRules.map((rule) => {
            const [when, then] = describe(rule);
            return (
              <li
                key={rule.id}
                data-testid={`rule-card-${rule.id}`} data-ref="CFG-10.a"
                className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-3 sm:grid-cols-[28px_minmax(0,1fr)_auto] sm:items-center"
              >
                <span
                  className="self-start text-base leading-6 text-[var(--text-tertiary)] tabular-nums"
                  title="Ordem em que a regra é aplicada"
                >
                  {rule.priority}
                </span>
                <div className={cn('min-w-0 transition-opacity', !rule.enabled && 'opacity-50')}>
                  <h2 className="text-base font-medium leading-6 text-[var(--text-primary)]">
                    {rule.name}
                    {!rule.enabled && <span className="font-normal text-[var(--text-secondary)]">, pausada</span>}
                  </h2>
                  <p className="mt-0.5 max-w-[75ch] break-words text-sm leading-relaxed text-[var(--text-secondary)]">
                    {when}: <span className="text-[var(--text-primary)]">{then}</span>.
                  </p>
                </div>
                <div className="col-start-2 flex items-center gap-1 sm:col-start-3">
                  <span className="mr-2 inline-flex">
                    <Switch
                      checked={rule.enabled}
                      label={`Ativar ou desativar regra ${rule.name}`}
                      onChange={() => toggleRule(rule.id)}
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditor({ open: true, rule })}
                    aria-label={`Editar regra ${rule.name}`}
                    className={ICON_BUTTON}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteRule(rule.id)}
                    aria-label={`Excluir regra ${rule.name}`}
                    className={ICON_BUTTON}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {moreRules}

      <RuleEditor
        open={editor.open}
        rule={editor.rule}
        onClose={() => setEditor((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
