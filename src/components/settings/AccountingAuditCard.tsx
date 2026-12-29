import React, { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AUDIT_MONTHS, runRecentAudit, type AuditCheck } from '../../domain/auditEngine';
import { getMonthlySummary, splitPutAside } from '../../domain/calculations';
import type { FinanceState } from '../../domain/types';
import { cn, formatBRL, formatMonthShort, MASKED_CURRENCY } from '../../utils/format';
import { Button } from '../ui/DataTableControls';
import { FormRow, FormSection } from './FormSection';

const CHECK_LABELS: Record<AuditCheck['status'], string> = {
  PASS: 'Fecha',
  FAIL: 'Não fecha',
  NOT_APPLICABLE: 'Não se aplica',
};

export interface AccountingAuditCardProps {
  state: FinanceState;
  privacyMode: boolean;
}

export function AccountingAuditCard({ state, privacyMode }: AccountingAuditCardProps) {
  const [open, setOpen] = useState(false);

  const audit = useMemo(() => runRecentAudit(state), [state]);

  const rows = useMemo(
    () => audit.months.map((month) => getMonthlySummary(state, month)),
    [state, audit.months]
  );

  const passed = audit.checks.filter((c) => c.status === 'PASS').length;
  const skipped = audit.checks.filter((c) => c.status === 'NOT_APPLICABLE').length;
  const applicable = audit.checks.length - skipped;
  const money = (value: number) => formatBRL(value, { decimals: 2, masked: privacyMode });
  const maskText = (text: string) =>
    privacyMode ? text.replace(/[-−+]?\s?R\$\s?-?\d[\d.]*(,\d+)?/g, MASKED_CURRENCY) : text;

  const failed = passed < applicable;

  return (
    <FormSection
      title="Conferência das contas"
      data-testid="accounting-audit-card" data-ref="CFG-17"
      note={`Últimos ${AUDIT_MONTHS} meses.`}
    >
      <FormRow
        label={
          <span data-testid="accounting-audit-summary" className={cn(failed && 'text-[var(--semantic-expense)]')}>
            {applicable === 0
              ? 'Nenhuma conferência disponível para estes meses'
              : `${passed} de ${applicable} conferências fecham`}
          </span>
        }
        note={skipped > 0 && `${skipped} ${skipped === 1 ? 'não se aplica' : 'não se aplicam'}.`}
      >
        <Button
          aria-expanded={open}
          data-testid="accounting-audit-toggle"
          rightIcon={<ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? 'Ocultar detalhes' : 'Ver detalhes'}
        </Button>
      </FormRow>

      {open && (
        <div className="overflow-x-auto py-3">
          <table className="w-full min-w-[600px] border-collapse text-right text-sm tabular-nums">
            <thead>
              <tr className="text-[var(--text-secondary)]">
                {['Mês', 'Entrou', 'Gasto', 'Investido', 'Guardado', 'Sobra'].map((title, i) => (
                  <th key={title} className={cn('py-2 pl-4 font-normal', i === 0 && 'pl-0 text-left')}>
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
              {rows.map((row) => (
                <tr key={row.month}>
                  <td className="py-2.5 text-left text-[var(--text-secondary)]">{formatMonthShort(row.month)}</td>
                  {[row.receitas, -row.despesas, -splitPutAside(row).invested, -splitPutAside(row).saved].map((value, i) => (
                    <td key={i} className="py-2.5 pl-4">
                      {money(value)}
                    </td>
                  ))}
                  <td className="py-2.5 pl-4 font-medium">{money(row.depoisDeInvestir)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open &&
        audit.checks.map((check) => (
          <div key={check.id} className="flex items-start justify-between gap-6 py-2">
            <div className="min-w-0">
              <p className="text-base text-[var(--text-primary)]">{check.title}</p>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                {maskText(check.detail)}
                {check.status === 'FAIL' &&
                  check.months.length > 1 &&
                  ` Meses: ${check.months.map((m) => formatMonthShort(m)).join(', ')}.`}
              </p>
            </div>
            <span
              className={cn(
                'shrink-0 text-sm',
                check.status === 'FAIL'
                  ? 'font-medium text-[var(--semantic-expense)]'
                  : check.status === 'PASS'
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)]'
              )}
            >
              {CHECK_LABELS[check.status]}
            </span>
          </div>
        ))}
    </FormSection>
  );
}
