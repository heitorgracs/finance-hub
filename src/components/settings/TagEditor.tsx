import React, { useState } from 'react';
import type { Tag, TagScope } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';
import { Choice } from './Choice';
import { ColorSwatches, SWATCHES } from './ColorSwatches';

export interface TagEditorProps {
  open: boolean;
  /** Null creates a new one. */
  tag: Tag | null;
  onClose: () => void;
  onCreated: () => void;
}

export function TagEditor({ open, tag, onClose, onCreated }: TagEditorProps) {
  return (
    <Modal
      code="TAG-07"
      open={open}
      onClose={onClose}
      title={tag ? 'Editar tag' : 'Nova tag'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="tag-editor-form" data-testid="tag-save-btn">
            {tag ? 'Salvar alterações' : 'Criar tag'}
          </Button>
        </>
      }
    >
      <TagForm key={tag?.id ?? 'new'} tag={tag} onDone={onClose} onCreated={onCreated} />
    </Modal>
  );
}

function TagForm({ tag, onDone, onCreated }: { tag: Tag | null; onDone: () => void; onCreated: () => void }) {
  const { state, addTag, updateTag } = useFinance();
  const [name, setName] = useState(tag?.name ?? '');
  const [scope, setScope] = useState<TagScope>(tag ? (tag.scope ?? 'BOTH') : 'EXPENSE');
  const [note, setNote] = useState(tag?.note ?? '');
  const [color, setColor] = useState(() => {
    if (tag) return tag.color;
    const used = new Set(state.tags.map((t) => t.color.toLowerCase()));
    return (SWATCHES.find((s) => !used.has(s.hex.toLowerCase())) ?? SWATCHES[0]).hex;
  });

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { name: name.trim(), color, scope, note: note.trim() };
    if (!payload.name) return;
    if (tag) updateTag(tag.id, payload);
    else {
      addTag(payload);
      onCreated();
    }
    onDone();
  };

  return (
    <form id="tag-editor-form" onSubmit={save} className="space-y-6 py-1">
      <div>
        <label htmlFor="tag-name-input" className="mb-2 block text-sm text-[var(--text-secondary)]">
          Nome
        </label>
        <input
          id="tag-name-input"
          type="text"
          autoFocus
          required
          maxLength={32}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Viagem"
          data-testid="tag-name-input"
          className="fh-input h-11 w-full px-3 text-base"
        />
      </div>
      <div>
        <span className="mb-2 block text-sm text-[var(--text-secondary)]">Usar em</span>
        <Choice<TagScope>
          label="Usar em"
          value={scope}
          onChange={setScope}
          className="flex"
          options={[
            { value: 'EXPENSE', label: 'Saída' },
            { value: 'INCOME', label: 'Entrada' },
            { value: 'BOTH', label: 'Ambos' },
          ]}
        />
      </div>
      <div>
        <label htmlFor="tag-note-input" className="mb-2 block text-sm text-[var(--text-secondary)]">
          Explicação ao passar o mouse (opcional)
        </label>
        <input
          id="tag-note-input"
          type="text"
          maxLength={120}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          data-testid="tag-note-input"
          className="fh-input h-11 w-full px-3 text-base"
        />
      </div>
      <ColorSwatches label="Cor" value={color} original={tag?.color} onChange={setColor} />
    </form>
  );
}
