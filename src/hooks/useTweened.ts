import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

type Ease = (t: number) => number;
/** Starts and stops gently, with no burst in the first instants. */
const calm: Ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

/** How numbers and figures move. CSS bars follow `--pace-change` in tokens.css: keep both equal. */
export const PACE = {
  /** Another month, a filter, a new value. */
  change: { ms: 1200, ease: calm },
  /** Only the first figure after the app opens: whoever opens it wants to read it. */
  open: { ms: 600, ease: calm },
  /**
   * Dragging along the days: follows the hand with a soft delay. A new target keeps the speed it
   * already has instead of starting over; `follow` is how closely it goes after it.
   */
  drag: { ms: 1800, follow: 8 },
} as const;
export type Pace = keyof typeof PACE;

/** The most that one frame moves, in ms: a busy computer makes the movement longer, never a jump. */
const MAX_FRAME = 40;

/** Which of two items is above: 1 when it is `a`. By pair, so that any trade of places takes the whole movement. */
export const orderKey = (a: string, b: string) => `~${a}~${b}`;
const isOrder = (name: string) => name.startsWith('~');

/**
 * Moves a set of named numbers to their new values together. A name that disappears
 * shrinks to zero before leaving, so a figure drawn from the result can grow and shrink.
 * Names from `orderKey` have no zero: they appear as they will be, and stay as they were when they leave.
 * `first` is the pace of the first target only; the ones after it follow `pace`.
 */
export function useTweened(target: ReadonlyMap<string, number>, pace: Pace = 'change', first: Pace = pace): ReadonlyMap<string, number> {
  const reduced = useReducedMotion();
  const [values, setValues] = useState<ReadonlyMap<string, number>>(() =>
    reduced ? target : new Map([...target].map(([key, value]) => [key, isOrder(key) ? value : 0]))
  );
  const current = useRef(values);
  const speeds = useRef(new Map<string, number>());
  const opening = useRef({ target, pace: first });

  useEffect(() => {
    const commit = (next: ReadonlyMap<string, number>) => {
      current.current = next;
      setValues(next);
    };
    if (reduced || document.hidden) {
      speeds.current.clear();
      commit(target);
      return;
    }
    const from = current.current;
    const names = new Set([...from.keys(), ...target.keys()]);
    const how = PACE[target === opening.current.target ? opening.current.pace : pace];
    let last: number | null = null;
    let elapsed = 0;
    /** Time since the last frame. The first one only starts the clock: working out the figure is not part of the movement. */
    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(MAX_FRAME, Math.max(0, now - last));
      last = now;
      elapsed += dt;
      return dt;
    };
    let frame = 0;
    const endOf = (name: string) => target.get(name) ?? (isOrder(name) ? from.get(name)! : 0);
    if ('follow' in how) {
      const chase = (now: number) => {
        const dt = tick(now) / 1000;
        if (elapsed >= how.ms) {
          speeds.current.clear();
          commit(target);
          return;
        }
        // Critically damped spring, solved exactly for the time since the last frame
        const decay = Math.exp(-how.follow * dt);
        const next = new Map<string, number>();
        for (const name of names) {
          const end = endOf(name);
          const gap = (current.current.get(name) ?? (isOrder(name) ? end : 0)) - end;
          const push = ((speeds.current.get(name) ?? 0) + how.follow * gap) * dt;
          speeds.current.set(name, ((speeds.current.get(name) ?? 0) - how.follow * push) * decay);
          next.set(name, end + (gap + push) * decay);
        }
        commit(next);
        frame = requestAnimationFrame(chase);
      };
      frame = requestAnimationFrame(chase);
      return () => cancelAnimationFrame(frame);
    }
    speeds.current.clear();
    const { ms, ease } = how;
    const step = (now: number) => {
      tick(now);
      const t = Math.min(1, elapsed / ms);
      if (t === 1) {
        commit(target);
        return;
      }
      const eased = ease(t);
      const next = new Map<string, number>();
      for (const name of names) {
        const a = from.get(name) ?? (isOrder(name) ? target.get(name)! : 0);
        const b = endOf(name);
        next.set(name, a + (b - a) * eased);
      }
      commit(next);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, pace, reduced]);

  return reduced ? target : values;
}
