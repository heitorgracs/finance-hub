import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, ChevronRight, Pencil } from 'lucide-react';
import { getPayeeIds, getDayGroups, moveToTag, type DayGroup, type DayPayee } from '../../domain/setupDay';
import { getSetupTags, getTagBucket, getTagGroups } from '../../domain/setupAnswers';
import type { SetupTransfer } from '../../domain/setupTransfers';
import { formatDateBR } from '../../utils/format';
import { InlineSelect } from '../ui/InlineSelect';
import { Amount, EXPENSE, Label, QUIET, SplitFigure } from './bands';
import { OwnTransfers } from './OwnTransfers';
import { StepTitle, useMoney, type StepProps } from './parts';
import { TagPicker, type TagPick } from './TagPicker';

/** Title, lead, the line under the figure and the footer of the step. */
const AROUND = 410;
const UNTAGGED = 'var(--flow-other)';
const NEW_TAG_COLOR = '#94A3B8';
const idOf = (g: DayGroup) => g.tagId ?? '';
const count = (n: number) => (n === 1 ? '1 compra' : `${n} compras`);
const sayPayees = ({ payees }: DayGroup) =>
  payees.slice(0, 2).map((p) => p.name).join(', ') + (payees.length > 2 ? ` e mais ${payees.length - 2}` : '');

type DayProps = Omit<StepProps, 'goTo'>;

/** What the bills leave splits into tags, and each tag opens into who was paid. */
export function DayFigure({ state, data, answers, change, month, preview, transfers }: DayProps) {
  const money = useMoney();
  const { groups, isPartial } = useMemo(() => getDayGroups(month), [month]);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<DayPayee | null>(null);
  const [isTransfersOpen, setTransfersOpen] = useState(false);
  const group = groups.find((g) => idOf(g) === open);
  const total = groups.reduce((sum, g) => sum + g.value, 0);
  const start = isPartial ? 0 : Math.max(0, preview.room.income - preview.room.bills);
  const tags = getSetupTags(state, answers);

  const save = (pick: TagPick) => {
    const payee = editing!;
    const from = group!.tagId;
    setEditing(null);
    if (pick.kind === 'OWN') {
      const ids = new Set(payee.ids);
      return change({
        own: { ...answers.own, ...Object.fromEntries(payee.ids.map((id) => [id, true])) },
        picked: Object.fromEntries(Object.entries(answers.picked).filter(([id]) => !ids.has(id))),
        moved: Object.fromEntries(Object.entries(answers.moved).filter(([id]) => !ids.has(id))),
      });
    }
    if (pick.kind === 'TAG' && pick.tagId === from) return;
    const ids = getPayeeIds(month.preview, payee, from);
    if (pick.kind === 'TAG') return change(moveToTag(state, answers, ids, from, pick.tagId));
    const tag = { id: `tag-${crypto.randomUUID()}`, name: pick.name, color: NEW_TAG_COLOR };
    return change({ ...moveToTag(state, answers, ids, from, tag.id), newTags: [...answers.newTags, tag] });
  };
  const flip = (t: SetupTransfer) => change({ own: { ...answers.own, [t.id]: !t.isOwn } });

  return (
    <>
      <StepTitle
        title={
          total >= 1
            ? <span data-testid="setup-day-total">{isPartial ? 'Neste mês, o dia a dia já levou ' : 'O dia a dia leva '}<b className="font-medium">{money(total)}</b>.</span>
            : 'O que o dia a dia leva.'
        }
        lead={
          groups.length === 0
            ? 'Ainda não há gastos além das contas fixas.'
            : !group
              ? 'Cada gasto ganha uma tag. Clique em uma para ver o que entrou nela.'
              : group.tagId === null
                ? 'O app não reconheceu estes. Escolha a tag no lápis, se quiser.'
                : 'O lápis troca a tag, e a escolha vale para as próximas compras.'
        }
      />
      {group ? (
        <div data-ref="GER-18.e">
          <TagFigure
            group={group}
            onBack={() => setOpen(null)}
            onEdit={setEditing}
            // Only for a tag given here: the ones from before have their goal already
            goal={
              getTagGroups(data, answers.picked).some((g) => g.tagId === group.tagId) && (
                <InlineSelect
                  className="mt-3 w-[160px]"
                  ariaLabel={`Meta de ${group.name}`}
                  value={getTagBucket(state, answers, group.tagId!)}
                  options={[{ value: '', label: 'Sem meta', muted: true }, ...state.buckets.map((b) => ({ value: b.id, label: b.name, color: b.color }))]}
                  onChange={(id) => change({ bucketOf: { ...answers.bucketOf, [group.tagId!]: id } })}
                />
              )
            }
          />
        </div>
      ) : (
        groups.length > 0 && (
          <SplitFigure
            view="tags"
            around={AROUND}
            pace="drag"
            start={start}
            color={start > 0 ? undefined : 'var(--text-primary)'}
            lines={groups.map((g) => ({ id: `tag:${idOf(g)}`, value: g.value, color: g.tagId === null ? UNTAGGED : EXPENSE }))}
            end={start > 0 ? { left: 'Para os seus planos.', short: 'O dia a dia passa do que sobra das contas.', testId: 'setup-day-left' } : undefined}
            aside={
              <>
                <span className="text-[15px] text-[var(--text-secondary)]">{start > 0 ? 'Depois das contas' : 'Dia a dia'}</span>
                <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(start > 0 ? start : total)}</span>
              </>
            }
            renderRow={(id) => {
              const g = groups.find((x) => `tag:${idOf(x)}` === id)!;
              return (
                <button type="button" data-testid="setup-tag" onClick={() => setOpen(idOf(g))} className="group flex h-full min-w-0 flex-1 items-center gap-5 text-left">
                  <Label name={g.name} note={sayPayees(g)} />
                  <Amount>{money(g.value)}</Amount>
                  <span className="-ml-2 flex w-10 shrink-0 justify-center text-[var(--text-tertiary)] transition-colors group-hover:text-[var(--text-primary)]"><ChevronRight className="h-4 w-4" /></span>
                </button>
              );
            }}
          />
        )
      )}
      {transfers.length > 0 && (
        <button type="button" data-testid="setup-transfers-open" className={`mt-3 ${QUIET}`} onClick={() => setTransfersOpen(true)}>
          <ArrowLeftRight className="h-4 w-4" />
          {transfers.length === 1 ? '1 transferência' : `${transfers.length} transferências`} entre as suas contas, fora desta soma
        </button>
      )}
      <OwnTransfers open={isTransfersOpen} onClose={() => setTransfersOpen(false)} list={transfers} onFlip={flip} />
      {editing && group && <TagPicker payee={editing} tagId={group.tagId} tags={tags} onClose={() => setEditing(null)} onSave={save} />}
    </>
  );
}

