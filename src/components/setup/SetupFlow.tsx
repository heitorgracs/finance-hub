import React, { useLayoutEffect, useMemo, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { getUsualIncome, getLimits, getSetupData, type LimitMode, type SetupChoices, type TagChoice } from '../../domain/setup';
import { getBucketForTag } from '../../domain/bankCategories';
import { round2 } from '../../domain/calculations';
import { getNameOwner, isUnnamed, renameCofrinho } from '../../domain/cofrinhos';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Button } from '../ui/DataTableControls';
import { AccountsStep, type CofrinhoAnswer } from './AccountsStep';
import { IncomeStep } from './IncomeStep';
import { LimitsStep } from './LimitsStep';
import { RecurrencesStep } from './RecurrencesStep';
import { ReviewStep } from './ReviewStep';
import { SpendingStep, type TagGroup } from './SpendingStep';

export type StepId = 'accounts' | 'income' | 'spending' | 'recurrences' | 'limits' | 'review';
const NAMES: Record<StepId, string> = {
  accounts: 'Contas',
  income: 'Renda',
  spending: 'Gastos',
  recurrences: 'Contas fixas',
  limits: 'Limites',
  review: 'Conferir',
};
const toText = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Everything the app could guess from the first connection, to agree with or change. Saved only at the end. */
export function SetupFlow() {
  const { state, setSetupStatus, confirmSetup, setActiveRoute } = useFinance();
  const data = useMemo(() => getSetupData(state), [state]);
  const cofrinhos = (state.cofrinhos ?? []).filter((c) => !c.closed);
  const steps = (Object.keys(NAMES) as StepId[]).filter(
    (id) => (id !== 'income' || data.incomes.length > 0) && (id !== 'recurrences' || data.recurrences.length > 0)
  );

  const isReview = state.setup === 'REVIEW';
  const [step, setStep] = useState<StepId>('accounts');
  const [seen, setSeen] = useState<Set<StepId>>(new Set());
  const [skipped, setSkipped] = useState<Set<StepId>>(new Set());
  const [isSaving, setSaving] = useState(false);
  // In braces: newer browsers return a promise, which React would take for a cleanup
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  const [owners, setOwners] = useState<Record<string, CofrinhoAnswer>>({});
  /** Tag chosen by hand for an income name; '' is none. */
  const [incomeTags, setIncomeTags] = useState<Record<string, string>>({});
  /** Tag chosen by hand for a purchase. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  /** Purchases unticked: they stay without a tag. */
  const [off, setOff] = useState<Set<string>>(new Set());
  const [bucketOf, setBucketOf] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<LimitMode>(state.preferences.referenceMonthlyIncome > 0 ? 'KEEP' : 'SPENT');
  const [incomeText, setIncomeText] = useState<string | null>(null);
  const [limitTexts, setLimitTexts] = useState<Record<string, string>>({});

  const salaryTag = state.tags.find((t) => t.id === 'tag-salario') ?? state.tags.find((t) => /^sal[aá]rio$/i.test(t.name));
  const incomeTagOf = (key: string) =>
    incomeTags[key] ?? (data.incomes.find((g) => g.key === key)?.isSalary ? (salaryTag?.id ?? '') : '');

  // Spending by tag, with every change made so far
  const suggestedTag = useMemo(
    () => new Map(data.suggestions.flatMap((s) => s.transactionIds.map((id) => [id, s.tagId] as const))),
    [data]
  );
  const bucketFor = (tagId: string) => bucketOf[tagId] ?? getBucketForTag(state, tagId) ?? '';
  const groups: TagGroup[] = useMemo(() => {
    const byTag = new Map<string, TagGroup>();
    for (const [id, tagId] of [...suggestedTag, ...Object.entries(picked)]) {
      if (!tagId || (picked[id] ?? suggestedTag.get(id)) !== tagId) continue;
      const group = byTag.get(tagId) ?? { tagId, labels: [], ids: [] };
      if (!group.ids.includes(id)) group.ids.push(id);
      byTag.set(tagId, group);
    }
    for (const s of data.suggestions) byTag.get(s.tagId)?.labels.push(...s.labels);
    const totalOf = (g: TagGroup) => g.ids.reduce((sum, id) => sum + (data.spending.get(id)?.amount ?? 0), 0);
    // Installments still to come follow the ones already paid, and never make a row by themselves
    return [...byTag.values()].filter((g) => g.ids.some((id) => data.spending.has(id))).sort((a, b) => totalOf(b) - totalOf(a));
  }, [data, picked, suggestedTag]);
  const chosenIds = (group: TagGroup) => group.ids.filter((id) => !off.has(id));

  // Average of the whole months, with the buckets on screen
  const spent: Record<string, number> = {};
  let withoutBucket = 0;
  if (data.months.length > 0) {
    const now = new Map(skipped.has('spending') ? [] : groups.flatMap((g) => chosenIds(g).map((id) => [id, bucketFor(g.tagId)] as const)));
    for (const [id, item] of data.spending) {
      if (!data.months.includes(item.month)) continue;
      const bucketId = item.bucketId ?? now.get(id);
      if (bucketId) spent[bucketId] = (spent[bucketId] ?? 0) + item.amount / data.months.length;
      else withoutBucket += item.amount / data.months.length;
    }
    for (const id of Object.keys(spent)) spent[id] = round2(spent[id]);
  }

  const salaryIds = new Set([
    ...state.transactions.filter((t) => salaryTag && t.type === 'INCOME' && t.tagIds.includes(salaryTag.id)).map((t) => t.id),
    ...(skipped.has('income') ? [] : data.incomes.filter((g) => salaryTag && incomeTagOf(g.key) === salaryTag.id).flatMap((g) => g.ids)),
  ]);
  const usualIncome = getUsualIncome(state, salaryIds, data.months) || state.preferences.referenceMonthlyIncome;
  const income = incomeText === null ? (mode === 'KEEP' ? state.preferences.referenceMonthlyIncome : usualIncome) : parseMoney(incomeText);
  const isIncomeValid = Number.isFinite(income) && income >= 0;
  const base = getLimits(state.buckets, mode, isIncomeValid ? income : 0, spent, round2(withoutBucket));
  const limits = Object.fromEntries(
    state.buckets.map((b) => [b.id, limitTexts[b.id] === undefined ? base[b.id] : parseMoney(limitTexts[b.id])])
  );
  const areLimitsValid = isIncomeValid && Object.values(limits).every((v) => Number.isFinite(v) && v >= 0);
  const answerOf = (id: string): CofrinhoAnswer => {
    const c = cofrinhos.find((x) => x.id === id)!;
    return owners[id] ?? { name: isUnnamed(c.name) ? '' : c.name, isMine: !c.excludeFromTotals, cdi: c.cdiPercent ? String(c.cdiPercent).replace('.', ',') : '' };
  };
  const cdiOf = (id: string) => {
    const { cdi } = answerOf(id);
    return cdi.trim() ? parseMoney(cdi.replace('%', '')) : null;
  };
  const areRatesValid = cofrinhos.every((c) => {
    const cdi = cdiOf(c.id);
    return cdi === null || (Number.isFinite(cdi) && cdi >= 0 && cdi <= 500);
  });
  const renamed = cofrinhos.map((c) => renameCofrinho(c, answerOf(c.id).name));
  const isTaken = (id: string) => {
    const c = renamed.find((x) => x.id === id)!;
    // Two the bank left without a name are not a conflict of the user's
    return !isUnnamed(c.name) && Boolean(getNameOwner(renamed, id, c.name));
  };
  const areNamesValid = !cofrinhos.some((c) => isTaken(c.id));
  const isStepValid = (step !== 'accounts' || (areRatesValid && areNamesValid)) && (step !== 'limits' || areLimitsValid);

  const tagChoices = (): TagChoice[] => {
    const out: TagChoice[] = [];
    if (!skipped.has('income')) {
      for (const g of data.incomes) {
        const tagId = incomeTagOf(g.key);
        if (tagId) out.push({ tagId, bucketId: null, transactionIds: g.ids, remember: true });
      }
    }
    if (!skipped.has('spending')) {
      for (const g of groups) {
        const bucketId = bucketFor(g.tagId) || null;
        const ids = chosenIds(g);
        // Only what was answered teaches the app: a guess of the bank may be wrong for the next one
        const answered = ids.filter((id) => picked[id]);
        const guessed = ids.filter((id) => !picked[id]);
        if (answered.length) out.push({ tagId: g.tagId, bucketId, transactionIds: answered, remember: true });
        if (guessed.length) out.push({ tagId: g.tagId, bucketId, transactionIds: guessed, remember: false });
      }
    }
    return out;
  };
  const choices = (): SetupChoices => ({
    ...(skipped.has('accounts') || cofrinhos.length === 0
      ? {}
      : { cofrinhos: cofrinhos.map((c) => ({ id: c.id, name: answerOf(c.id).name.trim(), isMine: answerOf(c.id).isMine, cdiPercent: cdiOf(c.id) })) }),
    tags: tagChoices(),
    ...(skipped.has('recurrences') || data.recurrences.length === 0
      ? {}
      : {
          recurrences: {
            accepted: data.recurrences.filter((r) => !refused.has(r.key)).map((r) => r.key),
            refused: [...refused],
          },
        }),
    ...(skipped.has('limits') || (mode === 'KEEP' && Object.keys(limitTexts).length === 0 && incomeText === null)
      ? {}
      : { limits: { income, mode: mode === 'SPLIT' && Object.keys(limitTexts).length === 0 ? 'PERCENT' : 'AMOUNT', amounts: limits } }),
  });

  const goTo = (next: StepId) => {
    if (!isStepValid) return;
    setSeen((prev) => new Set(prev).add(step));
    setStep(next);
  };
  const leave = (skip: boolean) => {
    setSkipped((prev) => {
      const next = new Set(prev);
      if (skip) next.add(step);
      else next.delete(step);
      return next;
    });
    setSeen((prev) => new Set(prev).add(step));
    setStep(steps[steps.indexOf(step) + 1]);
  };
  const finish = async () => {
    setSaving(true);
    const saved = await confirmSetup(choices());
    if (saved) setActiveRoute('home');
    else setSaving(false);
  };

  return (
    <section data-testid="setup" data-ref="GER-18" className="grid gap-x-14 gap-y-8 py-4 lg:grid-cols-[168px_minmax(0,1fr)]">
      <nav aria-label="Etapas" data-ref="GER-18.a" className="pt-2 lg:sticky lg:top-24 lg:self-start">
        <ol className="space-y-1">
          {steps.map((id, i) => (
            <li key={id}>
              <button
                type="button"
                aria-current={id === step ? 'step' : undefined}
                onClick={() => goTo(id)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left text-sm transition-colors hover:bg-[var(--bg-subtle)]',
                  id === step ? 'font-semibold' : 'text-[var(--text-secondary)]'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px]',
                    id === step ? 'bg-[var(--accent)] text-[var(--accent-text)]' : 'border border-[var(--border-default)]'
                  )}
                >
                  {seen.has(id) && !skipped.has(id) && id !== step ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                {NAMES[id]}
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          data-testid="setup-later"
          onClick={() => setSetupStatus(isReview ? 'DONE' : 'LATER')}
          className="mt-5 min-h-8 px-2 text-left text-[13px] text-[var(--text-secondary)] underline decoration-dotted underline-offset-4 hover:text-[var(--text-primary)]"
        >
          {isReview ? 'Sair sem gravar' : 'Fazer depois'}
        </button>
      </nav>

      <div className="min-w-0">
        {step === 'accounts' && (
          <AccountsStep cofrinhos={cofrinhos} answerOf={answerOf} isTaken={isTaken} onChange={(id, a) => setOwners((p) => ({ ...p, [id]: a }))} />
        )}
        {step === 'income' && (
          <IncomeStep
            incomes={data.incomes}
            tagOf={incomeTagOf}
            onChange={(key, tagId) => setIncomeTags((p) => ({ ...p, [key]: tagId }))}
            usual={usualIncome}
          />
        )}
        {step === 'spending' && (
          <SpendingStep
            data={data}
            groups={groups}
            off={off}
            picked={picked}
            bucketFor={bucketFor}
            onBucket={(tagId, bucketId) => setBucketOf((p) => ({ ...p, [tagId]: bucketId }))}
            onPick={(ids, tagId) => {
              setPicked((p) => ({ ...p, ...Object.fromEntries(ids.map((id) => [id, tagId])) }));
              setOff((p) => new Set([...p].filter((id) => !ids.includes(id))));
            }}
            onToggle={(ids, on) =>
              setOff((p) => {
                const next = new Set(p);
                ids.forEach((id) => (on ? next.delete(id) : next.add(id)));
                return next;
              })
            }
          />
        )}
        {step === 'recurrences' && (
          <RecurrencesStep
            list={data.recurrences}
            refused={refused}
            onToggle={(key, on) =>
              setRefused((p) => {
                const next = new Set(p);
                if (on) next.delete(key);
                else next.add(key);
                return next;
              })
            }
          />
        )}
        {step === 'limits' && (
          <LimitsStep
            mode={mode}
            canKeep={state.preferences.referenceMonthlyIncome > 0}
            onMode={(next) => {
              setMode(next);
              setLimitTexts({});
              setIncomeText(null);
            }}
            months={data.months}
            spent={spent}
            withoutBucket={round2(withoutBucket)}
            limits={limits}
            limitText={(id) => limitTexts[id] ?? toText(base[id] ?? 0)}
            onLimit={(id, text) => setLimitTexts((p) => ({ ...p, [id]: text }))}
            income={isIncomeValid ? income : 0}
            incomeText={incomeText ?? toText(income)}
            onIncome={setIncomeText}
          />
        )}
        {step === 'review' && <ReviewStep choices={choices()} skipped={skipped} data={data} onChange={goTo} />}

        <div className="mt-9 flex flex-wrap items-center gap-3">
          {step === 'review' ? (
            <Button variant="primary" loading={isSaving} data-testid="setup-confirm" onClick={() => void finish()}>
              Usar estas escolhas
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                disabled={!isStepValid}
                data-testid="setup-next"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={() => leave(false)}
              >
                Continuar
              </Button>
              <Button variant="ghost" data-testid="setup-skip" onClick={() => leave(true)}>
                Pular esta etapa
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
