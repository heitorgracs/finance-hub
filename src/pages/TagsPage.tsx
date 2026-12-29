import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { useExplain } from '../components/budget/useExplain';
import { DayTags } from '../components/setup/DayTags';
import { TagEditor } from '../components/settings/TagEditor';
import { Button } from '../components/ui/DataTableControls';
import { TipContent, useHoverTip } from '../components/ui/HoverTip';
import { PageHeader } from '../components/ui/PageHeader';
import { todayIso } from '../domain/localDate';
import {
  describeIdleTags,
  getLargestTransactions,
  getTagGroups,
  getTagsHeadline,
  type TagGroup,
  type TagRow,
} from '../domain/stories/budget';
import type { Tag } from '../domain/types';
import { useTweened } from '../hooks/useTweened';
import { useFinance } from '../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../utils/format';

const BAR_COLOR: Record<TagGroup['id'], string> = {
  out: 'var(--semantic-expense)',
  invest: 'var(--semantic-invest)',
  in: 'var(--semantic-income)',
};
const TIP_TITLE: Record<TagGroup['id'], string> = {
  out: 'gastos',
  invest: 'investidos',
  in: 'recebidos',
};
const count = (n: number) => `${n} ${n === 1 ? 'lançamento' : 'lançamentos'}`;

