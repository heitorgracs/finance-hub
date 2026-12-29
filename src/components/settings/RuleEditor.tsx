import React, { useMemo, useState } from 'react';
import { getBucketsFor, getDirection, getTagsFor } from '../../domain/classification';
import { doesRuleMatchTransaction } from '../../domain/rulesEngine';
import type { CashFlowCategory, ClassificationRule, TransactionType, UserSetField } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { Checkbox } from '../ui/Checkbox';
import { Button } from '../ui/DataTableControls';
import { InlineSelect } from '../ui/InlineSelect';
import { Modal } from '../ui/MotionPrimitives';

interface RuleFormState {
  name: string;
  priority: number;
  enabled: boolean;
  descriptionContains: string;
  accountId: string;
  transactionType: '' | TransactionType;
  minAmount: string;
  maxAmount: string;
  setBucketId: string;
  addTagId: string;
  setCashFlowCategory: '' | CashFlowCategory;
  markInternalTransfer: boolean;
  markHidden: boolean;
}

function toForm(rule: ClassificationRule | null, nextPriority: number): RuleFormState {
  const { match = {}, action = {} } = rule ?? {};
  return {
    name: rule?.name ?? '',
    priority: rule?.priority ?? nextPriority,
    enabled: rule?.enabled ?? true,
    descriptionContains: match.descriptionContains ?? '',
    accountId: match.accountId ?? '',
    transactionType: match.transactionType ?? '',
    minAmount: typeof match.minAmount === 'number' ? String(match.minAmount) : '',
    maxAmount: typeof match.maxAmount === 'number' ? String(match.maxAmount) : '',
    setBucketId: action.setBucketId ?? '',
    addTagId: action.addTagId ?? '',
    setCashFlowCategory: action.setCashFlowCategory ?? '',
    markInternalTransfer: Boolean(action.markInternalTransfer),
    markHidden: Boolean(action.markHidden),
  };
}

function toRule(form: RuleFormState): Omit<ClassificationRule, 'id'> {
  const min = form.minAmount.trim() !== '' ? Number(form.minAmount) : undefined;
  const max = form.maxAmount.trim() !== '' ? Number(form.maxAmount) : undefined;
  return {
    name: form.name.trim(),
    enabled: form.enabled,
    priority: Math.max(1, Math.round(Number(form.priority) || 1)),
    match: {
      descriptionContains: form.descriptionContains.trim() || undefined,
      accountId: form.accountId || undefined,
      transactionType: form.transactionType || undefined,
      minAmount: Number.isFinite(min) ? min : undefined,
      maxAmount: Number.isFinite(max) ? max : undefined,
    },
    action: {
      setBucketId: form.setBucketId || undefined,
      addTagId: form.addTagId || undefined,
      markInternalTransfer: form.markInternalTransfer || undefined,
      markHidden: form.markHidden || undefined,
      setCashFlowCategory: form.setCashFlowCategory || undefined,
    },
  };
}

export function RuleEditor({
  open,
  rule,
  start,
  onClose,
}: {
  open: boolean;
  /** Null creates a new one. */
  rule: ClassificationRule | null;
  /** What a new one begins with. */
  start?: ClassificationRule;
  onClose: () => void;
}) {
  return (
    <Modal
      code="CFG-11"
      open={open}
      onClose={onClose}
      title={rule ? 'Editar regra' : 'Nova regra'}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="rule-builder-form" data-testid="rule-save-btn">
            {rule ? 'Salvar regra' : 'Criar regra'}
          </Button>
        </>
      }
    >
      <RuleForm key={rule?.id ?? 'new'} rule={rule} start={start} onDone={onClose} />
    </Modal>
  );
}

const INPUT = 'fh-input h-10 w-full px-3 text-base';

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="min-w-0">
      <Label {...(htmlFor ? { htmlFor } : {})} className="mb-1.5 block text-sm text-[var(--text-secondary)]">
        {label}
      </Label>
      {children}
    </div>
  );
}

