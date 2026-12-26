import React, { useMemo } from 'react';
import { useTweened } from '../../hooks/useTweened';
import { formatBRL } from '../../utils/format';
import { splitLines } from '../../domain/narrative';
import { HeadlineLine, InlineFigure } from '../ui/PageHeader';
import { usePressTip } from './hooks';

type Part = string | { value: string; amount: number };

export interface SentenceFigure {
  color: string;
  tip?: () => React.ReactNode;
  onClick?: () => void;
  testId?: string;
}

interface SentenceProps {
  parts: Part[];
  figures?: Partial<Record<string, SentenceFigure>>;
  /** For large type: figures without the underline. */
  plain?: boolean;
  masked: boolean;
}

/** A sentence whose figures count up and explain themselves. */
export function Sentence(props: SentenceProps) {
  return props.plain ? <SentenceLines {...props} /> : <SentenceText {...props} />;
}

function SentenceLines(props: SentenceProps) {
  // The same lines while the sentence is the same: a new list would restart the count
  const lines = useMemo(() => splitLines(props.parts), [props.parts]);
  return (
    <>
      {lines.map((parts, i) => (
        <React.Fragment key={i}>
          {i > 0 && ' '}
          <HeadlineLine>
            <SentenceText {...props} parts={parts} />
          </HeadlineLine>
        </React.Fragment>
      ))}
    </>
  );
}

function SentenceText({ parts, figures = {}, plain = false, masked }: SentenceProps) {
  const { bind, press, hide } = usePressTip();
  const target = useMemo(
    () => new Map(parts.flatMap((p) => (typeof p === 'string' ? [] : [[p.value, p.amount] as const]))),
    [parts]
  );
  const values = useTweened(target);

  return (
    <>
      {parts.map((part, i) => {
        // Punctuation right after a figure stays on its line
        if (typeof part === 'string') {
          const own = i > 0 && /^[.,]/.test(part) ? part.slice(1) : part;
          // And a short word before a figure goes to the next line with it
          return own.replace(/(^|\s)(\S{1,3}) $/, '$1$2\u00a0');
        }
        const next = parts[i + 1];
        const mark = typeof next === 'string' && /^[.,]/.test(next) ? next[0] : '';
        const text = formatBRL(values.get(part.value) ?? 0, { masked });
        const figure = figures[part.value];
        const onClick = figure?.onClick;
        const handlers = !figure?.tip ? {} : onClick ? bind(figure.tip) : press(figure.tip);
        return (
          <span key={part.value} className="whitespace-nowrap tabular-nums">
            {figure && !plain ? (
              <InlineFigure
                color={figure.color}
                data-testid={figure.testId}
                {...handlers}
                {...(onClick && {
                  onClick: () => {
                    hide();
                    onClick();
                  },
                })}
              >
                {text}
              </InlineFigure>
            ) : (
              <span
                data-testid={figure?.testId}
                className="font-normal"
                {...(figure?.tip && { tabIndex: 0, ...handlers })}
              >
                {text}
              </span>
            )}
            {mark}
          </span>
        );
      })}
    </>
  );
}
