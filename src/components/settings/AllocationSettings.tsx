import React, { useEffect, useMemo, useState } from 'react';
import { DEFAULT_BUDGET_BUCKETS } from '../../data/defaults';
import { round2 } from '../../domain/calculations';
import { formatShare } from '../../domain/stories/budget';
import type { BudgetAllocationMode, BudgetBucket } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL } from '../../utils/format';
import { useExplain } from '../budget/useExplain';
import { Button } from '../ui/DataTableControls';
import { TipContent } from '../ui/HoverTip';
import { Modal } from '../ui/MotionPrimitives';
import { Choice } from './Choice';
import { FormRow, FormSection } from './FormSection';

const KINDS = [
  { kind: 'EXPENSE' as const, label: 'Para gastar', color: 'var(--semantic-expense)' },
  { kind: 'INVESTMENT' as const, label: 'Para investir', color: 'var(--semantic-invest)' },
];

export function AllocationSettings() {
  const {
    state,
    privacyMode: masked,
    updateBuckets,
    resetBucketsToDefault,
    updatePreferences,
    pushToast,
  } = useFinance();
  const { budgetMode, referenceMonthlyIncome: income } = state.preferences;
  const [active, setActive] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [incomeInput, setIncomeInput] = useState(String(income));
  useEffect(() => setIncomeInput(String(income)), [income]);

  const amountOf = (b: BudgetBucket) =>
    budgetMode === 'AMOUNT' && typeof b.targetAmount === 'number'
      ? b.targetAmount
      : round2((income * b.targetPercent) / 100);
  const groups = KINDS.map((entry) => ({
    ...entry,
    buckets: state.buckets.filter((b) => b.kind === entry.kind),
  })).filter((group) => group.buckets.length > 0);
  const total = round2(state.buckets.reduce((sum, b) => sum + b.targetPercent, 0));

  const change = (id: string, patch: Partial<BudgetBucket>) =>
    updateBuckets(state.buckets.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const setPercent = (id: string, value: number) => {
    const targetPercent = Math.max(0, Math.min(100, round2(value)));
    change(id, { targetPercent, targetAmount: round2((income * targetPercent) / 100) });
  };
  const setAmount = (id: string, value: number) => {
    const targetAmount = Math.max(0, round2(value));
    change(id, { targetAmount, targetPercent: income > 0 ? round2((targetAmount / income) * 100) : 0 });
  };

  const setMode = (mode: BudgetAllocationMode) => {
    if (mode === budgetMode) return;
    updateBuckets(
      state.buckets.map((b) => {
        const fromPercent = round2((income * b.targetPercent) / 100);
        if (mode === 'AMOUNT') return { ...b, targetAmount: fromPercent };
        const amount = b.targetAmount ?? fromPercent;
        return { ...b, targetPercent: income > 0 ? round2((amount / income) * 100) : b.targetPercent };
      })
    );
    updatePreferences({ budgetMode: mode });
  };

  const saveIncome = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(incomeInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    updatePreferences({ referenceMonthlyIncome: round2(parsed) });
    pushToast({
      title: 'Renda de referência atualizada',
      description: formatBRL(parsed, { masked }),
      variant: 'success',
    });
  };

  const saveBuckets = () => {
    updateBuckets(state.buckets.map((b) => ({ ...b, name: b.name.trim() || 'Meta' })));
    const isWhole = Math.abs(total - 100) < 0.05;
    pushToast({
      title: 'Metas salvas',
      description: isWhole ? 'Os baldes somam 100% da renda.' : `Os baldes somam ${formatShare(total)} da renda.`,
      variant: isWhole ? 'success' : 'warning',
    });
  };

  const losing = useMemo(() => {
    const kept = new Set(DEFAULT_BUDGET_BUCKETS.map((b) => b.id));
    return state.transactions.filter((tx) => tx.bucketId && !kept.has(tx.bucketId)).length;
  }, [state.transactions]);

  return (
    <>
      <AllocationBar
        groups={groups.map((g) => ({ ...g, amount: round2(g.buckets.reduce((s, b) => s + amountOf(b), 0)) }))}
        total={total}
        amountOf={amountOf}
        active={active}
        onActive={setActive}
        masked={masked}
      />

      <FormSection title="Renda" data-ref="CFG-05">
        <FormRow
          label="Renda de referência"
          note="Vale para os limites até as entradas do mês passarem dela."
          htmlFor="reference-income-input"
        >
          <form onSubmit={saveIncome} className="flex items-center gap-2.5">
            <MoneyInput
              id="reference-income-input"
              masked={masked}
              min={100}
              value={incomeInput}
              onChange={setIncomeInput}
              testId="reference-income-input"
              className="w-40"
            />
            <Button type="submit" data-testid="save-income-btn">
              Salvar renda
            </Button>
          </form>
        </FormRow>
        <FormRow label="Definir cada balde em">
          <Choice<BudgetAllocationMode>
            label="Definir cada balde em"
            value={budgetMode}
            onChange={setMode}
            options={[
              { value: 'PERCENT', label: '% da renda' },
              { value: 'AMOUNT', label: 'Reais' },
            ]}
          />
        </FormRow>
      </FormSection>

      {groups.map((group) => (
        <FormSection key={group.kind} data-ref="CFG-06" title={group.label} data-ledger>
          {group.buckets.map((bucket) => (
            <div
              key={bucket.id}
              onPointerEnter={() => setActive(bucket.id)}
              onPointerLeave={() => setActive(null)}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-3 py-3.5 md:grid-cols-[minmax(0,230px)_minmax(0,1fr)_104px_120px]"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: bucket.color }} />
                <input
                  type="text"
                  value={bucket.name}
                  onChange={(e) => change(bucket.id, { name: e.target.value })}
                  aria-label={`Nome do balde ${bucket.name}`}
                  data-testid={`bucket-name-${bucket.id}`}
                  className="fh-input h-10 min-w-0 flex-1 px-3 text-base"
                />
              </span>
              {budgetMode === 'PERCENT' ? (
                <>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={bucket.targetPercent}
                    onChange={(e) => setPercent(bucket.id, Number(e.target.value))}
                    onFocus={() => setActive(bucket.id)}
                    onBlur={() => setActive(null)}
                    aria-label={`Percentual de ${bucket.name}`}
                    data-testid={`bucket-slider-${bucket.id}`}
                    style={{
                      background: `linear-gradient(to right, ${group.color} ${bucket.targetPercent}%, var(--bg-elevated) ${bucket.targetPercent}%)`,
                    }}
                    className="order-last col-span-2 h-1.5 w-full cursor-pointer appearance-none rounded-full md:order-none md:col-span-1 [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[var(--text-primary)] [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-[var(--bg-canvas)] [&::-webkit-slider-thumb]:bg-[var(--text-primary)]"
                  />
                  <span className="relative w-[104px]">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={bucket.targetPercent}
                      onChange={(e) => setPercent(bucket.id, Number(e.target.value))}
                      aria-label={`Valor percentual de ${bucket.name}`}
                      data-testid={`bucket-percent-${bucket.id}`}
                      className="fh-input h-10 w-full pl-3 pr-8 text-right text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                      %
                    </span>
                  </span>
                  <span className="hidden text-right text-base text-[var(--text-secondary)] tabular-nums md:block">
                    {formatBRL(amountOf(bucket), { masked })}
                  </span>
                </>
              ) : (
                <>
                  <span className="hidden md:block" />
                  <MoneyInput
                    masked={masked}
                    min={0}
                    value={String(amountOf(bucket))}
                    onChange={(value) => setAmount(bucket.id, Number(value))}
                    label={`Valor mensal de ${bucket.name}`}
                    testId={`bucket-amount-${bucket.id}`}
                    className="w-36 md:col-start-3 md:-ml-10"
                  />
                  <span className="hidden text-right text-base text-[var(--text-secondary)] tabular-nums md:block">
                    {formatShare(bucket.targetPercent)}
                  </span>
                </>
              )}
            </div>
          ))}
        </FormSection>
      ))}

      <div data-ref="CFG-07" className="flex flex-wrap gap-2.5 border-t border-[var(--border-subtle)] pt-6">
        <Button variant="primary" onClick={saveBuckets} data-testid="save-buckets-btn">
          Salvar metas
        </Button>
        <Button variant="ghost" onClick={() => setResetOpen(true)} data-testid="reset-buckets-btn">
          Restaurar baldes padrão
        </Button>
      </div>

      <Modal
        code="CFG-08"
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Restaurar baldes padrão?"
        maxWidth="max-w-md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              data-testid="reset-buckets-confirm-btn"
              onClick={() => {
                resetBucketsToDefault();
                setResetOpen(false);
              }}
            >
              Restaurar
            </Button>
          </>
        }
      >
        <p className="text-base leading-relaxed text-[var(--text-secondary)]">
          Seus nomes, cores e metas serão trocados pelos {DEFAULT_BUDGET_BUCKETS.length} baldes padrão, e os
          baldes que você criou serão apagados.{' '}
          {losing > 0 &&
            (losing === 1 ? '1 lançamento ficará sem meta. ' : `${losing} lançamentos ficarão sem meta. `)}
          Não dá para desfazer.
        </p>
      </Modal>
    </>
  );
}

