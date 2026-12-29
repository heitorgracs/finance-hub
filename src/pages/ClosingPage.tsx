import React, { useMemo, useState } from 'react';
import { PathChart } from '../components/path/PathChart';
import { Button } from '../components/ui/DataTableControls';
import { SegmentedControl } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';
import { hatch } from '../components/ui/hatch';
import { getClosing, getClosingMonths, repeatAgreement } from '../domain/closing';
import { countMonths, getGoalPast, getGoalTitle, getPath, withAgreement } from '../domain/goals';
import { todayIso } from '../domain/localDate';
import { getMonthName } from '../domain/narrative';
import { getClosingDetail, getClosingHeadline } from '../domain/stories/closing';
import { useFinance } from '../store/FinanceContext';
import { formatBRL, formatMonthShort, shiftMonth } from '../utils/format';

/** What was agreed for a month beside what the bank shows, and what it did to the date. */
const Head = (props: Omit<React.ComponentProps<typeof PageHeader>, 'code' | 'title'>) => <PageHeader code="FEC" title="Combinado do mês" {...props} />;

export function ClosingPage() {
  const { state, privacyMode: masked, savePath, setActiveRoute, navigateToTransactions } = useFinance();
  const today = todayIso();
  const now = today.slice(0, 7);
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const months = useMemo(() => getClosingMonths(state, today), [state, today]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const month = chosen && months.includes(chosen) ? chosen : months[0];
  const closing = useMemo(() => (month ? getClosing(state, month, today) : null), [state, month, today]);
  const main = closing?.goals[0];
  const past = useMemo(() => (main ? getGoalPast(state, main.plan, 6, today) : []), [state, main, today]);

  if (!closing) {
    const next = getPath(state).agreements.find((a) => a.month > now);
    return (
      <div>
        <Head
          headline={next ? `O combinado começa\nem ${getMonthName(next.month)}.` : 'Nada foi combinado ainda.'}
          detail={next ? 'Quando o mês começar, esta tela compara o que você escolheu com o que o banco mostra.' : 'Em Destinos ou Hábitos, mude um gasto e leve para o próximo mês. Depois o app confere aqui.'}
          aside={<Button variant="primary" onClick={() => setActiveRoute('path')}>Ir para Destinos</Button>}
        />
      </div>
    );
  }

  const top = Math.max(1, ...closing.limits.flatMap((l) => [l.was, l.limit, l.spent])) * 1.05;
  const at = (v: number) => `${(v / top) * 100}%`;
  const next = shiftMonth(month, 1);
  const kept = getPath(state).agreements.find((a) => a.month >= [next, now].sort().at(-1)!);
  const repeat = async () => {
    setSaving(true);
    const agreement = repeatAgreement(state, closing.agreement, today);
    await savePath(withAgreement(getPath(state), agreement), `Combinado para ${getMonthName(agreement.month)}`);
    setSaving(false);
  };
  const target = [next, now].sort().at(-1)!;

  return (
    <div>
      <Head
        headline={getClosingHeadline(closing)}
        detail={getClosingDetail(closing, money)}
        tools={months.length > 1 && <SegmentedControl data-ref="FEC-03" layoutId="closing-month" size="sm" value={month} onChange={setChosen} options={months.slice(0, 6).map((m) => ({ value: m, label: formatMonthShort(m) }))} />}
      />
      {main && (
        <section data-ref="FEC-04" className="mt-5" aria-label={`O caminho de ${getGoalTitle(main.plan.goal)}`}>
          <PathChart plan={main.plan} past={past} events={[]} monthCost={null} before={main.before && main.before > now ? countMonths(now, main.before) : null} old={main.before} now={now} />
        </section>
      )}

      {closing.limits.length > 0 && (
        <section data-ref="FEC-05" className="mt-6" data-ledger>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-lg font-medium">Combinado e feito</h2>
            <span className="text-[13px] text-[var(--text-secondary)]">o traço é o combinado; o riscado, o que deixou de sair</span>
          </div>
          <ul className="border-b border-[var(--border-subtle)]">
            {closing.limits.map((l) => (
              <li key={l.tagId} className="border-t border-[var(--border-subtle)]">
                <button type="button" data-testid="closing-limit" onClick={() => navigateToTransactions({ month, tagId: l.tagId })} className="grid min-h-[46px] w-full grid-cols-[230px_minmax(0,1fr)_230px] items-center gap-6 text-left transition-colors hover:bg-[var(--bg-subtle)]">
                  <span className="truncate">{l.name}</span>
                  <span aria-hidden className="relative h-[18px] rounded-[3px] bg-[var(--bg-subtle)]">
                    <span className="absolute inset-y-0 left-0 rounded-[3px] bg-[var(--semantic-expense)]" style={{ width: at(l.spent) }} />
                    {l.was > l.spent && closing.isOver && <span className="absolute inset-y-0" style={{ left: at(l.spent), width: at(l.was - l.spent), background: hatch('var(--semantic-expense)') }} />}
                    <span className="absolute -inset-y-1.5 w-[3px] bg-[var(--text-primary)]" style={{ left: at(l.limit) }} />
                  </span>
                  <span className="text-right tabular-nums"><b className="font-semibold">{money(l.spent)}</b> <span className="text-[13px] text-[var(--text-secondary)]">de {money(l.limit)}, era {money(l.was)}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {closing.goals.some((g) => g.agreed >= 1 && g.plan.goal.kind !== 'DEBT') && (
        <section data-ref="FEC-06" className="mt-6" data-ledger>
          <h2 className="mb-2 text-lg font-medium">Guardado para cada destino</h2>
          <ul className="border-b border-[var(--border-subtle)]">
            {closing.goals.filter((g) => g.agreed >= 1 && g.plan.goal.kind !== 'DEBT').map((g) => {
              const most = Math.max(1, g.agreed, g.saved) * 1.05;
              return (
                <li key={g.plan.goal.id} className="grid min-h-[46px] grid-cols-[230px_minmax(0,1fr)_230px] items-center gap-6 border-t border-[var(--border-subtle)]">
                  <span className="truncate">{getGoalTitle(g.plan.goal)}</span>
                  {g.plan.goal.cofrinhos.length > 0 ? (
                    <>
                      <span aria-hidden className="relative h-[18px] rounded-[3px] bg-[var(--bg-subtle)]">
                        <span className="absolute inset-y-0 left-0 rounded-[3px] bg-[var(--semantic-save)]" style={{ width: `${(Math.max(0, g.saved) / most) * 100}%` }} />
                        <span className="absolute -inset-y-1.5 w-[3px] bg-[var(--text-primary)]" style={{ left: `${(g.agreed / most) * 100}%` }} />
                      </span>
                      <span className="text-right tabular-nums"><b className="font-semibold">{money(g.saved)}</b> <span className="text-[13px] text-[var(--text-secondary)]">de {money(g.agreed)}</span></span>
                    </>
                  ) : (
                    <button type="button" className="col-span-2 text-left text-[15px] text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]" onClick={() => setActiveRoute('path')}>Escolha um cofrinho para o app conferir</button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {closing.cuts.length > 0 && (
        <section data-ref="FEC-07" className="mt-6" data-ledger>
          <h2 className="mb-2 text-lg font-medium">Contas que iam parar</h2>
          <ul className="border-b border-[var(--border-subtle)]">
            {closing.cuts.map((c) => (
              <li key={c.id} className="grid min-h-[42px] grid-cols-[minmax(0,1fr)_auto_110px] items-center gap-6 border-t border-[var(--border-subtle)]">
                <span className="truncate">{c.name}</span>
                <span className={c.stillPaid ? 'text-[15px] text-[var(--semantic-warning)]' : 'text-[15px] text-[var(--text-secondary)]'}>{c.stillPaid ? 'ainda foi cobrada' : closing.isOver ? 'não foi cobrada' : 'sem cobrança até hoje'}</span>
                <span className="text-right font-medium tabular-nums">{money(c.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div data-ref="FEC-08" className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-5">
        <p className="text-lg text-[var(--text-secondary)]">{kept ? `${getMonthName(kept.month)[0].toUpperCase()}${getMonthName(kept.month).slice(1)} já tem um combinado.` : `O que vale para ${getMonthName(target)}?`}</p>
        <div className="flex gap-3">
          <Button onClick={() => setActiveRoute('path')}>Mudar</Button>
          {!kept && <Button variant="primary" loading={isSaving} data-testid="closing-repeat" onClick={() => void repeat()}>Manter em {getMonthName(target)}</Button>}
        </div>
      </div>
    </div>
  );
}
