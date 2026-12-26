import React, { useMemo } from 'react';
import type { StoryPart } from '../../domain/stories/accounts';
import { useTweened } from '../../hooks/useTweened';
import { cn, formatBRL } from '../../utils/format';
import { splitLines } from '../../domain/narrative';
import { HeadlineLine, InlineFigure } from '../ui/PageHeader';
import { useInfoTip } from './useInfoTip';

export interface StoryFigure {
  color?: string;
  active?: boolean;
  /** Why the number is what it is. */
  tip?: React.ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  testId?: string;
}

export interface StoryProps {
  parts: StoryPart[];
  /** What each figure explains and does. Figures without an entry are plain text. */
  figures?: Partial<Record<string, StoryFigure>>;
  masked: boolean;
  /** In a headline the figure is heavier than the words, not underlined in a colour. */
  headline?: boolean;
}

/** A sentence whose numbers count up to their value and explain themselves. */
export function Story(props: StoryProps) {
  return props.headline ? <StoryLines {...props} /> : <StoryText {...props} />;
}

function StoryLines(props: StoryProps) {
  // The same lines while the sentence is the same: a new list would restart the count
  const lines = useMemo(() => splitLines(props.parts), [props.parts]);
  return (
    <>
      {lines.map((parts, i) => (
        <React.Fragment key={i}>
          {i > 0 && ' '}
          <HeadlineLine>
            <StoryText {...props} parts={parts} />
          </HeadlineLine>
        </React.Fragment>
      ))}
    </>
  );
}

function StoryText({ parts, figures = {}, masked, headline }: StoryProps) {
  const { info, action } = useInfoTip();
  const key = JSON.stringify(parts.map((p) => (typeof p === 'string' ? 0 : [p.figure, p.amount])));
  // The sentence is rebuilt on every render; the animation restarts only when a number changes
  const target = useMemo(
    () => new Map(parts.flatMap((p) => (typeof p === 'string' ? [] : [[p.figure, p.amount] as const]))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
  const values = useTweened(target);

  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === 'string') {
          // Punctuation right after a figure stays on its line
          return i > 0 && typeof parts[i - 1] !== 'string' && /^[.,]/.test(part) ? part.slice(1) : part;
        }
        const next = parts[i + 1];
        const mark = typeof next === 'string' && /^[.,]/.test(next) ? next[0] : '';
        const value = values.get(part.figure) ?? 0;
        const text = part.count ? Math.round(value) : formatBRL(value, { masked });
        const figure = figures[part.figure];
        if (!figure) {
          return (
            <span key={part.figure} className="whitespace-nowrap tabular-nums">
              <span className={cn(headline && 'font-medium')}>{text}</span>
              {mark}
            </span>
          );
        }
        const tip = figure.tip ? (figure.onClick ? action(figure.tip, figure.onClick) : info(figure.tip)) : {};
        return (
          <span key={part.figure} className="whitespace-nowrap">
            <InlineFigure
              color={figure.color ?? 'var(--border-strong)'}
              active={figure.active}
              aria-label={figure.ariaLabel}
              aria-pressed={figure.active === undefined ? undefined : figure.active}
              data-testid={figure.testId}
              onClick={figure.onClick}
              className={headline ? 'border-b-[3px] font-medium' : undefined}
              {...tip}
            >
              {text}
            </InlineFigure>
            {mark}
          </span>
        );
      })}
    </>
  );
}
