import React, { useMemo } from 'react';
import type { MoneyPlace } from '../../domain/stories/accounts';
import { useTweened } from '../../hooks/useTweened';
import { cn, formatBRL } from '../../utils/format';
import { TipContent } from '../ui/HoverTip';
import { useInfoTip } from './useInfoTip';

/** Ink for what can be spent now, the colour of saving for the cofrinhos; each next one lighter. */
export function getPlaceColors(places: MoneyPlace[]): Map<string, string> {
  const colors = new Map<string, string>();
  for (const kind of ['account', 'reserve'] as const) {
    const base = kind === 'account' ? 'var(--text-primary)' : 'var(--semantic-save)';
    const list = places.filter((p) => p.kind === kind);
    list.forEach((place, i) => {
      const strength = list.length === 1 ? 100 : 100 - (i / (list.length - 1)) * 52;
      colors.set(place.id, `color-mix(in srgb, ${base} ${strength}%, var(--bg-canvas))`);
    });
  }
  return colors;
}

export interface MoneyBarProps {
  places: MoneyPlace[];
  colors: ReadonlyMap<string, string>;
  /** Account under the pointer, here or in the list below. */
  focus: string | null;
  onFocus: (accountId: string | null) => void;
  accountName: (accountId: string) => string;
  masked: boolean;
}

/** Where the money is, in one line: every account and cofrinho by its share. */
export function MoneyBar({ places, colors, focus, onFocus, accountName, masked }: MoneyBarProps) {
  const { info } = useInfoTip();
  const target = useMemo(() => new Map(places.map((p) => [p.id, p.amount])), [places]);
  const values = useTweened(target);
  const total = places.reduce((sum, p) => sum + p.amount, 0);
  const share = (amount: number) => {
    const percent = (amount / total) * 100;
    if (percent > 0 && percent < 1) return 'menos de 1%';
    if (percent > 99 && percent < 100) return 'mais de 99%';
    return `${Math.round(percent)}%`;
  };
  const sides = (['account', 'reserve'] as const)
    .map((kind) => {
      const list = places.filter((p) => p.kind === kind);
      return { kind, list, amount: list.reduce((sum, p) => sum + p.amount, 0) };
    })
    .filter((side) => side.list.length > 0);
  if (total <= 0) return null;

  return (
    <figure data-testid="money-bar" data-ref="CON-04" aria-label="Onde está o dinheiro">
      <figcaption className="mb-2.5 flex flex-wrap justify-between gap-x-6 gap-y-1 text-sm text-[var(--text-secondary)]">
        {sides.map((side) => (
          <span key={side.kind}>
            {side.kind === 'account' ? 'Nas contas' : 'Em cofrinhos'}
            <span className="text-[var(--text-tertiary)]"> · {share(side.amount)}</span>
          </span>
        ))}
      </figcaption>
      <div className="flex gap-1.5">
        {sides.map((side) => (
          <div
            key={side.kind}
            style={{ flex: `${side.amount} 1 0%`, minWidth: side.list.length * 8 }}
          >
            <div className="flex h-20 gap-[3px] sm:h-24">
              {side.list.map((place) => {
                const isOn = focus === null || focus === place.accountId;
                const value = values.get(place.id) ?? 0;
                return (
                  <button
                    key={place.id}
                    type="button"
                    aria-label={`${place.label}: ${formatBRL(place.amount, { masked })}`}
                    onPointerEnter={() => onFocus(place.accountId)}
                    style={{ flex: `${Math.max(value, total * 0.001)} 1 0%`, backgroundColor: colors.get(place.id) }}
                    className={cn(
                      'min-w-[5px] origin-bottom transition-[opacity,transform] duration-150 first:rounded-l-[4px] last:rounded-r-[4px] hover:scale-y-[1.06]',
                      !isOn && 'opacity-25'
                    )}
                    {...withLeave(
                      info(
                        <TipContent
                          masked={masked}
                          amount={place.amount}
                          title={place.label}
                          facts={[
                            `${share(place.amount)} do seu dinheiro`,
                            place.kind === 'reserve' && place.rateLabel && `rende ${place.rateLabel}`,
                          ]}
                          note={
                            place.kind === 'reserve'
                              ? `Guardado em ${accountName(place.accountId)}, fora do saldo da conta.`
                              : 'Livre para usar agora.'
                          }
                        />
                      ),
                      () => onFocus(place.accountId),
                      () => onFocus(null)
                    )}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </figure>
  );
}

type TipHandlers = ReturnType<ReturnType<typeof useInfoTip>['info']>;

/** Adds "this one is lit" to the handlers of a tooltip. */
export function withLeave<T extends Omit<TipHandlers, 'onClick'>>(handlers: T, enter: () => void, leave: () => void): T {
  return {
    ...handlers,
    onFocus: (e: React.FocusEvent) => {
      if ((e.target as Element).matches(':focus-visible')) enter();
      handlers.onFocus(e);
    },
    onBlur: () => {
      leave();
      handlers.onBlur();
    },
    onPointerLeave: () => {
      leave();
      handlers.onPointerLeave();
    },
  };
}
