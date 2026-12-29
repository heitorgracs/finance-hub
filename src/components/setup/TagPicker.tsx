import React, { useState } from 'react';
import { ArrowLeftRight, Plus } from 'lucide-react';
import { getTagsFor } from '../../domain/classification';
import type { DayPayee } from '../../domain/setupDay';
import type { Tag } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatBRL, formatDateBR } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

export type TagPick = { kind: 'TAG'; tagId: string | null } | { kind: 'NEW'; name: string } | { kind: 'OWN' };

/** The tag of everything paid to a name, with each purchase. Nothing changes before "Pronto". */
export function TagPicker({ payee, tagId, tags, onClose, onSave }: { payee: DayPayee; tagId: string | null; tags: Tag[]; onClose: () => void; onSave: (pick: TagPick) => void }) {
  const { privacyMode: masked } = useFinance();
  const [pick, setPick] = useState<TagPick>({ kind: 'TAG', tagId });
  const [name, setName] = useState('');
  const isTaken = tags.some((t) => t.name.trim().toLocaleLowerCase('pt-BR') === name.trim().toLocaleLowerCase('pt-BR'));
  const isReady = pick.kind !== 'NEW' || (name.trim() !== '' && !isTaken);
  const options = [...getTagsFor(tags, 'EXPENSE').map((t) => ({ id: t.id as string | null, name: t.name })), { id: null, name: 'Sem tag' }];
  const style = (on: boolean) => cn('h-10 min-w-0 truncate text-left text-[16px] transition-colors', on ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]');
  const count = payee.purchases.length;

  return (
    <Modal
      code="GER-18.o"
      open
      onClose={onClose}
      title={payee.name}
      subtitle="A tag vale também para as próximas compras com este nome."
      maxWidth="max-w-2xl"
      footer={<Button variant="primary" data-testid="tag-done" disabled={!isReady} onClick={() => onSave(pick.kind === 'NEW' ? { kind: 'NEW', name: name.trim() } : pick)}>Pronto</Button>}
    >
      <div role="group" aria-label="Tag" className="grid grid-cols-3 gap-x-6">
        {options.map((t) => {
          const on = pick.kind === 'TAG' && pick.tagId === t.id;
          return (
            <button key={t.id ?? 'none'} type="button" aria-pressed={on} title={t.name} className={style(on)} onClick={() => setPick({ kind: 'TAG', tagId: t.id })}>{t.name}</button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-8 border-t border-[var(--border-subtle)] pt-3">
        <label className="flex h-10 min-w-0 flex-1 cursor-text items-center gap-2 text-[var(--text-secondary)]">
          <Plus className="h-4 w-4 shrink-0" />
          <input
            aria-label="Nova tag"
            aria-invalid={pick.kind === 'NEW' && isTaken}
            placeholder="Nova tag"
            value={name}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value);
              setPick(e.target.value.trim() ? { kind: 'NEW', name: e.target.value } : { kind: 'TAG', tagId });
            }}
            className="w-full min-w-0 bg-transparent text-[16px] text-[var(--text-primary)] !shadow-none outline-none placeholder:text-[var(--text-secondary)]"
          />
          {pick.kind === 'NEW' && isTaken && <span className="shrink-0 text-[13px] text-[var(--semantic-warning)]">Esta tag já existe</span>}
        </label>
        <button type="button" aria-pressed={pick.kind === 'OWN'} data-testid="tag-own" className={cn(style(pick.kind === 'OWN'), 'inline-flex shrink-0 items-center gap-2')} onClick={() => setPick({ kind: 'OWN' })}>
          <ArrowLeftRight className="h-4 w-4" />É transferência minha
        </button>
      </div>
      <p className="mt-4 text-[13px] text-[var(--text-secondary)]">{count === 1 ? '1 compra' : `${count} compras`} no período da média</p>
      <ul className="mt-1">
        {payee.purchases.map((p) => (
          <li key={p.id} data-testid="tag-purchase" className="flex min-h-[40px] items-center gap-5 border-t border-[var(--border-subtle)] text-[15px] first:border-t-0">
            <span className="w-20 shrink-0 tabular-nums text-[var(--text-secondary)]">{formatDateBR(p.date)}</span>
            <span className="min-w-0 flex-1 truncate" title={p.text}>{p.text}</span>
            <span className="w-24 shrink-0 text-right tabular-nums">{formatBRL(p.amount, { decimals: 2, masked })}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
