import React, { useState } from 'react';
import { Link2 } from 'lucide-react';
import { useFinance } from '../../store/FinanceContext';
import { Button } from '../ui/DataTableControls';
import { cn } from '../../utils/format';

export interface PluggyLinkExistingItemProps {
  onLinked?: () => void;
  className?: string;
}

function parseItemIds(raw: string): string[] {
  const parts = raw
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return Array.from(new Set(parts));
}

export function PluggyLinkExistingItem({
  onLinked,
  className,
}: PluggyLinkExistingItemProps) {
  const { backendStatus, connectPluggyItem } = useFinance();
  const [rawInput, setRawInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(
    null
  );

  if (!backendStatus.online || !backendStatus.pluggyConfigured) {
    return null;
  }

  const parsedIds = parseItemIds(rawInput);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || parsedIds.length === 0) return;

    setSubmitting(true);
    const failedIds: string[] = [];

    try {
      for (let idx = 0; idx < parsedIds.length; idx += 1) {
        const id = parsedIds[idx];
        setProgress({ current: idx + 1, total: parsedIds.length });
        try {
          await connectPluggyItem(id);
        } catch {
          failedIds.push(id);
        }
      }

      if (failedIds.length === 0) {
        setRawInput('');
        onLinked?.();
      } else {
        setRawInput(failedIds.join('\n'));
      }
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="pluggy-link-existing-form"
      className={cn(
        'space-y-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5',
        className
      )}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Vincular conexão existente (por itemId)</span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Já conectou seus bancos no Dashboard da Pluggy ou Meu Pluggy? Cole aqui o(s){' '}
          <code className="font-mono-num text-[var(--accent)]">itemId</code> (UUID) de cada
          conexão, um por linha.
        </p>
      </div>

      <textarea
        rows={2}
        value={rawInput}
        onChange={(e) => setRawInput(e.target.value)}
        disabled={submitting}
        placeholder={'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx\nyyyyyyyy-yyyy-yyyy-yyyy-yyyyyyyyyyyy'}
        aria-label="Pluggy itemId (UUID)"
        data-testid="pluggy-item-ids-input"
        className="fh-input font-mono-num w-full resize-y px-3 py-2 text-xs leading-relaxed"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono-num text-xs text-[var(--text-tertiary)]">
          {parsedIds.length > 0
            ? `${parsedIds.length} ${parsedIds.length === 1 ? 'itemId detectado' : 'itemIds detectados'}`
            : 'Aceita um ou vários UUIDs (linha, vírgula ou espaço)'}
        </span>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          loading={submitting}
          disabled={parsedIds.length === 0 || submitting}
          leftIcon={<Link2 className="h-3.5 w-3.5" />}
          data-testid="pluggy-link-existing-submit"
        >
          {progress && progress.total > 1
            ? `Vinculando ${progress.current}/${progress.total}...`
            : 'Vincular e sincronizar'}
        </Button>
      </div>
    </form>
  );
}
