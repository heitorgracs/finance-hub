import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { getTagsFor } from '../../domain/classification';
import { round2 } from '../../domain/calculations';
import type { SetupData } from '../../domain/setup';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { Checkbox } from '../ui/Checkbox';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { InlineSelect } from '../ui/InlineSelect';
import { AnimatedCurrency } from '../ui/MotionPrimitives';
import { Headline, Lead } from '../ui/PageHeader';
import { LIST } from './AccountsStep';

export interface TagGroup {
  tagId: string;
  /** What the bank called them. */
  labels: string[];
  ids: string[];
}

const FIRST_PURCHASES = 6;
const FIRST_NAMES = 8;
const count = (n: number) => (n === 1 ? '1 gasto' : `${n} gastos`);

export function MoreButton({ count: n, open, onClick }: { count: number; open: boolean; onClick: () => void }) {
  if (n <= 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-9 text-[13px] text-[var(--text-secondary)] underline decoration-dotted underline-offset-4 hover:text-[var(--text-primary)]"
    >
      {open ? 'Mostrar menos' : n === 1 ? 'Ver mais 1' : `Ver mais ${n}`}
    </button>
  );
}

export function SpendingStep({
  data,
  groups,
  off,
  picked,
  bucketFor,
  onBucket,
  onPick,
  onToggle,
}: {
  data: SetupData;
  groups: TagGroup[];
  off: ReadonlySet<string>;
  picked: Record<string, string>;
  bucketFor: (tagId: string) => string;
  onBucket: (tagId: string, bucketId: string) => void;
  onPick: (ids: string[], tagId: string) => void;
  onToggle: (ids: string[], on: boolean) => void;
}) {
  const { state, privacyMode: masked } = useFinance();
  const { bind } = useHoverTip();
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const tags = new Map(state.tags.map((t) => [t.id, t]));
  const byId = useMemo(() => new Map(state.transactions.map((t) => [t.id, t])), [state.transactions]);
  const tagOptions = getTagsFor(state.tags, 'EXPENSE').map((t) => ({ value: t.id, label: t.name, color: t.color }));
  const bucketOptions = [
    { value: '', label: 'Sem meta', muted: true },
    ...state.buckets.map((b) => ({ value: b.id, label: b.name, color: b.color })),
  ];
  const sum = (ids: string[]) => round2(ids.reduce((total, id) => total + (data.spending.get(id)?.amount ?? 0), 0));

  const isPaid = (id: string) => data.spending.has(id);
  /** An installment brings the ones still to come. */
  const withComing = (id: string, group: TagGroup) => {
    const tx = byId.get(id);
    if (!tx?.installment) return [id];
    return [id, ...group.ids.filter((other) => !isPaid(other) && byId.get(other)?.description === tx.description)];
  };

  // The bar also holds what was classified before
  const parts = new Map<string, number>();
  for (const { tagId, amount } of data.spending.values()) if (tagId) parts.set(tagId, (parts.get(tagId) ?? 0) + amount);
  for (const g of groups) parts.set(g.tagId, (parts.get(g.tagId) ?? 0) + sum(g.ids.filter((id) => !off.has(id))));
  const total = sum([...data.spending.keys()]);
  const known = round2([...parts.values()].reduce((a, b) => a + b, 0));

  return (
    <div data-ref="GER-18.d">
      <Headline as="h1" className="max-w-[26ch]">
        {known > 0 ? (
          <>
            Já sabemos para onde foram <AnimatedCurrency value={known} masked={masked} className="whitespace-nowrap font-normal" />.
          </>
        ) : (
          'O banco não disse para onde foi o dinheiro.'
        )}
      </Headline>
      <Lead className="mt-3">
        De {formatBRL(total, { masked })} em gastos. {groups.length > 0 && 'Clique em uma tag para ver o que entra nela.'}
      </Lead>

      <div className="mt-6 flex h-3.5 gap-[2px] overflow-hidden rounded-[4px] bg-[var(--bg-elevated)]">
        {[...parts]
          .filter(([, value]) => value > 0)
          .sort((a, b) => b[1] - a[1])
          .map(([tagId, value]) => (
            <span
              key={tagId}
              className="block h-full transition-[width] duration-700"
              style={{ width: `${(value / total) * 100}%`, background: tags.get(tagId)?.color }}
              {...bind(<TipContent masked={masked} title={tags.get(tagId)?.name ?? ''} amount={round2(value)} />)}
            />
          ))}
      </div>

      {groups.length > 0 && (
        <ul className={`mt-6 ${LIST}`}>
          {groups.map((g) => {
            const on = g.ids.filter((id) => !off.has(id));
            const paid = g.ids.filter(isPaid).sort((a, b) => byId.get(b)!.date.localeCompare(byId.get(a)!.date));
            const coming = on.filter((id) => !isPaid(id)).length;
            const tag = tags.get(g.tagId);
            const isOpen = open === g.tagId;
            return (
              <li key={g.tagId} data-testid="setup-tag">
                <div className="flex items-center gap-4 py-2.5">
                  <Checkbox
                    checked={on.length === g.ids.length}
                    indeterminate={on.length > 0 && on.length < g.ids.length}
                    ariaLabel={`Usar ${tag?.name}`}
                    onChange={() => onToggle(g.ids, on.length < g.ids.length)}
                  />
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : g.tagId)}
                    className="flex min-h-9 min-w-0 flex-1 items-center gap-3 rounded-[6px] text-left"
                  >
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: tag?.color }} />
                    <span className="shrink-0 font-medium">{tag?.name}</span>
                    <span className="truncate text-[13px] text-[var(--text-secondary)]">
                      {[
                        count(on.filter(isPaid).length),
                        ...(coming > 0 ? [coming === 1 ? '1 parcela futura' : `${coming} parcelas futuras`] : []),
                        ...[...new Set(g.labels)].slice(0, 2),
                      ].join(' · ')}
                    </span>
                    <ChevronDown
                      aria-hidden
                      className={cn('h-4 w-4 shrink-0 text-[var(--text-tertiary)] transition-transform', isOpen && 'rotate-180')}
                    />
                  </button>
                  <InlineSelect
                    value={bucketFor(g.tagId)}
                    options={bucketOptions}
                    onChange={(id) => onBucket(g.tagId, id)}
                    ariaLabel={`Meta de ${tag?.name}`}
                    className="w-[160px]"
                  />
                  <span className="w-28 text-right font-medium tabular-nums">{formatBRL(sum(on), { masked })}</span>
                </div>
                <Purchases
                  open={isOpen}
                  ids={paid}
                  render={(id) => {
                    const tx = byId.get(id);
                    if (!tx) return null;
                    return (
                      <li key={id} className={cn('flex items-center gap-4 py-1.5 text-sm transition-opacity', off.has(id) && 'opacity-50')}>
                        <Checkbox checked={!off.has(id)} ariaLabel={`Usar em ${tx.description}`} onChange={() => onToggle(withComing(id, g), off.has(id))} />
                        <span className="w-16 shrink-0 text-[13px] text-[var(--text-secondary)]">{formatDateBR(tx.date)}</span>
                        <span className="min-w-0 flex-1 truncate">{tx.bankPayee ?? tx.description}</span>
                        <InlineSelect
                          value={g.tagId}
                          options={tagOptions}
                          onChange={(tagId) => onPick(withComing(id, g), tagId)}
                          ariaLabel={`Tag de ${tx.description}`}
                          className="w-[160px]"
                        />
                        <span className="w-28 text-right tabular-nums">{formatBRL(data.spending.get(id)?.amount ?? tx.amount, { masked })}</span>
                      </li>
                    );
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}

      {data.unknown.length > 0 && (
        <div data-ref="GER-18.e" className="mt-10">
          <h2 className="text-lg font-medium">O que foram estes?</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            O banco não disse. Uma resposta vale para todos os pagamentos ao mesmo nome, também os próximos.
          </p>
          <ul className={`mt-4 ${LIST}`}>
            {(showAll ? data.unknown : data.unknown.slice(0, FIRST_NAMES)).map((g) => (
              <li key={g.key} data-testid="setup-unknown" className="flex items-center gap-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{g.name}</span>
                  <span className="text-[13px] text-[var(--text-secondary)]">
                    {g.ids.length === 1 ? formatDateBR(g.lastDate) : `${g.ids.length} pagamentos, o último em ${formatDateBR(g.lastDate)}`}
                  </span>
                </span>
                <InlineSelect
                  value={picked[g.ids[0]] ?? ''}
                  options={[{ value: '', label: 'Não sei agora', muted: true }, ...tagOptions]}
                  onChange={(tagId) => onPick(g.ids, tagId)}
                  ariaLabel={`Tag de ${g.name}`}
                  className="w-[170px]"
                />
                <span className="w-28 text-right text-sm font-medium tabular-nums">{formatBRL(g.total, { masked })}</span>
              </li>
            ))}
          </ul>
          <MoreButton count={data.unknown.length - FIRST_NAMES} open={showAll} onClick={() => setShowAll((v) => !v)} />
        </div>
      )}
    </div>
  );
}

function Purchases({
  open,
  ids: all,
  render,
}: {
  open: boolean;
  ids: string[];
  render: (id: string) => React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const [showAll, setShowAll] = useState(false);
  const ids = showAll ? all : all.slice(0, FIRST_PURCHASES);
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={reduced ? false : { height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={reduced ? undefined : { height: 0, opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="overflow-hidden pl-8"
        >
          <ul>{ids.map(render)}</ul>
          <div className="pb-3">
            <MoreButton count={all.length - FIRST_PURCHASES} open={showAll} onClick={() => setShowAll((v) => !v)} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
