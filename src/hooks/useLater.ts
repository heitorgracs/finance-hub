import { useEffect, useMemo, useState, type DependencyList } from 'react';
import type { FinanceState } from '../domain/types';
import { PACE } from './useTweened';

/** With less than this everything is ready in an instant, and waiting would only make the screen blink. */
const MANY_TRANSACTIONS = 5000;
/** The figure appears and settles first: a long calculation in the middle would stop its movement. */
const WAIT_MS = PACE.open.ms + 200;

const line: (() => void)[] = [];
let timer: number | undefined;

/** One calculation at a time, with room between them for clicks and for drawing. */
function runNext(): void {
  timer = undefined;
  line.shift()?.();
  if (line.length > 0) timer = window.setTimeout(runNext, 30);
}

function joinLine(job: () => void): () => void {
  line.push(job);
  timer ??= window.setTimeout(runNext, WAIT_MS);
  return () => {
    const at = line.indexOf(job);
    if (at >= 0) line.splice(at, 1);
  };
}

/**
 * For what may come after the figure of the month. Null until the first answer; after a change, the
 * last answer stays until the new one. With few transactions it is a plain `useMemo`.
 */
export function useLater<T>(state: FinanceState, calculate: () => T, deps: DependencyList): T | null {
  const canWait = state.transactions.length >= MANY_TRANSACTIONS;
  const now = useMemo(() => (canWait ? null : { value: calculate() }), [state, canWait, ...deps]);
  const [late, setLate] = useState<{ value: T } | null>(null);
  useEffect(() => {
    if (!canWait) {
      setLate(null);
      return;
    }
    return joinLine(() => setLate({ value: calculate() }));
  }, [state, canWait, ...deps]);
  return (now ?? late)?.value ?? null;
}