function RuleForm({ rule, start, onDone }: { rule: ClassificationRule | null; start?: ClassificationRule; onDone: () => void }) {
  const { state, addRule, updateRule, pushToast } = useFinance();
  const [form, setForm] = useState(() =>
    toForm(rule ?? start ?? null, state.rules.length > 0 ? Math.max(...state.rules.map((r) => r.priority)) + 1 : 1)
  );
  const set = <K extends keyof RuleFormState>(key: K, value: RuleFormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // A bucket only fits money going out, so choosing one also settles which tags make sense
  const direction = form.transactionType
    ? getDirection(form.transactionType)
    : form.setBucketId
      ? 'EXPENSE'
      : null;
  const buckets = getBucketsFor(state.buckets, direction);
  const pickType = (transactionType: RuleFormState['transactionType']) =>
    setForm((prev) => {
      const next = transactionType ? getDirection(transactionType) : null;
      return {
        ...prev,
        transactionType,
        setBucketId: next === 'INCOME' ? '' : prev.setBucketId,
        addTagId: getTagsFor(state.tags, next).some((t) => t.id === prev.addTagId) ? prev.addTagId : '',
      };
    });

  const matches = useMemo(() => {
    const candidate: ClassificationRule = { id: rule?.id ?? 'preview', ...toRule(form), enabled: true };
    const { action } = candidate;
    const targets: UserSetField[] = [];
    if (action.setBucketId !== undefined) targets.push('bucketId');
    if (action.addTagId) targets.push('tagIds');
    if (typeof action.markInternalTransfer === 'boolean') targets.push('isInternalTransfer');
    if (typeof action.markHidden === 'boolean') targets.push('isHiddenFromReports');
    // A transaction whose fields were all set by hand is out of the rule's reach
    return state.transactions.filter(
      (tx) =>
        doesRuleMatchTransaction(candidate, tx) &&
        !(targets.length > 0 && targets.every((field) => tx.userSetFields?.includes(field)))
    ).length;
  }, [rule, form, state.transactions]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const payload = toRule(form);
    if (rule) {
      updateRule(rule.id, payload);
      pushToast({ title: 'Regra atualizada', description: payload.name, variant: 'success' });
    } else {
      addRule(payload);
    }
    onDone();
  };

  return (
    <form id="rule-builder-form" onSubmit={save} className="space-y-5 py-1">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_110px]">
        <Field label="Nome" htmlFor="rule-name-input">
          <input
            id="rule-name-input"
            type="text"
            autoFocus
            required
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Ex.: Transporte por aplicativo"
            data-testid="rule-name-input"
            className={INPUT}
          />
        </Field>
        <Field label="Ordem" htmlFor="rule-priority-input">
          <input
            id="rule-priority-input"
            type="number"
            min={1}
            max={999}
            value={form.priority}
            onChange={(e) => set('priority', Number(e.target.value) || 1)}
            data-testid="rule-priority-input"
            className={INPUT}
          />
        </Field>
      </div>

      <div role="group" aria-label="Quando" className="space-y-4 border-t border-[var(--border-subtle)] pt-5">
        <h3 className="text-base font-medium text-[var(--text-primary)]">Quando</h3>
        <Field label="A descrição tem (separe opções com | )" htmlFor="rule-description-input">
          <input
            id="rule-description-input"
            type="text"
            value={form.descriptionContains}
            onChange={(e) => set('descriptionContains', e.target.value)}
            placeholder="Ex.: uber|99app|cabify"
            data-testid="rule-description-input"
            className={INPUT}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Conta">
            <InlineSelect
              size="md"
              ariaLabel="Conta específica"
              value={form.accountId}
              onChange={(value) => set('accountId', value)}
              className="w-full"
              options={[
                { value: '', label: 'Qualquer conta', muted: true },
                ...state.accounts.map((acc) => ({ value: acc.id, label: `${acc.institutionName}, ${acc.name}` })),
              ]}
            />
          </Field>
          <Field label="Tipo">
            <InlineSelect
              size="md"
              ariaLabel="Tipo de lançamento"
              value={form.transactionType}
              onChange={(value) => pickType(value as RuleFormState['transactionType'])}
              className="w-full"
              options={[
                { value: '', label: 'Qualquer tipo', muted: true },
                { value: 'EXPENSE', label: 'Saída', color: 'var(--semantic-expense)' },
                { value: 'INCOME', label: 'Entrada', color: 'var(--semantic-income)' },
                { value: 'TRANSFER', label: 'Transferência', color: 'var(--flow-other)' },
              ]}
            />
          </Field>
          {(['minAmount', 'maxAmount'] as const).map((key) => (
            <Field
              key={key}
              label={key === 'minAmount' ? 'Valor mínimo, em reais' : 'Valor máximo, em reais'}
              htmlFor={`rule-${key}`}
            >
              <input
                id={`rule-${key}`}
                type="number"
                min={0}
                step="0.01"
                value={form[key]}
                onChange={(e) => set(key, e.target.value)}
                placeholder="Opcional"
                className={INPUT}
              />
            </Field>
          ))}
        </div>
      </div>

      <div role="group" aria-label="Fazer" className="space-y-4 border-t border-[var(--border-subtle)] pt-5">
        <h3 className="text-base font-medium text-[var(--text-primary)]">Fazer</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {buckets.length > 0 && (
          <Field label="Meta">
            <InlineSelect
              size="md"
              ariaLabel="Atribuir meta (balde)"
              value={form.setBucketId}
              onChange={(value) => set('setBucketId', value)}
              data-testid="rule-bucket-select"
              className="w-full"
              options={[
                { value: '', label: 'Não mudar', muted: true },
                ...buckets.map((b) => ({ value: b.id, label: b.name, color: b.color })),
              ]}
            />
          </Field>
          )}
          <Field label="Tag">
            <InlineSelect
              size="md"
              ariaLabel="Adicionar tag"
              value={form.addTagId}
              onChange={(value) => set('addTagId', value)}
              data-testid="rule-tag-select"
              className="w-full"
              options={[
                { value: '', label: 'Não adicionar', muted: true },
                ...getTagsFor(state.tags, direction, [form.addTagId]).map((t) => ({ value: t.id, label: t.name, color: t.color })),
              ]}
            />
          </Field>
        </div>
        <Field label="Tipo de movimento">
          <InlineSelect
            size="md"
            ariaLabel="Categoria de fluxo de caixa"
            value={form.setCashFlowCategory}
            onChange={(value) => set('setCashFlowCategory', value as RuleFormState['setCashFlowCategory'])}
            className="w-full"
            options={[
              { value: '', label: 'Conforme a meta', muted: true },
              { value: 'CONSUMPTION', label: 'Consumo' },
              { value: 'APORTE', label: 'Aporte' },
              { value: 'RESGATE', label: 'Resgate' },
              { value: 'DIVIDEND_REINVEST', label: 'Reinvestimento de proventos' },
              { value: 'INTERNAL', label: 'Transferência interna' },
            ]}
          />
        </Field>
        <div className="space-y-3 pt-1">
          <label className="flex cursor-pointer items-center gap-3 text-base text-[var(--text-primary)]">
            <Checkbox
              checked={form.markInternalTransfer}
              onChange={(checked) => set('markInternalTransfer', checked)}
              ariaLabel="Marcar como transferência interna"
            />
            Marcar como transferência interna
          </label>
          <label className="flex cursor-pointer items-center gap-3 text-base text-[var(--text-primary)]">
            <Checkbox
              checked={form.markHidden}
              onChange={(checked) => set('markHidden', checked)}
              ariaLabel="Ocultar dos relatórios"
            />
            Ocultar dos relatórios
          </label>
        </div>
      </div>

      <p
        aria-live="polite"
        className="border-t border-[var(--border-subtle)] pt-5 text-base text-[var(--text-primary)] tabular-nums"
      >
        {matches === 0
          ? 'Nenhum lançamento atual corresponde.'
          : matches === 1
            ? '1 lançamento atual corresponde.'
            : `${matches} lançamentos atuais correspondem.`}
      </p>
    </form>
  );
}
