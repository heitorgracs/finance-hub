import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../utils/format';

/** Colours for buckets and tags. A colour chosen in the past that is not here stays selectable. */
export const SWATCHES = [
  { hex: '#84CC16', name: 'Verde-limão' },
  { hex: '#3B82F6', name: 'Azul' },
  { hex: '#22C55E', name: 'Verde' },
  { hex: '#EF4444', name: 'Vermelho' },
  { hex: '#A855F7', name: 'Roxo' },
  { hex: '#EC4899', name: 'Rosa' },
  { hex: '#F97316', name: 'Laranja' },
  { hex: '#EAB308', name: 'Amarelo' },
  { hex: '#14B8A6', name: 'Turquesa' },
  { hex: '#6366F1', name: 'Índigo' },
  { hex: '#06B6D4', name: 'Ciano' },
  { hex: '#94A3B8', name: 'Cinza' },
];

export function ColorSwatches({
  label,
  value,
  original,
  onChange,
}: {
  label: string;
  value: string;
  /** Colour the item already had. */
  original?: string;
  onChange: (hex: string) => void;
}) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const options =
    original && !SWATCHES.some((s) => same(s.hex, original))
      ? [{ hex: original, name: 'Cor atual' }, ...SWATCHES]
      : SWATCHES;
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm text-[var(--text-secondary)]">{label}</legend>
      <div className="flex flex-wrap gap-2.5">
        {options.map((swatch) => {
          const selected = same(value, swatch.hex);
          return (
            <button
              key={swatch.hex}
              type="button"
              onClick={() => onChange(swatch.hex)}
              aria-label={swatch.name}
              aria-pressed={selected}
              title={swatch.name}
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--bg-surface)] transition-transform hover:scale-110',
                selected && 'ring-2 ring-[var(--text-primary)]'
              )}
              style={{ backgroundColor: swatch.hex }}
            >
              {selected && <Check className="h-4 w-4 text-[#141414]" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
