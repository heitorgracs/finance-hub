import React, { useEffect, useMemo, useState } from 'react';
import { GoalEffect } from '../components/goals/GoalEffect';
import { Button } from '../components/ui/DataTableControls';
import { TipContent, useHoverTip } from '../components/ui/HoverTip';
import { PageHeader } from '../components/ui/PageHeader';
import { AmountPicker, onlyOnce, QuickPicks } from '../components/ui/AmountPicker';
import { adjustRoom } from '../domain/goals';
import { getHabitsView, type OddPurchase, type Place } from '../domain/habits';
import { todayIso } from '../domain/localDate';
import { getMonthName } from '../domain/narrative';
import { getFrequency, getHabitDetail, getHabitHeadline, getOddText, getStreakText, getTopDays } from '../domain/stories/habits';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatMonthShort } from '../utils/format';

const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const SHOWN = 7;
const PLACES = 5;

function Spark({ values, on }: { values: number[]; on: boolean }) {
  if (values.length < 2) return <span />;
  const top = Math.max(...values, 1);
  const points = values.map((v, i) => `${((i / (values.length - 1)) * 116 + 2).toFixed(1)},${(26 - (v / top) * 22).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 120 30" className="h-[30px] w-full" aria-hidden="true">
      <polyline points={points} fill="none" stroke={on ? 'var(--semantic-expense)' : 'var(--text-tertiary)'} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const Head = (props: Omit<React.ComponentProps<typeof PageHeader>, 'code' | 'title'>) => <PageHeader code="HAB" title="Hábitos" {...props} />;

/** Where the day to day goes out of habit: the days, the places, and what a few times less would do. */
export function HabitsPage() {
  const { state, privacyMode: masked, navigateToTransactions, setActiveRoute, habitPlace, clearHabitPlace } = useFinance();
  const { bind } = useHoverTip();
  const today = todayIso();
  const money = (v: number) => formatBRL(v, { masked, decimals: 0 });
  const view = useMemo(() => getHabitsView(state, today), [state, today]);
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const [all, setAll] = useState(false);
  const [allPlaces, setAllPlaces] = useState(false);
  const [tried, setTried] = useState<Record<string, number>>({});
  const { habits } = view;

  // Coming from a transaction: opens on the habit of that place
  useEffect(() => {
    if (!habitPlace) return;
    const found = habits.find((h) => h.places.some((p) => p.key === habitPlace));
    if (found) {
      setChosen(found.tagId);
      setAllPlaces(found.places.findIndex((p) => p.key === habitPlace) >= PLACES);
    }
    clearHabitPlace();
  }, [habitPlace, habits, clearHabitPlace]);

  const known = habits.filter((h) => h.tagId !== null && h.perMonth > 0);
  const habit = habits.find((h) => h.tagId === chosen) ?? known[0] ?? habits[0];
  const limits = Object.fromEntries(view.room.habits.flatMap((h) => (h.tagId !== null ? [[h.tagId, tried[h.tagId] ?? h.limit]] : [])));
  const trying = useMemo(() => adjustRoom(view.room, { limits }), [view, tried]);

  if (!habit) {
    return (
      <div className="space-y-6">
        <Head headline={'Os hábitos aparecem\ndepois de um mês completo.'} detail="O app lê onde, quando e quantas vezes você compra. Nada precisa ser digitado." />
        <Button data-ref="HAB-09" onClick={() => setActiveRoute('transactions')}>Ver os lançamentos</Button>
      </div>
    );
  }

  const list = all ? habits : habits.slice(0, SHOWN);
  const top = Math.max(...habit.weekdays, 0.01);
  const strong = getTopDays(habit.weekdays)?.days ?? [];
  const now = habit.tagId === null ? habit.limit : (limits[habit.tagId] ?? habit.limit);
  const count = Math.max(1, Math.round(habit.perMonth));
  const timesNow = habit.ticket > 0 ? Math.round(now / habit.ticket) : 0;
  const setTimes = (v: number) => setTried((prev) => ({ ...prev, [habit.tagId!]: v === count ? habit.average : Math.round(v * habit.ticket) }));
  const places = allPlaces ? habit.places : habit.places.slice(0, PLACES);
  const openPlace = (p: Place) => navigateToTransactions({ only: { label: p.name, ids: p.visits.map((v) => v.id) } });

  return (
    <div>
      <Head headline={getHabitHeadline(habit, money)} detail={getHabitDetail(habit, money)} />
      <div className="mt-6 grid grid-cols-[minmax(260px,2fr)_minmax(0,5fr)] gap-x-14">
        <section data-ref="HAB-03" aria-label="Gastos por assunto">
          <ul className="border-b border-[var(--border-subtle)]">
            {list.map((h) => {
              const on = h === habit;
              return (
                <li key={h.tagId ?? 'none'} className="border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    data-testid="habit-row"
                    aria-pressed={on}
                    onClick={() => setChosen(h.tagId)}
                    className={cn('grid min-h-[46px] w-full grid-cols-[minmax(0,1fr)_84px_84px] items-center gap-3 text-left transition-colors', on ? 'font-semibold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')}
                    {...bind(<TipContent masked={masked} title={h.name} rows={h.months.slice(-6).map((m) => ({ label: formatMonthShort(m.month), amount: m.amount }))} />)}
                  >
                    <span className="truncate">{h.name}</span>
                    <Spark values={h.months.map((m) => m.amount)} on={on} />
                    <span className="text-right tabular-nums">{money(h.average)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex justify-between gap-4 text-[13px] text-[var(--text-secondary)]">
            <span>média dos últimos 3 meses</span>
            {habits.length > SHOWN && (
              <button type="button" className="underline underline-offset-4 hover:text-[var(--text-primary)]" onClick={() => setAll(!all)}>{all ? 'Ver menos' : `Ver mais ${habits.length - SHOWN}`}</button>
            )}
          </div>
        </section>

        <div className="min-w-0">
          <section data-ref="HAB-04" aria-label={`Dias da semana de ${habit.name}`}>
            <ul className="flex gap-3">
              {WEEK.map((day) => {
                const share = habit.weekdays[day];
                const on = strong.includes(day);
                return (
                  <li key={day} className="flex min-w-0 flex-1 flex-col items-center text-[13px]">
                    <span className="flex h-[170px] w-full flex-col items-center justify-end">
                      <span className={cn('mb-1.5 tabular-nums', on ? 'font-semibold' : 'text-[var(--text-secondary)]')}>{Math.round(share * 100)}%</span>
                      <span className="fh-grow w-full rounded-t-[4px]" style={{ height: Math.max(2, (share / top) * 140), background: on ? 'var(--semantic-expense)' : 'var(--bg-elevated)' }} />
                    </span>
                    <span className="mt-2 text-[var(--text-secondary)]">{DAYS[day]}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          {habit.places.length > 0 && (
            <section data-ref="HAB-05" className="mt-6">
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="text-lg font-medium">Lugares</h2>
                <span className="text-[13px] text-[var(--text-secondary)]">a barra é quantos meses seguidos, até 12</span>
              </div>
              <ul className="border-b border-[var(--border-subtle)]">
                {places.map((p) => (
                  <li key={p.key} className="border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      data-testid="habit-place"
                      onClick={() => openPlace(p)}
                      className="grid min-h-[42px] w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_84px] items-center gap-5 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                      {...bind(
                        <TipContent
                          masked={masked}
                          title={p.name}
                          facts={[getStreakText(p.streak)]}
                          rows={p.visits.slice(0, 4).map((v) => ({ date: formatDateBR(v.date), label: 'Compra', amount: v.amount }))}
                          action="Clique para ver todas."
                        />
                      )}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="truncate text-[13px] text-[var(--text-secondary)]">{getFrequency(p)}</span>
                      <span className="flex items-center gap-2 text-[13px] tabular-nums text-[var(--text-secondary)]">
                        <span className="h-2 rounded-[3px] bg-[var(--text-secondary)]" style={{ width: `${(Math.min(12, p.streak) / 12) * 80}%` }} />
                        {Math.min(12, p.streak)}
                      </span>
                      <span className="text-right font-medium tabular-nums">{money(p.ticket)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {habit.places.length > PLACES && (
                <button type="button" className="mt-3 text-[13px] text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]" onClick={() => setAllPlaces(!allPlaces)}>
                  {allPlaces ? 'Ver menos' : `Ver mais ${habit.places.length - PLACES}`}
                </button>
              )}
            </section>
          )}

          {habit.tagId !== null && habit.perMonth >= 1 && habit.ticket > 0 && (
            <section data-ref="HAB-06" className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3" data-testid="habit-times">
              <h2 className="text-lg font-medium">Vezes por mês</h2>
              <AmountPicker key={habit.tagId} label={`Compras por mês em ${habit.name}`} prefix="" value={timesNow} max={999} step={1} onChange={setTimes} fieldClassName="text-2xl" />
              <QuickPicks
                label={`Compras por mês em ${habit.name}, valores prontos`}
                value={timesNow}
                onChange={setTimes}
                picks={onlyOnce([{ value: count, label: 'como hoje' }, { value: Math.round(count / 2), label: 'metade' }, { value: 0, label: 'nenhuma' }])}
              />
              <span className="ml-auto text-right text-[15px] tabular-nums text-[var(--text-secondary)]"><b className="font-semibold text-[var(--text-primary)]">{money(now)}</b> por mês</span>
            </section>
          )}
        </div>
      </div>

      {view.odd.length > 0 && <Odd list={view.odd} month={today.slice(0, 7)} />}
      {Object.keys(tried).length > 0 && <GoalEffect data-ref="HAB-07" trying={trying} onDone={() => setTried({})} />}
    </div>
  );
}

/** What this month had that is not usual: the band is the custom, the mark is now. */
function Odd({ list, month }: { list: OddPurchase[]; month: string }) {
  const { privacyMode: masked, navigateToTransactions } = useFinance();
  const top = Math.max(...list.map((o) => o.amount)) * 1.04;
  const at = (v: number) => `${(v / top) * 100}%`;
  return (
    <section data-ref="HAB-08" data-testid="habit-odd" className="mt-6">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-lg font-medium">Fora do costume em {getMonthName(month)}</h2>
        <span className="text-[13px] text-[var(--text-secondary)]">a faixa é o costume; o traço é agora</span>
      </div>
      <ul data-ledger className="border-b border-[var(--border-subtle)]">
        {list.map((o) => (
          <li key={o.id} className="border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => navigateToTransactions({ only: { label: o.name, ids: [o.id] } })}
              className="grid min-h-[42px] w-full grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_190px_110px] items-center gap-6 text-left transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <span className="truncate">{o.name}</span>
              <span aria-hidden className="relative h-5">
                <span className="absolute inset-x-0 top-[9px] h-0.5 bg-[var(--border-subtle)]" />
                {o.usual && <span className="absolute top-[6px] h-2 rounded-[2px] bg-[var(--text-tertiary)]" style={{ left: at(o.usual.low), width: `max(6px, ${at(o.usual.high - o.usual.low)})` }} />}
                <span className="absolute top-0 h-5 w-1 rounded-full bg-[var(--semantic-expense)]" style={{ left: at(o.amount) }} />
              </span>
              <span className="text-[15px] text-[var(--text-secondary)]">{getOddText(o)}</span>
              <span className="text-right font-medium tabular-nums">{formatBRL(o.amount, { decimals: 2, masked })}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
