import { createCofrinhoResolver, getCofrinhoMoves, round2 } from './calculations';
import { normText } from './ownTransfers';
import { groupBy } from './stateCache';
import type { CofrinhoSnapshot, FinanceState } from './types';

/** Shown when the bank reports a reserve without its name. It says nothing about identity. */
export const UNNAMED_RESERVE = 'Reserva sem nome';
export const MAX_COFRINHO_NAME = 60;

export const cofrinhoKey = (name: string): string => normText(name).replace(/\s+/g, ' ');
export const isUnnamed = (name: string): boolean => cofrinhoKey(name) === cofrinhoKey(UNNAMED_RESERVE);

/** Adds names a cofrinho is or was known by, so its older movements keep matching it. */
export function withKnownNames(cofrinho: CofrinhoSnapshot, ...names: string[]): CofrinhoSnapshot {
  const aliases = [...(cofrinho.sourceAliases ?? [])];
  const known = new Set(aliases.map(cofrinhoKey));
  for (const name of names) {
    const key = cofrinhoKey(name);
    if (!key || isUnnamed(name) || known.has(key)) continue;
    known.add(key);
    aliases.push(name);
  }
  return aliases.length > 0 ? { ...cofrinho, sourceAliases: aliases } : cofrinho;
}

/** With a new name, still known by the old one. An empty name changes nothing. */
export function renameCofrinho(cofrinho: CofrinhoSnapshot, name: string): CofrinhoSnapshot {
  const next = name.trim();
  if (!next || next === cofrinho.name) return cofrinho;
  const isSame = cofrinhoKey(next) === cofrinhoKey(cofrinho.name);
  return { ...(isSame ? cofrinho : withKnownNames(cofrinho, cofrinho.name, next)), name: next };
}

/** Who else has this name. Movements are matched by name, so sharing one would mix two histories. */
export const getNameOwner = (list: readonly CofrinhoSnapshot[], id: string, name: string): CofrinhoSnapshot | undefined =>
  list.find((c) => c.id !== id && [c.name, ...(c.sourceAliases ?? [])].some((n) => cofrinhoKey(n) === cofrinhoKey(name)));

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
  const moves = getCofrinhoMoves(state).flatMap(({ tx, movement }) => {
    const cofrinho = resolve(movement.rawName);
    return cofrinho ? [{ cofrinho, flow: movement.flow, date: tx.date.slice(0, 10) }] : [];
  });
  const byDay = groupBy(moves, (m) => m.date);
  const taken = new Set<string>();
  return list.filter(isNew).flatMap((next) => {
    const found = moves
      .filter((m) => m.cofrinho.id === next.id && m.flow > 0)
      .flatMap((into) =>
        byDay
          .get(into.date)!
          .filter(
            (out) =>
              isGone(out.cofrinho) &&
              !taken.has(out.cofrinho.id) &&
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
