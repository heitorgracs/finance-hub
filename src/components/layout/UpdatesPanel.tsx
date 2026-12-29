import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import {
  countNews,
  formatChangeValue,
  getNewsHeadline,
  getNewsSummary,
  getUpdateNews,
} from '../../domain/stories/updates';
import { getCofrinhosToReview } from '../../domain/cofrinhos';
import { todayIso } from '../../domain/localDate';
import type { SyncUpdate } from '../../domain/transactionHistory';
import type { Transaction } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR, formatWhenBR } from '../../utils/format';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { EASE_OUT_EXPO } from '../ui/MotionPrimitives';

const PANEL_WIDTH = 600;
const ROWS = 8;
const LINK = 'rounded-[4px] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]';

/** Older updates in one line each; the ones of a day that brought nothing share a line. */
function groupOlder(updates: SyncUpdate[]): SyncUpdate[][] {
  const groups: SyncUpdate[][] = [];
  for (const update of updates) {
    const last = groups.at(-1);
    const sameDay = last && formatWhenBR(last[0].createdAt).split(',')[0] === formatWhenBR(update.createdAt).split(',')[0];
    if (last && sameDay && countNews(update) === 0 && countNews(last[0]) === 0) last.push(update);
    else groups.push([update]);
  }
  return groups;
}

