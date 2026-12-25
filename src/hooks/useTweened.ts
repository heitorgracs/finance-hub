import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

type Ease = (t: number) => number;
/** Starts and stops gently, with no burst in the first instants. */
const calm: Ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

/** How numbers and figures move. CSS bars follow `--pace-change` in tokens.css: keep both equal. */
export const PACE = {
  /** Another month, a filter, a new value. */
  change: { ms: 1200, ease: calm },
  /**
   * Dragging along the days: follows the hand with a soft delay. A new target keeps the speed it
   * already has instead of starting over; `follow` is how closely it goes after it.
   */
  drag: { ms: 1800, follow: 8 },
} as const;
export type Pace = keyof typeof PACE;

export const placeKey = (id: string) => `~${id}`;
const isPlace = (name: string) => name.startsWith('~');

/**
 * Moves a set of named numbers to their new values together. A name that disappears
 * shrinks to zero before leaving, so a figure drawn from the result can grow and shrink.
 * Names from `placeKey` hold a position in a list, which has no zero: it appears where it
 * belongs, and one that leaves gives way to whoever takes its place.
 */
export function useTweened(target: ReadonlyMap<string, number>, pace: Pace = 'change'): ReadonlyMap<string, number> {
  const reduced = useReducedMotion();
  const [values, setValues] = useState<ReadonlyMap<string, number>>(() =>
    reduced ? target : new Map([...target].map(([key, value]) => [key, isPlace(key) ? value : 0]))
  );
  const current = useRef(values);
  const speeds = useRef(new Map<string, number>());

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
    const how = PACE[pace];
    const start = performance.now();
    let frame = 0;
    const endOf = (name: string) => target.get(name) ?? (isPlace(name) ? from.get(name)! + 0.5 : 0);
    if ('follow' in how) {
      let last = start;
      const chase = (now: number) => {
        if (now - start >= how.ms) {
          speeds.current.clear();
          commit(target);
          return;
        }
        // Critically damped spring, solved exactly for the time since the last frame
        const dt = Math.max(0, now - last) / 1000;
        last = now;
        const decay = Math.exp(-how.follow * dt);
        const next = new Map<string, number>();
        for (const name of names) {
          const end = endOf(name);
          const gap = (current.current.get(name) ?? (isPlace(name) ? end : 0)) - end;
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
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      if (t === 1) {
        commit(target);
        return;
      }
      const eased = ease(t);
      const next = new Map<string, number>();
      for (const name of names) {
        const a = from.get(name) ?? (isPlace(name) ? target.get(name)! : 0);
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
