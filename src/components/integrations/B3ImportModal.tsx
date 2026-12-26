import React, { useRef, useState } from 'react';
import { START_COMMAND } from '../../utils/startCommand';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { isDemoSession } from '../../data/demoSession';
import { useFinance } from '../../store/FinanceContext';
import type { B3ImportResult } from '../../data/provider';
import { Modal } from '../ui/MotionPrimitives';
import { Badge, Button } from '../ui/DataTableControls';
import { cn } from '../../utils/format';

export interface B3ImportModalProps {
  open: boolean;
  onClose: () => void;
}

export function B3ImportModal({ open, onClose }: B3ImportModalProps) {
  const { backendStatus, importB3Xlsx } = useFinance();
  const inputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<B3ImportResult | null>(null);

  const handleClose = () => {
    if (uploading) return;
    setErrorMsg(null);
    onClose();
  };

  const processFile = async (file: File) => {
    setErrorMsg(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setErrorMsg('Selecione um arquivo Excel (.xlsx) exportado da Área do Investidor da B3.');
      return;
    }

    setUploading(true);
    try {
      const result = await importB3Xlsx(file);
      setLastResult(result);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível importar o arquivo.'
      );
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!backendStatus.online || uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  return (
    <Modal
      code="INV-08"
      open={open}
      onClose={handleClose}
      title="Importar Planilha B3 (.xlsx)"
      subtitle="Complemente preços médios históricos, posições e proventos diretamente da Área do Investidor da B3."
      maxWidth="max-w-lg"
      footer={
        <>
          {lastResult && (
            <Button
              variant="secondary"
              onClick={() => {
                setLastResult(null);
                setErrorMsg(null);
              }}
            >
              Importar outro arquivo
            </Button>
          )}
          <Button variant="primary" onClick={handleClose} disabled={uploading}>
            {lastResult ? 'Concluir' : 'Fechar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* 3-Step Mini Guide */}
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-2">
          <p className="text-xs font-semibold text-[var(--accent)]">
            Como exportar da B3 em 3 passos
          </p>
          <ol className="space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            <li className="flex items-start gap-2">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono-num text-xs font-semibold text-[var(--accent)]">
                1
              </span>
              <span>
                Acesse <strong className="text-[var(--text-primary)]">investidor.b3.com.br</strong> e entre com seu CPF.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono-num text-xs font-semibold text-[var(--accent)]">
                2
              </span>
              <span>
                Vá em <strong className="text-[var(--text-primary)]">Extratos → Posição</strong> (carteira atual) ou{' '}
                <strong className="text-[var(--text-primary)]">Movimentação</strong> (preço médio + dividendos/JCP/FIIs).
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono-num text-xs font-semibold text-[var(--accent)]">
                3
              </span>
              <span>
                Clique em <strong className="text-[var(--text-primary)]">Exportar → Excel (.xlsx)</strong> e escolha o arquivo abaixo. Ele é lido aqui, neste computador, e não vai para a internet.
              </span>
            </li>
          </ol>
        </div>

        {/* Offline warning */}
        {!backendStatus.online && !isDemoSession() && (
          <div className="flex items-start gap-2.5 rounded-[12px] border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning)]/10 p-3.5 text-xs">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-warning)]" />
            <div className="space-y-0.5">
              <p className="font-semibold text-[var(--text-primary)]">Backend local offline</p>
              <p className="text-[var(--text-secondary)]">
                Execute <code className="font-mono-num text-[var(--accent)]">{START_COMMAND}</code> para habilitar o processamento local de planilhas B3 (.xlsx).
              </p>
            </div>
          </div>
        )}

        {/* Drag & Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (backendStatus.online && !uploading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => {
            if (backendStatus.online && !uploading) inputRef.current?.click();
          }}
          role="button"
          tabIndex={backendStatus.online ? 0 : -1}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && backendStatus.online && !uploading) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          data-testid="b3-xlsx-dropzone"
          className={cn(
            'flex flex-col items-center justify-center rounded-[14px] border-2 border-dashed px-5 py-8 text-center transition-colors',
            !backendStatus.online
              ? 'cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 opacity-55'
              : isDragging
                ? 'cursor-pointer border-[var(--accent)] bg-[var(--accent-soft)]/50'
                : 'cursor-pointer border-[var(--border-default)] bg-[var(--bg-subtle)]/60 hover:border-[var(--accent)]/70 hover:bg-[var(--bg-elevated)]/60'
          )}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFileChange}
            className="hidden"
            disabled={!backendStatus.online || uploading}
            data-testid="b3-xlsx-file-input"
          />

          <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)]">
            {uploading ? (
              <Upload className="h-5 w-5 animate-bounce" />
            ) : (
              <FileSpreadsheet className="h-5 w-5" />
            )}
          </div>

          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {uploading
              ? 'Processando planilha B3...'
              : 'Arraste seu arquivo .xlsx aqui ou clique para selecionar'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Detecção automática de Posição e Movimentação/Proventos · Deduplicação garantida
          </p>
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-[10px] border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-soft)] px-3.5 py-2.5 text-xs text-[var(--semantic-expense)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Post-import summary banner */}
        {lastResult && (
          <div
            data-testid="b3-import-summary"
            className="space-y-2.5 rounded-[12px] border border-[var(--semantic-income)]/35 bg-[var(--semantic-income-soft)] p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--semantic-income)]">
                <CheckCircle2 className="h-4 w-4" />
                Importação concluída
              </span>
              <Badge color="#22C55E" size="sm">
                {lastResult.reportType}
              </Badge>
            </div>
            <p className="truncate font-mono-num text-xs text-[var(--text-secondary)]">
              Arquivo: {lastResult.filename}
            </p>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-2 text-center">
                <div className="font-mono-num text-base font-bold text-[var(--text-primary)]">
                  {lastResult.positionsUpdated}
                </div>
                <div className="text-xs text-[var(--text-tertiary)]">Posições</div>
              </div>
              <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-2 text-center">
                <div className="font-mono-num text-base font-bold text-[var(--accent)]">
                  {lastResult.averagePricesUpdated}
                </div>
                <div className="text-xs text-[var(--text-tertiary)]">Preços médios</div>
              </div>
              <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-2 text-center">
                <div className="font-mono-num text-base font-bold text-[var(--semantic-income)]">
                  {lastResult.dividendsAdded}
                </div>
                <div className="text-xs text-[var(--text-tertiary)]">Proventos novos</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