export function TagsPage() {
  const {
    state,
    selectedMonth,
    setSelectedMonth,
    privacyMode: masked,
    deleteTag,
    navigateToTransactions,
  } = useFinance();
  const { hide } = useHoverTip();
  const explain = useExplain();
  const [search, setSearch] = useState('');
  const [isSorting, setSorting] = useState(false);
  const [idleOpen, setIdleOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; tag: Tag | null }>({ open: false, tag: null });

  const { groups, idle } = useMemo(() => getTagGroups(state, selectedMonth), [state, selectedMonth]);
  const totalCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of state.transactions) for (const id of tx.tagIds) map.set(id, (map.get(id) ?? 0) + 1);
    return map;
  }, [state.transactions]);

  useEffect(() => {
    setActive(null);
    hide();
  }, [selectedMonth, hide]);

  const target = useMemo(() => {
    const map = new Map<string, number>();
    for (const group of groups) {
      const max = Math.max(...group.rows.map((row) => Math.abs(row.amount)), 100);
      for (const row of group.rows) map.set(row.key, Math.max(0, group.id === 'invest' ? Math.abs(row.amount) : row.amount) / max);
    }
    return map;
  }, [groups]);
  const values = useTweened(target);

  const query = search.trim().toLowerCase();
  const matches = (tag: Tag | null) => !query || Boolean(tag?.name.toLowerCase().includes(query));
  const shownGroups = groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => matches(row.tag)) }))
    .filter((group) => group.rows.length > 0);
  const shownIdle = idle.filter(matches);
  const showIdle = idleOpen || (query !== '' && shownIdle.length > 0);

  const edit = (tag: Tag) => setEditor({ open: true, tag });
  const rowTip = (group: TagGroup, row: TagRow) => {
    const total = row.tag ? (totalCounts.get(row.tag.id) ?? 0) : 0;
    return (
      <TipContent
        masked={masked}
        amount={row.amount}
        title={`${TIP_TITLE[group.id]} ${row.tag ? `em ${row.tag.name}` : 'sem tag'}`}
        facts={[
          row.share > 0 && `${Math.max(1, Math.round(row.share))}% de ${formatBRL(group.total, { masked })}`,
          count(row.transactionIds.length),
          total > row.transactionIds.length && `${total} em todos os meses`,
        ]}
        note={row.tag?.note || undefined}
        rows={getLargestTransactions(state, selectedMonth, row.transactionIds).map(({ tx, amount }) => ({
          label: `${formatDateBR(tx.date)}  ${tx.description}`,
          amount,
        }))}
        action="Clique para ver os lançamentos."
      />
    );
  };

  if (isSorting) return <DayTags onClose={() => setSorting(false)} />;

  return (
    <div>
      <PageHeader
        title="Tags"
        code="TAG"
        headline={
          state.tags.length === 0
            ? 'Nenhuma tag criada.'
            : getTagsHeadline(groups, selectedMonth, todayIso().slice(0, 4))
        }
        tools={
          <>
            {state.tags.length > 0 && (
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Procurar entre ${state.tags.length} tags`}
                aria-label="Filtrar tags pelo nome" data-ref="TAG-04"
                className="fh-input h-10 w-full px-4 text-sm sm:w-72"
              />
            )}
            {state.transactions.length > 0 && (
              <Button className="ml-auto" leftIcon={<Tags className="h-4 w-4" />} onClick={() => setSorting(true)} data-testid="sort-tags-btn" data-ref="TAG-08">
                Conferir as tags
              </Button>
            )}
            <Button
              className={state.transactions.length > 0 ? undefined : 'ml-auto'}
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setEditor({ open: true, tag: null })}
              data-testid="add-tag-btn" data-ref="TAG-03"
            >
              Nova tag
            </Button>
          </>
        }
      />

      {shownGroups.map((group) => (
        <section key={group.id} data-ref="TAG-05" aria-labelledby={`tags-${group.id}`} className="mt-6">
          <div className="flex items-baseline justify-between gap-6 border-b border-[var(--border-subtle)] pb-3">
            <h2 id={`tags-${group.id}`} className="text-lg font-medium text-[var(--text-primary)]">
              {group.label}
            </h2>
            {!(group.rows.length === 1 && group.rows[0].amount === group.total) && (
              <span className="text-sm text-[var(--text-secondary)] tabular-nums sm:mr-[84px]">
                {formatBRL(group.total, { masked })} {group.id === 'invest' ? 'com tag' : 'no mês'}
              </span>
            )}
          </div>
          <ul className="pt-2">
            {group.rows.map((row) => (
              <li
                key={row.key}
                data-testid={row.tag ? `tag-card-${row.tag.id}` : `untagged-${group.id}`} data-ref="TAG-05.a"
                className={cn(
                  'group flex items-start gap-1 transition-opacity duration-150 sm:items-center',
                  active !== null && active !== row.key && 'opacity-30'
                )}
              >
                <button
                  type="button"
                  aria-label={`${row.tag?.name ?? 'Sem tag'}: ${formatBRL(row.amount, { masked })}. Ver lançamentos`}
                  className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-[8px] py-[7px] text-left sm:grid-cols-[minmax(130px,210px)_minmax(0,1fr)_130px] sm:gap-x-7"
                  {...explain(row.key, () => rowTip(group, row), {
                    onActive: setActive,
                    action: () =>
                      navigateToTransactions(
                        row.tag
                          ? { tagId: row.tag.id }
                          : { tagId: 'UNTAGGED', flowScope: group.id === 'in' ? 'INCOME' : 'EXPENSE' }
                      ),
                  })}
                >
                  <TagName tag={row.tag} />
                  <span className="order-last col-span-2 block h-4 sm:order-none sm:col-span-1" aria-hidden="true">
                    <span
                      className="block h-full min-w-0.5 rounded-[3px]"
                      style={{
                        width: `${(values.get(row.key) ?? 0) * 100}%`,
                        background: BAR_COLOR[group.id],
                        opacity: row.tag ? 1 : 0.4,
                      }}
                    />
                  </span>
                  <span className="text-right text-base font-medium text-[var(--text-primary)] tabular-nums">
                    {formatBRL(row.amount, { masked })}
                  </span>
                </button>
                {row.tag ? (
                  <TagActions tag={row.tag} onEdit={edit} onDelete={deleteTag} />
                ) : (
                  <span className="w-20 shrink-0" />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {shownIdle.length > 0 && (
        <section data-ref="TAG-06" className="mt-6 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            data-testid="idle-tags-toggle"
            aria-expanded={showIdle}
            onClick={() => setIdleOpen(!showIdle)}
            className="flex w-full items-baseline gap-4 rounded-[8px] py-3 text-left text-sm text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <span className="shrink-0 text-base text-[var(--text-primary)]">
              {describeIdleTags(shownIdle.length, selectedMonth)}
            </span>
            {!showIdle && (
              <span className="hidden min-w-0 truncate sm:block">{shownIdle.map((tag) => tag.name).join(', ')}</span>
            )}
            <ChevronDown className={cn('ml-auto h-4 w-4 shrink-0 self-center transition-transform', showIdle && 'rotate-180')} />
          </button>
          {showIdle && (
            <ul className="grid gap-x-12 pb-2 sm:grid-cols-2 lg:grid-cols-3">
              {shownIdle.map((tag) => (
                <li key={tag.id} data-testid={`tag-card-${tag.id}`} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => navigateToTransactions({ tagId: tag.id })}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-[8px] py-2.5 text-left"
                  >
                    <TagName tag={tag} />
                    <span className="shrink-0 text-sm text-[var(--text-secondary)] tabular-nums">
                      {totalCounts.get(tag.id) ? count(totalCounts.get(tag.id)!) : 'nunca usada'}
                    </span>
                  </button>
                  <TagActions tag={tag} onEdit={edit} onDelete={deleteTag} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {query !== '' && shownGroups.length === 0 && shownIdle.length === 0 && (
        <p className="mt-6 text-base text-[var(--text-secondary)]">Nenhuma tag com esse nome.</p>
      )}

      <TagEditor
        open={editor.open}
        tag={editor.tag}
        onClose={() => setEditor((prev) => ({ ...prev, open: false }))}
        // A new tag has no movement yet, so its list opens to show it
        onCreated={() => setIdleOpen(true)}
      />
    </div>
  );
}

function TagName({ tag }: { tag: Tag | null }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span
        className={cn('h-2 w-2 shrink-0 rounded-full', !tag && 'border border-[var(--text-tertiary)]')}
        style={tag ? { backgroundColor: tag.color } : undefined}
      />
      <span className={cn('truncate text-base', tag ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]')}>
        {tag?.name ?? 'Sem tag'}
      </span>
    </span>
  );
}

/** Quiet until the row is under the pointer; always there on touch and for the keyboard. */
function TagActions({
  tag,
  onEdit,
  onDelete,
}: {
  tag: Tag;
  onEdit: (tag: Tag) => void;
  onDelete: (id: string) => void;
}) {
  const style =
    'inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-tertiary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0';
  return (
    <span className="flex shrink-0">
      <button
        type="button"
        onClick={() => onEdit(tag)}
        aria-label={`Editar tag ${tag.name}`}
        data-testid={`edit-tag-${tag.id}`} data-ref="TAG-05.b"
        className={style}
      >
        <Pencil className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onDelete(tag.id)}
        aria-label={`Excluir tag ${tag.name}`}
        data-testid={`delete-tag-${tag.id}`}
        className={style}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </span>
  );
}
