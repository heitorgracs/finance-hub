import React, { useCallback, useRef } from 'react';
import { useHoverTip } from '../ui/HoverTip';

export interface ExplainOptions {
  /** What a click does. On touch the first tap explains and the second one acts. */
  action?: () => void;
  /** Tells which element is being explained, so the others can fade. */
  onActive?: (id: string | null) => void;
}

/** Handlers for a button that explains itself by pointer, keyboard and touch. */
export function useExplain() {
  const { bind, show, hide, leave: pointerLeft } = useHoverTip();
  const tapped = useRef<string | null>(null);
  const isTouch = useRef(false);

  return useCallback(
    (id: string, content: () => React.ReactNode, { action, onActive }: ExplainOptions = {}) => {
      const tip = bind(content);
      const leave = () => {
        onActive?.(null);
        hide();
      };
      return {
        onPointerDown: (e: React.PointerEvent) => {
          isTouch.current = e.pointerType === 'touch';
        },
        onPointerMove: (e: React.PointerEvent) => {
          if (e.pointerType === 'touch') return;
          onActive?.(id);
          tip.onPointerMove(e);
        },
        onPointerLeave: () => {
          if (pointerLeft()) onActive?.(null);
        },
        onFocus: (e: React.FocusEvent) => {
          if (!(e.target as Element).matches(':focus-visible')) return;
          onActive?.(id);
          tip.onFocus(e);
        },
        onBlur: () => {
          tapped.current = null;
          leave();
        },
        onClick: (e: React.MouseEvent) => {
          const byTouch = isTouch.current && e.detail > 0;
          if (action && !(byTouch && tapped.current !== id)) {
            tapped.current = null;
            leave();
            action();
            return;
          }
          tapped.current = id;
          onActive?.(id);
          const box = e.currentTarget.getBoundingClientRect();
          show(content(), byTouch ? { x: e.clientX, y: e.clientY } : { x: box.left + box.width / 2, y: box.bottom - 8 });
        },
      };
    },
    [bind, show, hide, pointerLeft]
  );
}
