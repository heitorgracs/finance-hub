import type React from 'react';
import { useCallback } from 'react';
import { useHoverTip } from '../ui/HoverTip';

/**
 * Tooltips that also open by touch. `info` is for something that only explains itself: a tap
 * opens it. `action` is for something that also does something: the tip leaves on click.
 */
export function useInfoTip() {
  const { bind, show, hide } = useHoverTip();
  const info = useCallback(
    (content: React.ReactNode | (() => React.ReactNode)) => ({
      ...bind(content),
      onClick: (e: React.MouseEvent) => {
        const box = e.currentTarget.getBoundingClientRect();
        const byPointer = e.clientX > 0 || e.clientY > 0;
        show(
          typeof content === 'function' ? content() : content,
          byPointer ? { x: e.clientX, y: e.clientY } : { x: box.left + box.width / 2, y: box.bottom - 8 }
        );
      },
    }),
    [bind, show]
  );
  const action = useCallback(
    (content: React.ReactNode, onClick: () => void) => ({
      ...bind(content),
      onClick: () => {
        hide();
        onClick();
      },
    }),
    [bind, hide]
  );
  return { bind, show, hide, info, action };
}
