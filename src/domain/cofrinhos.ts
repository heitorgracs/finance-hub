import { createCofrinhoResolver, getCofrinhoMovement, round2 } from './calculations';
import type { CofrinhoSnapshot, FinanceState } from './types';

/** Ids of the reserves the bank lists now. Null when it lists none, so nothing can be concluded. */
export function getReportedReserves(state: Pick<FinanceState, 'accounts'>): Set<string> | null {
  const ids = state.accounts.flatMap((a) => (a.reserves ?? []).map((r) => r.id));
  return ids.length > 0 ? new Set(ids) : null;
}

export const isReportedByBank = (state: Pick<FinanceState, 'accounts'>, cofrinho: CofrinhoSnapshot): boolean =>
  Boolean(cofrinho.pluggyReserveId && getReportedReserves(state)?.has(cofrinho.pluggyReserveId));

export interface CofrinhoSuccession {
  /** The cofrinho the bank stopped listing. */
  oldId: string;
  /** The one that received its money and that the user has not described yet. */
  newId: string;
  amount: number;
  date: string;
}

/**
 * Cofrinhos that look like the continuation of another: the old one left the bank's list and, on
 * the same day, the same amount went out of it and into the new one. Only a suggestion.
 */
export function getCofrinhoSuccessions(state: FinanceState): CofrinhoSuccession[] {
  const reported = getReportedReserves(state);
  if (!reported) return [];
  const list = state.cofrinhos ?? [];
  const isNew = (c: CofrinhoSnapshot) => c.needsReview && !c.closed && reported.has(c.pluggyReserveId ?? '');
  const isGone = (c: CofrinhoSnapshot) => !c.closed && c.pluggyReserveId && !reported.has(c.pluggyReserveId);
  if (!list.some(isNew) || !list.some(isGone)) return [];

  const resolve = createCofrinhoResolver(list);
  const moves = state.transactions.flatMap((tx) => {
    const movement = getCofrinhoMovement(tx);
    const cofrinho = movement && resolve(movement.rawName);
    return cofrinho ? [{ cofrinho, flow: movement.flow, date: tx.date.slice(0, 10) }] : [];
  });
  const taken = new Set<string>();
  return list.filter(isNew).flatMap((next) => {
    const found = moves
      .filter((m) => m.cofrinho.id === next.id && m.flow > 0)
      .flatMap((into) =>
        moves
          .filter(
            (out) =>
              isGone(out.cofrinho) &&
              !taken.has(out.cofrinho.id) &&
              out.date === into.date &&
              round2(out.flow + into.flow) === 0
          )
          .map((out) => ({ oldId: out.cofrinho.id, newId: next.id, amount: into.flow, date: into.date }))
      );
    if (new Set(found.map((f) => f.oldId)).size !== 1) return [];
    taken.add(found[0].oldId);
    return [found[0]];
  });
}

/** Cofrinhos that wait for the user: new ones, and those the bank stopped listing. */
export const getCofrinhosToReview = (state: Pick<FinanceState, 'cofrinhos'>): CofrinhoSnapshot[] =>
  (state.cofrinhos ?? []).filter((c) => c.needsReview && !c.closed);
