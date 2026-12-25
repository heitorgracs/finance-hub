import React, { useState } from 'react';
import { round2, type BucketProgressResult } from '../../domain/calculations';
import { formatShare } from '../../domain/stories/budget';
import type { BucketKind, BudgetBucket } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { formatBRL } from '../../utils/format';
import { parseMoney } from '../../utils/parseMoney';
import { Choice } from '../settings/Choice';
import { ColorSwatches, SWATCHES } from '../settings/ColorSwatches';
import { Button } from '../ui/DataTableControls';
import { Modal } from '../ui/MotionPrimitives';

export interface BucketEditorProps {
  open: boolean;
  /** Null creates a new one. */
  bucket: BudgetBucket | null;
  progress: BucketProgressResult;
  limitNote: string;
  onClose: () => void;
}

export function BucketEditor({ open, bucket, progress, limitNote, onClose }: BucketEditorProps) {
  return (
    <Modal
      code="ORC-07"
      open={open}
      onClose={onClose}
      title={bucket ? 'Editar balde' : 'Novo balde'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="bucket-editor-form" data-testid="bucket-save-btn">
            {bucket ? 'Salvar alterações' : 'Criar balde'}
          </Button>
        </>
      }
    >
      <BucketForm key={bucket?.id ?? 'new'} bucket={bucket} progress={progress} limitNote={limitNote} onDone={onClose} />
    </Modal>
  );
}

function BucketForm({
  bucket,
  progress,
  limitNote,
  onDone,
}: {
  bucket: BudgetBucket | null;
  progress: BucketProgressResult;
  limitNote: string;
  onDone: () => void;
}) {
  const { state, privacyMode: masked, addBucket, updateBucket } = useFinance();
  const isAmountMode = state.preferences.budgetMode === 'AMOUNT';
  const income = progress.effectiveIncome;
  const totalPercent = round2(state.buckets.reduce((sum, b) => sum + b.targetPercent, 0));

  const [name, setName] = useState(bucket?.name ?? '');
  const [kind, setKind] = useState<BucketKind>(bucket?.kind ?? 'EXPENSE');
  const [color, setColor] = useState(() => {
    if (bucket) return bucket.color;
    const used = new Set(state.buckets.map((b) => b.color.toLowerCase()));
    return (SWATCHES.find((s) => !used.has(s.hex.toLowerCase())) ?? SWATCHES[0]).hex;
  });
  const [target, setTarget] = useState(() => {
    if (bucket) {
      return String(
        isAmountMode ? (bucket.targetAmount ?? round2((income * bucket.targetPercent) / 100)) : bucket.targetPercent
      );
    }
    const free = Math.max(0, round2(100 - totalPercent));
    if (!isAmountMode) return String(free > 0 ? free : 5);
    return free > 0 && income > 0 ? String(round2((income * free) / 100)) : '';
  });
  const [error, setError] = useState<string | null>(null);

  const parsed = target.trim() ? parseMoney(target.replace('%', '')) : NaN;
  const valid = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  const clamp = (percent: number) => Math.max(0, Math.min(100, round2(percent)));
  const targetPercent = isAmountMode ? (income > 0 ? clamp((valid / income) * 100) : 0) : clamp(valid);
  const targetAmount = isAmountMode ? round2(valid) : round2((income * targetPercent) / 100);
  const nextTotal = round2(totalPercent - (bucket?.targetPercent ?? 0) + targetPercent);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Informe um nome para o balde.');
    if (!Number.isFinite(parsed) || parsed < 0) return setError('Informe um valor maior ou igual a zero.');
    if (!isAmountMode && parsed > 100) return setError('A porcentagem deve ficar entre 0% e 100%.');
    const payload = { name: name.trim(), kind, color, targetPercent, targetAmount };
    if (bucket) updateBucket(bucket.id, payload);
    else addBucket(payload);
    onDone();
  };

  return (
    <form id="bucket-editor-form" onSubmit={save} className="space-y-6 py-1">
      <div>
        <label htmlFor="bucket-name-input" className="mb-2 block text-sm text-[var(--text-secondary)]">
          Nome
        </label>
        <input
          id="bucket-name-input"
          type="text"
          autoFocus
          maxLength={36}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          placeholder="Ex.: Saúde"
          data-testid="bucket-name-input"
          className="fh-input h-11 w-full px-3 text-base"
        />
      </div>

      <div>
        <span className="mb-2 block text-sm text-[var(--text-secondary)]">Para que serve</span>
        <Choice
          label="Para que serve"
          value={kind}
          onChange={setKind}
          className="flex"
          options={[
            { value: 'EXPENSE', label: 'Gastar', testId: 'bucket-kind-expense' },
            { value: 'INVESTMENT', label: 'Investir', testId: 'bucket-kind-investment' },
          ]}
        />
      </div>

      <div>
        <label htmlFor="bucket-target-input" className="mb-2 block text-sm text-[var(--text-secondary)]">
          {kind === 'EXPENSE' ? 'Limite por mês' : 'Meta por mês'}
          {isAmountMode ? ', em reais' : ', em % da renda'}
        </label>
        <div className="flex items-center gap-4">
          <input
            id="bucket-target-input"
            type="text"
            inputMode="decimal"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setError(null);
            }}
            data-testid="bucket-target-input"
            className="fh-input h-11 w-32 px-3 text-base tabular-nums"
          />
          <span className="text-base text-[var(--text-primary)] tabular-nums">
            {isAmountMode ? `${formatShare(targetPercent)} da renda` : `${formatBRL(targetAmount, { masked })} por mês`}
          </span>
        </div>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {limitNote} Com este, os baldes somam {formatShare(nextTotal)} da renda.
        </p>
      </div>

      <ColorSwatches label="Cor" value={color} original={bucket?.color} onChange={setColor} />

      {error && (
        <p role="alert" className="text-sm font-medium text-[var(--semantic-expense)]">
          {error}
        </p>
      )}
    </form>
  );
}
