import React from 'react';
import type { UserPreferences } from '../../domain/types';
import { useFinance } from '../../store/FinanceContext';
import { cn } from '../../utils/format';

export type StylePreferences = Pick<UserPreferences, 'firstRoute' | 'spendingView' | 'startHidden' | 'roundTotals' | 'syncOnOpen'>;
export type StyleValues = StylePreferences & Pick<UserPreferences, 'creditCardReferenceMode'>;

type Row = { id: string; label: string; options: { id: string; name: string; on: boolean; pick: () => void }[] };

/** How the app opens and shows the money: the same choices in the first steps and in Settings. */
export function StyleChoices({ values, onChange, withCard = false }: { values: StyleValues; onChange: (patch: Partial<StyleValues>) => void; withCard?: boolean }) {
  const { theme, setTheme } = useFinance();
  const row = <K extends keyof StyleValues>(key: K, label: string, options: [NonNullable<StyleValues[K]>, string][]): Row => ({
    id: key,
    label,
    // Without a choice, the first one is what the app does
    options: options.map(([value, name]) => ({ id: String(value), name, on: (values[key] ?? options[0][0]) === value, pick: () => onChange({ [key]: value } as Partial<StyleValues>) })),
  });
  const rows: Row[] = [
    row('firstRoute', 'O app abre em', [['home', 'Mês'], ['path', 'Caminho']]),
    ...(withCard ? [row('creditCardReferenceMode', 'Compra no cartão conta', [['purchase_month', 'no dia da compra'], ['invoice_month', 'no mês da fatura']])] : []),
    row('spendingView', 'Gastos divididos por', [['RHYTHM', 'recorrência'], ['METHOD', 'pagamento']]),
    row('startHidden', 'Ao abrir, valores', [[false, 'como eu deixei'], [true, 'escondidos']]),
    row('roundTotals', 'Centavos', [[false, 'mostrar'], [true, 'arredondar']]),
    row('syncOnOpen', 'Buscar lançamentos', [[false, 'quando eu pedir'], [true, 'ao abrir o app']]),
    {
      id: 'theme',
      label: 'Aparência',
      options: ([['light', 'clara'], ['dark', 'escura']] as const).map(([id, name]) => ({ id, name, on: theme === id, pick: () => setTheme(id) })),
    },
  ];
  return (
    <ul>
      {rows.map(({ id, label, options }) => (
        <li key={id} className="flex min-h-[46px] items-center justify-between gap-5 border-b border-[var(--border-subtle)] last:border-0 [@media(min-height:840px)]:min-h-[54px]">
          <span className="text-[15px] text-[var(--text-secondary)]">{label}</span>
          <span role="group" aria-label={label} className="flex gap-5 text-[16px]">
            {options.map((o) => (
              <button
                key={o.id}
                type="button"
                data-testid={`style-${id}-${o.id}`}
                aria-pressed={o.on}
                onClick={o.pick}
                className={cn('py-1.5 transition-colors', o.on ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]')}
              >
                {o.name}
              </button>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