function MoneyInput({
  id,
  label,
  masked,
  min,
  value,
  onChange,
  testId,
  className,
}: {
  id?: string;
  label?: string;
  masked: boolean;
  min: number;
  value: string;
  onChange: (value: string) => void;
  testId: string;
  className?: string;
}) {
  return (
    <span className={cn('relative block', className)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
        R$
      </span>
      <input
        id={id}
        type={masked ? 'password' : 'number'}
        min={min}
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        data-testid={testId}
        className="fh-input h-10 w-full pl-10 pr-3 text-right text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
    </span>
  );
}

interface BarGroup {
  kind: BudgetBucket['kind'];
  label: string;
  color: string;
  buckets: BudgetBucket[];
  amount: number;
}

/** The income as one bar. What has no bucket stays empty; past 100% the end of the income is marked. */
function AllocationBar({
  groups,
  total,
  amountOf,
  active,
  onActive,
  masked,
}: {
  groups: BarGroup[];
  total: number;
  amountOf: (bucket: BudgetBucket) => number;
  active: string | null;
  onActive: (id: string | null) => void;
  masked: boolean;
}) {
  const explain = useExplain();
  const scale = Math.max(total, 100);
  const width = (percent: number) => `${(Math.max(0, percent) / scale) * 100}%`;
  return (
    <div className="mb-9" data-testid="allocation-bar" data-ref="CFG-04">
      <div className="relative">
        <div className="flex h-12 overflow-hidden rounded-[4px] bg-[var(--bg-elevated)]">
          {groups.flatMap((group) =>
            group.buckets.map((bucket) => (
              <button
                key={bucket.id}
                type="button"
                aria-label={`${bucket.name}: ${formatShare(bucket.targetPercent)} da renda`}
                className="h-full min-w-0 border-r-2 border-[var(--bg-canvas)] transition-[width,opacity] duration-300 focus-visible:[box-shadow:inset_0_0_0_3px_var(--text-primary)]"
                style={{
                  width: width(bucket.targetPercent),
                  borderRightWidth: bucket.targetPercent > 0 ? 2 : 0,
                  background: group.color,
                  opacity: active !== null && active !== bucket.id ? 0.3 : 1,
                }}
                {...explain(
                  bucket.id,
                  () => (
                    <TipContent
                      masked={masked}
                      amount={amountOf(bucket)}
                      title={`por mês em ${bucket.name}`}
                      facts={[`${formatShare(bucket.targetPercent)} da renda`]}
                    />
                  ),
                  { onActive }
                )}
              />
            ))
          )}
        </div>
        {total > 100.05 && (
          <span
            aria-hidden="true"
            className="absolute -inset-y-1.5 w-0.5 bg-[var(--text-primary)] transition-[left] duration-300"
            style={{ left: width(100) }}
          />
        )}
      </div>
      <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
        {groups.map((group) => (
          <div key={group.kind} className="flex items-baseline gap-2.5">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: group.color }} aria-hidden="true" />
            <dt className="text-sm text-[var(--text-secondary)]">{group.label}</dt>
            <dd className="text-base font-medium text-[var(--text-primary)] tabular-nums">
              {formatShare(group.buckets.reduce((sum, b) => sum + b.targetPercent, 0))}
              {group.buckets.filter((b) => b.targetPercent > 0).length > 1 && (
                <span className="ml-2 font-normal text-[var(--text-secondary)]">{formatBRL(group.amount, { masked })}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
