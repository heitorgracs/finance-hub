import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import { GUIDE } from '../../domain/stories/guide';
import type { RouteId } from '../../domain/types';
import { Button } from '../ui/DataTableControls';
import { EASE_OUT_EXPO } from '../ui/MotionPrimitives';

const WIDTH = 360;
const GAP = 14;
const PAD = 8;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const findRef = (refs: string[]): HTMLElement | null => {
  for (const code of refs) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-ref="${code}"]`)) {
      const box = el.getBoundingClientRect();
      if (box.width > 2 && box.height > 2) return el;
    }
  }
  return null;
};

/** Points at the elements of the open screen, one at a time. Mounted only while it is open. */
export function ScreenGuide({ route, onClose }: { route: RouteId; onClose: () => void }) {
  const reduced = useReducedMotion();
  // An element may be missing, such as the cards of somebody who has none
  const steps = useMemo(() => GUIDE[route].filter((step) => findRef(step.refs)), [route]);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardHeight, setCardHeight] = useState(190);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const isLast = index >= steps.length - 1;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!step) return;
    const el = findRef(step.refs);
    if (!el) return;
    if (!el.closest('header')) {
      // Below the menu, with room for the text
      const top = el.getBoundingClientRect().top;
      window.scrollTo({ top: Math.max(0, window.scrollY + top - 150), behavior: 'instant' });
    }
    const measure = () => {
      const r = el.getBoundingClientRect();
      const top = Math.max(4, r.top - PAD);
      const bottom = Math.min(window.innerHeight - 4, r.bottom + PAD);
      const left = Math.max(4, r.left - PAD);
      const right = Math.min(document.documentElement.clientWidth - 4, r.right + PAD);
      setBox({ left, top, width: right - left, height: Math.max(0, bottom - top) });
      if (card.current) setCardHeight(card.current.offsetHeight);
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step]);

  const shown = box !== null;
  useEffect(() => {
    [...(card.current?.querySelectorAll('button') ?? [])].at(-1)?.focus({ preventScroll: true });
  }, [index, shown]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, steps.length - 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
      else if (e.key === 'Tab') {
        const buttons = [...(card.current?.querySelectorAll('button') ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, steps.length]);

  useEffect(() => {
    if (steps.length === 0) onClose();
  }, [steps.length, onClose]);

  if (!step || !box) return null;

  const below = box.top + box.height + GAP;
  const above = box.top - GAP - cardHeight;
  const top = below + cardHeight < window.innerHeight - 8 ? below : above > 8 ? above : window.innerHeight - cardHeight - 16;
  const left = Math.max(16, Math.min(box.left, document.documentElement.clientWidth - WIDTH - 16));
  const transition = { duration: reduced ? 0 : 0.45, ease: EASE_OUT_EXPO };

  return createPortal(
    <div className="fixed inset-0 z-[70]" data-testid="screen-guide" onClick={onClose}>
      <motion.div
        aria-hidden
        initial={false}
        animate={{ ...box }}
        transition={transition}
        className="pointer-events-none fixed rounded-[12px] outline outline-2 outline-[var(--accent)]"
        style={{ boxShadow: '0 0 0 200vmax rgb(0 0 0 / 0.55)' }}
      />
      <motion.div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label="Guia desta tela"
        data-ref="GER-17"
        initial={false}
        animate={{ left, top }}
        transition={transition}
        onClick={(e) => e.stopPropagation()}
        style={{ position: 'fixed', width: WIDTH }}
        className="rounded-[18px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-popover)]"
      >
        <div aria-live="polite">
          <p className="font-semibold">{step.title}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">{step.text}</p>
        </div>
        <div className="mt-5 flex items-center justify-between">
          <span className="text-[13px] tabular-nums text-[var(--text-tertiary)]">
            {index + 1} de {steps.length}
          </span>
          <span className="flex gap-2">
            {index > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setIndex(index - 1)}>
                Voltar
              </Button>
            )}
            {!isLast && index === 0 && (
              <Button variant="ghost" size="sm" onClick={onClose}>
                Fechar
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => (isLast ? onClose() : setIndex(index + 1))}>
              {isLast ? 'Pronto' : 'Próximo'}
            </Button>
          </span>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}
