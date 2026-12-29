import { useMemo, useState } from 'react';
import { ChevronDown, Database, Lock, Monitor, User } from 'lucide-react';
import { KEPT_HERE, SOURCES } from '../../domain/stories/privacy';
import { useTweened } from '../../hooks/useTweened';
import { cn } from '../../utils/format';

/** Measures of the drawing. The box on the right has the same height, so that each branch meets its own line. */
const HEIGHT = 368;
const ROW = HEIGHT / SOURCES.length;
const BAND = 44;
const TOP = (HEIGHT - BAND * SOURCES.length) / 2;
/** Room of the title of the box, above the lines. */
const HEAD = 72;
const TALL = 'h-[368px] short:h-[308px]';
const ICONS = [Database, User, Lock];

const lineHeight = (lines: number) => (HEIGHT - HEAD) / lines;
const percent = (value: number) => `${(value / HEIGHT) * 100}%`;
const band = (from: number, to: number, size: number) =>
  `M0 ${from} C170 ${from} 150 ${to} 320 ${to} H400 V${to + size} H320 C150 ${to + size} 170 ${from + size} 0 ${from + size} Z`;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** One text is almost gone when the other arrives: never read one over the other, never an empty box. */
const textOpacity = (share: number) => clamp(share * 1.7 - 0.7);

const startOf = (index: number) => ROW * index + (ROW - BAND) / 2;
const endOf = (index: number) => TOP + BAND * index;

/** One source: whole while nobody points at it, and parting into a branch for each line as `share` goes from 0 to 1. */
function Band({ index, share, others }: { index: number; share: number; others: number }) {
  const { brings } = SOURCES[index];
  const calm = mix(0.6 - index * 0.095, 0.05, others);
  // At the very end the branches touch, and only thin lines between them would show
  if (share < 0.004) return <path d={band(startOf(index), endOf(index), BAND)} fill="var(--semantic-income)" opacity={calm} />;
  const size = BAND / brings.length;
  return brings.map((item, i) => {
    const line = HEAD + (i + 0.5) * lineHeight(brings.length) - size / 2;
    return (
      <path
        key={item.name}
        d={band(startOf(index) + size * i, mix(endOf(index) + size * i, line, share), size)}
        fill="var(--semantic-income)"
        opacity={mix(calm, 0.85 - i * 0.13, share)}
      />
    );
  });
}

function Stored({ index, share }: { index: number; share: number }) {
  const { brings } = SOURCES[index];
  const height = lineHeight(brings.length);
  return (
    <dl style={{ opacity: textOpacity(share) }}>
      {brings.map((item, i) => (
        <div key={item.name} className="absolute inset-x-0 flex items-center justify-between gap-6 px-7" style={{ top: percent(HEAD + i * height), height: percent(height) }}>
          <span aria-hidden className="absolute inset-x-7 top-0 border-t border-[var(--border-subtle)]" />
          <span aria-hidden className="absolute left-0 hidden w-[5px] bg-[var(--semantic-income)] lg:block" style={{ height: (BAND / brings.length) * 1.7 }} />
          <dt className="text-[17px] font-medium">{item.name}</dt>
          <dd className="text-sm text-[var(--text-secondary)]">{item.kept}</dd>
        </div>
      ))}
    </dl>
  );
}

function ThisComputer({ open, onOpen }: { open: number | null; onOpen: (index: number | null) => void }) {
  return (
    <div className="px-7 py-6 short:py-4">
      <h2 className="flex items-center gap-2.5 text-xl font-medium"><Monitor aria-hidden className="h-5 w-5" />Este computador</h2>
      <div className="mt-4 short:mt-2">
        {KEPT_HERE.map(({ title, text, more }, i) => {
          const Icon = ICONS[i];
          const isOpen = open === i;
          return (
            <button
              key={title}
              type="button"
              aria-expanded={isOpen}
              onClick={() => onOpen(isOpen ? null : i)}
              className={cn(
                'group flex w-full items-start gap-4 border-t border-[var(--border-subtle)] text-left',
                open === null ? 'py-5 short:py-4' : 'py-3.5 short:py-2.5'
              )}
            >
              <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
              <span className="min-w-0 flex-1">
                <span className={cn('block font-semibold', open !== null && !isOpen && 'text-[var(--text-secondary)]')}>{title}</span>
                {(open === null || isOpen) && <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">{text}</span>}
                {isOpen && <span className="mt-2.5 block text-sm leading-relaxed">{more}</span>}
              </span>
              <ChevronDown aria-hidden className={cn('mt-1 h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform group-hover:text-[var(--text-primary)]', isOpen && 'rotate-180')} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** What the app reads outside and where it is kept. Pointing at a source shows its data arriving in the database. */
export function WelcomeFlow() {
  const [active, setActive] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  // The same movement of the month diagram under the hand: a new source keeps the speed of the one before
  const target = useMemo(() => new Map(SOURCES.map((source, i) => [source.name as string, active === i ? 1 : 0])), [active]);
  const moving = useTweened(target, 'drag');
  const shares = SOURCES.map((source) => clamp(moving.get(source.name) ?? 0));
  const total = clamp(shares.reduce((sum, share) => sum + share, 0));
  const othersOf = (index: number) => clamp(total - shares[index]);

  return (
    <div data-testid="data-promises" data-ref="GER-15.c" className="grid items-center gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
      <div className="flex items-center" onMouseLeave={() => setActive(null)}>
        <ul className={cn('flex w-[270px] shrink-0 flex-col xl:w-[290px]', TALL)}>
          {SOURCES.map((source, i) => (
            <li key={source.name} className="min-h-0 flex-1">
              <button
                type="button"
                aria-expanded={active === i}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(i)}
                className="flex h-full w-full cursor-default flex-col justify-center text-left"
                style={{ opacity: mix(1, 0.4, othersOf(i)) }}
              >
                <span className="font-semibold">{source.name}</span>
                <span className="text-xs text-[var(--text-secondary)]">{source.what}</span>
              </button>
            </li>
          ))}
        </ul>
        <svg viewBox={`0 0 400 ${HEIGHT}`} preserveAspectRatio="none" className={cn('hidden min-w-0 flex-1 lg:block', TALL)} aria-hidden="true">
          {SOURCES.map((source, i) => (
            <g key={source.name} data-source={source.name}>
              <Band index={i} share={shares[i]} others={othersOf(i)} />
            </g>
          ))}
          {/* Where the mouse finds each source: still, whatever the drawing is doing */}
          {SOURCES.map((source, i) => (
            <path key={source.name} d={band(startOf(i), endOf(i), BAND)} fill="transparent" onMouseEnter={() => setActive(i)} />
          ))}
        </svg>
      </div>
      <div className={cn('relative overflow-hidden rounded-[20px] border border-[var(--border-strong)] bg-[var(--bg-surface)]', TALL)}>
        {/* Kept for the Tab key, which goes from the last source into it */}
        <div className={cn(active !== null && 'pointer-events-none')} style={{ opacity: textOpacity(1 - total) }}>
          <ThisComputer open={open} onOpen={setOpen} />
        </div>
        {total > 0 && (
          <div data-testid="welcome-stored" className="pointer-events-none absolute inset-0">
            <h2 className="absolute inset-x-7 top-0 flex items-center gap-2.5 text-xl font-medium" style={{ height: percent(HEAD), opacity: textOpacity(total) }}>
              <Database aria-hidden className="h-5 w-5" />Banco de dados local
            </h2>
            {SOURCES.map((source, i) => shares[i] > 0 && <Stored key={source.name} index={i} share={shares[i]} />)}
          </div>
        )}
      </div>
    </div>
  );
}