function TagFigure({ group, onBack, onEdit, goal }: { group: DayGroup; onBack: () => void; onEdit: (payee: DayPayee) => void; goal: React.ReactNode }) {
  const money = useMoney();
  const color = group.tagId === null ? UNTAGGED : EXPENSE;
  return (
    <SplitFigure
      view={idOf(group) || 'none'}
      around={AROUND}
      pace="drag"
      color={color}
      rowMax={104}
      fill={0.6}
      lines={group.payees.map((p) => ({ id: `payee:${p.key}`, value: p.value, color }))}
      aside={
        <>
          <span className="text-[15px] text-[var(--text-secondary)]">{group.name}</span>
          <span className="text-[22px] font-light tabular-nums tracking-[-0.02em]">{money(group.value)}</span>
          {goal}
          <button type="button" data-testid="setup-tags-back" onClick={onBack} className={`mt-1 ${QUIET}`}><ArrowLeft className="h-4 w-4" />Todas as tags</button>
        </>
      }
      renderRow={(id) => {
        const p = group.payees.find((x) => `payee:${x.key}` === id)!;
        return (
          <span data-testid="setup-payee" className="flex h-full min-w-0 flex-1 items-center gap-5">
            <Label name={p.name} note={`${count(p.purchases.length)}, ${p.purchases.length === 1 ? 'em' : 'a última em'} ${formatDateBR(p.lastDate)}`} />
            <Amount>{money(p.value)}</Amount>
            <button
              type="button"
              aria-label={`Trocar a tag de ${p.name}`}
              onClick={() => onEdit(p)}
              className="-ml-2 flex h-full max-h-10 w-10 shrink-0 items-center justify-center text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </span>
        );
      }}
    />
  );
}