/** The arrow next to "Sincronizar", with the number of news, and the panel it opens. */
export function UpdatesPanel() {
  const { state, updates, markUpdatesSeen, navigateToTransactions, privacyMode: masked, activeRoute, setActiveRoute } = useFinance();
  const { bind, hide } = useHoverTip();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<string[]>([]);
  const [place, setPlace] = useState({ top: 0, left: 0, maxHeight: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const waiting = updates.filter((u) => !u.seen).reduce((sum, u) => sum + countNews(u), 0);

  const focused = useMemo(() => updates.filter((u) => focus.includes(u.id)), [updates, focus]);
  const news = useMemo(() => getUpdateNews(state, focused, todayIso()), [state, focused]);
  const older = useMemo(() => groupOlder(updates.filter((u) => !focus.includes(u.id))), [updates, focus]);

  const toggle = () => {
    hide();
    if (open) return setOpen(false);
    const unseen = updates.filter((u) => !u.seen && countNews(u) > 0);
    setFocus((unseen.length > 0 ? unseen : updates.slice(0, 1)).map((u) => u.id));
    markUpdatesSeen();
    setOpen(true);
  };

  useEffect(() => setOpen(false), [activeRoute]);
  // An update that ends with the panel open shows what it brought
  const newest = updates[0];
  useEffect(() => {
    if (!open || !newest || newest.seen) return;
    setFocus([newest.id]);
    markUpdatesSeen();
  }, [open, newest, markUpdatesSeen]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r) return;
      const top = r.bottom + 10;
      const right = document.documentElement.clientWidth - 12;
      setPlace({ top, left: Math.max(12, Math.min(r.right, right) - PANEL_WIDTH), maxHeight: window.innerHeight - top - 16 });
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const show = (label: string, list: Transaction[]) => {
    hide();
    setOpen(false);
    navigateToTransactions({ only: { label, ids: list.map((tx) => tx.id) }, includeInternal: true, includeHidden: true });
  };

  const row = (tx: Transaction, end: React.ReactNode) => (
    <li key={tx.id}>
      <button
        type="button"
        data-testid="update-row"
        onClick={() => show(tx.code ?? tx.description, [tx])}
        className="-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-[8px] px-2 py-1.5 text-left text-sm transition-colors hover:bg-[var(--bg-elevated)]"
      >
        {tx.code && (
          <span className="w-14 shrink-0 rounded-[6px] border border-[var(--border-default)] py-0.5 text-center text-xs tabular-nums text-[var(--text-secondary)]">
            {tx.code}
          </span>
        )}
        <span className="shrink-0 text-xs tabular-nums text-[var(--text-tertiary)]">{formatDateBR(tx.date)}</span>
        <span className="min-w-0 flex-1 truncate">{tx.description}</span>
        {end}
      </button>
    </li>
  );
  const amount = (tx: Transaction) => (
    <>
      <span className="max-w-[9rem] shrink-0 truncate text-xs text-[var(--text-tertiary)]">
        {state.tags.find((t) => t.id === tx.tagIds[0])?.name ?? 'Sem tag'}
      </span>
      <span className="shrink-0 font-medium tabular-nums">
        {masked
          ? formatBRL(0, { decimals: 2, masked })
          : formatBRL(tx.type === 'INCOME' ? tx.amount : -tx.amount, { decimals: 2, showSign: tx.type === 'INCOME' })}
      </span>
    </>
  );
  const section = (title: string, list: Transaction[]) =>
    list.length > 0 && (
      <section>
        <h3 className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
          {title}
          {list.length > ROWS && (
            <button type="button" className={LINK} onClick={() => show(title, list)}>
              ver os {list.length}
            </button>
          )}
        </h3>
        <ul>{list.slice(0, ROWS).map((tx) => row(tx, amount(tx)))}</ul>
      </section>
    );

  /** Counted above, but with nothing to add to the sums: one line is enough. */
  const collapsed = (title: string, list: Transaction[]) =>
    list.length > 0 && (
      <h3 className="flex justify-between text-xs text-[var(--text-secondary)]">
        {title}
        <button type="button" className={LINK} onClick={() => show(title, list)}>
          {list.length === 1 ? 'ver' : `ver os ${list.length}`}
        </button>
      </h3>
    );

  const figures = [
    { n: news.incoming.length, label: news.incoming.length === 1 ? 'entrada' : 'entradas', note: formatBRL(news.incomingSum, { decimals: 2, masked }), color: 'var(--semantic-income)' },
    { n: news.outgoing.length, label: news.outgoing.length === 1 ? 'saída' : 'saídas', note: formatBRL(news.outgoingSum, { decimals: 2, masked }), color: 'var(--semantic-expense)' },
    { n: news.future.length, label: 'com data futura', note: 'fora das somas', color: 'var(--flow-other)' },
    { n: news.own.length, label: 'entre suas contas', note: 'fora das somas', color: 'var(--flow-other)' },
    { n: news.changed.length, label: news.changed.length === 1 ? 'mudou no banco' : 'mudaram no banco', note: 'antes e depois', color: 'var(--text-primary)' },
  ].filter((f) => f.n > 0);
  const warnings = [...new Set(focused.flatMap((u) => u.warnings))];

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-ref="GER-04.e"
        data-testid="updates-btn"
        aria-expanded={open}
        aria-label={waiting > 0 ? `O que entrou nas atualizações: ${waiting} para ver` : 'O que entrou nas atualizações'}
        onClick={toggle}
        className={cn(
          'mr-1 inline-flex h-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors',
          waiting > 0
            ? 'min-w-6 bg-[var(--accent)] px-1.5 text-[var(--accent-text)]'
            : 'w-6 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
        )}
        {...bind(
          <TipContent
            title={waiting === 0 ? 'Atualizações' : waiting === 1 ? '1 novidade' : `${waiting} novidades`}
            action="Clique para ver o que entrou em cada uma."
          />
        )}
      >
        {waiting > 0 ? waiting : <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panel}
              data-ref="GER-13"
              data-testid="updates-panel"
              role="dialog"
              aria-label="Atualizações"
              initial={reduced ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT_EXPO }}
              style={{ position: 'fixed', width: PANEL_WIDTH, ...place }}
              className="z-40 space-y-5 overflow-y-auto rounded-[18px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-[var(--text-primary)] shadow-[var(--shadow-popover)]"
            >
              <header className="flex items-baseline justify-between gap-4">
                <h2 className="text-xl tracking-tight">
                  {updates.length === 0 ? 'Nenhuma atualização registrada' : getNewsHeadline(news)}
                </h2>
                <span className="shrink-0 text-xs tabular-nums text-[var(--text-tertiary)]">
                  {focused.length === 1 ? formatWhenBR(focused[0].createdAt) : focused.length > 1 && `${focused.length} atualizações`}
                </span>
              </header>
              {updates.length === 0 && (
                <p className="text-sm text-[var(--text-secondary)]">Sincronize para começar o registro.</p>
              )}
              {focused.length === 1 && focused[0].label && (
                <p className="text-sm text-[var(--text-secondary)]">{focused[0].label}</p>
              )}
              {warnings.map((text) => (
                <p key={text} className="text-sm text-[var(--semantic-warning)]">{text}</p>
              ))}
              {warnings.length > 0 && getCofrinhosToReview(state).length > 0 && (
                <button
                  type="button"
                  data-ref="GER-13.d"
                  onClick={() => {
                    setOpen(false);
                    setActiveRoute('yields');
                  }}
                  className="block text-sm underline underline-offset-4"
                >
                  Conferir cofrinhos
                </button>
              )}
              {figures.length > 0 && (
                <div data-ref="GER-13.a" className="flex gap-9">
                  {figures.map((f) => (
                    <div key={f.label}>
                      <p className="text-2xl font-normal tabular-nums">{f.n}</p>
                      <p className="w-fit border-b-2 pb-1 text-xs" style={{ borderColor: f.color }}>{f.label}</p>
                      <p className="mt-1.5 text-xs tabular-nums text-[var(--text-tertiary)]">{f.note}</p>
                    </div>
                  ))}
                </div>
              )}
              {(news.arrived > 0 || news.changed.length > 0) && (
                <div data-ref="GER-13.b" className="space-y-4">
                  {section('Entradas', news.incoming)}
                  {section('Saídas', news.outgoing)}
                  {collapsed('Com data futura', news.future)}
                  {collapsed('Entre suas contas', news.own)}
                  {news.changed.length > 0 && (
                    <section>
                      <h3 className="mb-1 text-xs text-[var(--text-secondary)]">Mudou no banco</h3>
                      <ul>
                        {news.changed.map(({ tx, changes }) =>
                          row(
                            tx,
                            <span className="max-w-[16rem] shrink-0 truncate text-xs tabular-nums text-[var(--text-secondary)]">
                              {changes
                                .map((c) => `${formatChangeValue(c, c.from, masked)} → ${formatChangeValue(c, c.to, masked)}`)
                                .join(', ')}
                            </span>
                          )
                        )}
                      </ul>
                    </section>
                  )}
                  {news.gone > 0 && (
                    <p className="text-xs text-[var(--text-tertiary)]">
                      {news.gone === 1 ? '1 foi excluído depois.' : `${news.gone} foram excluídos depois.`}
                    </p>
                  )}
                </div>
              )}
              {older.length > 0 && (
                <ul data-ref="GER-13.c" className="border-t border-[var(--border-subtle)] text-xs">
                  {older.map((group) => {
                    const [first] = group;
                    const text = group.length > 1 ? `${group.length} atualizações, nada novo` : getNewsSummary(first);
                    const when = formatWhenBR(first.createdAt);
                    const line = (
                      <>
                        <span className="tabular-nums">{group.length > 1 ? when.split(',')[0] : when}</span>
                        <span className="text-[var(--text-tertiary)]">{text}</span>
                      </>
                    );
                    const canOpen = group.length === 1 && (countNews(first) > 0 || first.warnings.length > 0);
                    return (
                      <li key={first.id} className="border-b border-[var(--border-subtle)] last:border-0">
                        {canOpen ? (
                          <button
                            type="button"
                            data-testid="older-update"
                            onClick={() => {
                              setFocus([first.id]);
                              panel.current?.scrollTo({ top: 0 });
                            }}
                            className="flex w-full justify-between gap-4 py-2.5 text-left hover:underline"
                          >
                            {line}
                          </button>
                        ) : (
                          <div className="flex justify-between gap-4 py-2.5">{line}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
