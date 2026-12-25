import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { useHoverTip } from '../ui/HoverTip';
import { formatPercent } from '../../utils/format';

/** False on the first paint, so bars drawn with a CSS transition grow in. */
export function useGrown(): boolean {
  const reduced = useReducedMotion();
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return grown || Boolean(reduced);
}

/** The hover tip, which also opens on a tap. */
export function usePressTip() {
  const { bind, show, hide } = useHoverTip();
  const press = useCallback(
    (content: ReactNode | (() => ReactNode)) => ({
      ...bind(content),
      onClick: (e: MouseEvent) => {
        // A click made by the keyboard has no position, and focus already opened the tip
        if (e.detail === 0) return;
        show(typeof content === 'function' ? content() : content, { x: e.clientX, y: e.clientY });
      },
    }),
    [bind, show]
  );
  return { bind, press, show, hide };
}

/** Two decimals below 1%, so a small figure does not read as zero. */
export function percent(value: number, options: { showSign?: boolean; masked?: boolean } = {}): string {
  return formatPercent(value, { ...options, decimals: Math.abs(value) < 1 && value !== 0 ? 2 : 1 });
}
