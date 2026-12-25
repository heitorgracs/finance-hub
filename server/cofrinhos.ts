import type {
  AccountReserve,
  CofrinhoSnapshot,
  FinanceState,
  FinancialAccount,
} from '../src/domain/types.ts';
import {
  createCofrinhoResolver,
  getCofrinhoMovement,
  round2,
} from '../src/domain/calculations.ts';
import { getCofrinhoSuccessions } from '../src/domain/cofrinhos.ts';
import { isOwnBankAccount, normText } from '../src/domain/ownTransfers.ts';

/** Shown when the bank reports a reserve without its name. It says nothing about identity. */
export const UNNAMED_RESERVE = 'Reserva sem nome';

export const cofrinhoKey = (name: string): string => normText(name).replace(/\s+/g, ' ');

/** Adds names a cofrinho is or was known by, so its older movements keep matching it. */
export function withKnownNames(cofrinho: CofrinhoSnapshot, ...names: string[]): CofrinhoSnapshot {
  const aliases = [...(cofrinho.sourceAliases ?? [])];
  const known = new Set(aliases.map(cofrinhoKey));
  for (const name of names) {
    const key = cofrinhoKey(name);
    if (!key || known.has(key)) continue;
    known.add(key);
    aliases.push(name);
  }
  return aliases.length > 0 ? { ...cofrinho, sourceAliases: aliases } : cofrinho;
}

const isUnnamed = (name: string) => cofrinhoKey(name) === cofrinhoKey(UNNAMED_RESERVE);

/** Same money seen twice: a few days of yield is the only difference expected. */
const isSameBalance = (a: number, b: number) =>
  a > 0 && b > 0 && Math.abs(a - b) <= Math.max(1, Math.min(a, b) * 0.005);

/** Net amount withdrawn from a cofrinho since its balance was last known. */
function withdrawnSince(state: FinanceState, cofrinho: CofrinhoSnapshot): number {
  const resolve = createCofrinhoResolver(state.cofrinhos);
  return round2(
    state.transactions.reduce((total, tx) => {
      if (tx.isHiddenFromReports || tx.date < cofrinho.lastUpdatedDate) return total;
      const movement = getCofrinhoMovement(tx);
      if (!movement || resolve(movement.rawName)?.id !== cofrinho.id) return total;
      return total - movement.flow;
    }, 0)
  );
}

/** Applies the reserves Pluggy just reported to the user's cofrinhos, one to one. */
export function syncCofrinhos(
  state: FinanceState,
  previousAccounts: FinancialAccount[],
  freshAccounts: FinancialAccount[],
  today: string
): { cofrinhos: CofrinhoSnapshot[] | undefined; warnings: string[] } {
  const { cofrinhos: current, accounts: allAccounts } = state;
  const warnings: string[] = [];
  const gone: string[] = [];
  const holders = freshAccounts.filter((a) => (a.reserves?.length ?? 0) > 0);
  if (holders.length === 0) return { cofrinhos: current, warnings };

  const freshIds = new Set(freshAccounts.map((a) => a.id));
  const heldElsewhere = new Set(
    allAccounts.filter((a) => !freshIds.has(a.id)).flatMap((a) => (a.reserves ?? []).map((r) => r.id))
  );
  const reserves = holders.flatMap((a) => a.reserves ?? []);
  const reported = new Set(reserves.map((r) => r.id));
  const wasReported = new Set(previousAccounts.flatMap((a) => (a.reserves ?? []).map((r) => r.id)));
  // Entries this function created for unnamed reserves are matched again from scratch, so one
  // that duplicates a cofrinho the user already had is absorbed by it.
  const list = (current ?? []).filter(
    (c) =>
      !(c.needsReview && c.id === `cof-plg-${c.pluggyReserveId}` && isUnnamed(c.name)) ||
      !reported.has(c.pluggyReserveId!)
  );
  const matched = new Set<number>();
  const pending = new Set(reserves);

  const pass = (matches: (c: CofrinhoSnapshot, r: AccountReserve) => boolean) => {
    for (const reserve of [...pending]) {
      const idx = list.findIndex((c, i) => !matched.has(i) && matches(c, reserve));
      if (idx < 0) continue;
      matched.add(idx);
      pending.delete(reserve);
      const isRenamed =
        !isUnnamed(reserve.name) && cofrinhoKey(list[idx].name) !== cofrinhoKey(reserve.name);
      // Money in it again: it was not over
      if (reserve.amount > 0 && list[idx].closed) list[idx] = { ...list[idx], closed: undefined };
      list[idx] = {
        ...(isRenamed ? withKnownNames(list[idx], list[idx].name, reserve.name) : list[idx]),
        pluggyReserveId: reserve.id,
        currentBalance: reserve.amount,
        lastUpdatedDate: today,
      };
    }
  };
  const canRelink = (c: CofrinhoSnapshot) =>
    !c.pluggyReserveId || (!reported.has(c.pluggyReserveId) && !heldElsewhere.has(c.pluggyReserveId));

  pass((c, r) => c.pluggyReserveId === r.id);
  pass((c, r) => canRelink(c) && cofrinhoKey(c.name) === cofrinhoKey(r.name));
  pass(
    (c, r) =>
      canRelink(c) && (c.sourceAliases ?? []).some((a) => cofrinhoKey(a) === cofrinhoKey(r.name))
  );

  // Without a name, only the balance can tell. Both sides must have a single candidate.
  const byBalance = [...pending].filter((r) => isUnnamed(r.name)).flatMap((reserve) => {
    const candidates = list.filter(
      (c, i) => !matched.has(i) && !c.pluggyReserveId && isSameBalance(c.currentBalance, reserve.amount)
    );
    return candidates.length === 1 ? [{ reserve, cofrinho: candidates[0] }] : [];
  });
  for (const { reserve, cofrinho } of byBalance) {
    if (byBalance.filter((m) => m.cofrinho === cofrinho).length > 1) continue;
    const idx = list.indexOf(cofrinho);
    const { needsReview: _answered, ...known } = cofrinho;
    list[idx] = {
      ...known,
      pluggyReserveId: reserve.id,
      currentBalance: reserve.amount,
      lastUpdatedDate: today,
    };
    matched.add(idx);
    pending.delete(reserve);
  }

  list.forEach((c, i) => {
    if (matched.has(i) || c.closed) return;
    if (!c.pluggyReserveId) {
      // Never linked: we cannot tell whether it is one of the new reserves. Ask, don't erase.
      if (c.needsReview === undefined) list[i] = { ...c, needsReview: true };
    } else if (!heldElsewhere.has(c.pluggyReserveId) && c.currentBalance !== 0) {
      if (withdrawnSince(state, c) >= round2(c.currentBalance - 0.05)) {
        list[i] = { ...c, currentBalance: 0, lastUpdatedDate: today };
      } else if (wasReported.has(c.pluggyReserveId) || c.needsReview === undefined) {
        // Gone from the answer without the money leaving it: ask once, don't erase.
        list[i] = { ...c, needsReview: true };
        gone.push(c.id);
      }
    }
  });

  const created = new Set<string>();
  for (const reserve of pending) {
    if (reserve.amount === 0) continue;
    list.push({
      id: `cof-plg-${reserve.id}`,
      name: reserve.name,
      rateLabel: '',
      currentBalance: reserve.amount,
      lastUpdatedDate: today,
      pluggyReserveId: reserve.id,
      needsReview: true,
    });
    created.add(`cof-plg-${reserve.id}`);
  }

  const successions = getCofrinhoSuccessions({ ...state, cofrinhos: list });
  const nameOf = (id: string) => list.find((c) => c.id === id)?.name;
  for (const { oldId, newId } of successions) {
    if (!gone.includes(oldId) && !created.has(newId)) continue;
    warnings.push(
      `${nameOf(oldId)} parece ter virado ${nameOf(newId)}. Confira em Rendimentos para juntar os dois.`
    );
  }
  for (const id of gone) {
    if (successions.some((s) => s.oldId === id)) continue;
    warnings.push(`${nameOf(id)}: o banco não informa mais este cofrinho. O saldo anterior foi mantido.`);
  }
  return { cofrinhos: list, warnings };
}

/**
 * Makes `addedId` the continuation of `keptId`: one entry with the owner, rate and purpose of the
 * old one, the name and balance of the new one, and the movements of both.
 */
export function joinCofrinhos(list: CofrinhoSnapshot[], keptId: string, addedId: string): CofrinhoSnapshot[] {
  const kept = list.find((c) => c.id === keptId)!;
  const added = list.find((c) => c.id === addedId)!;
  const { needsReview: _answered, closed: _closed, ...known } = kept;
  const joined: CofrinhoSnapshot = {
    ...withKnownNames(known, kept.name, ...(kept.sourceAliases ?? []), added.name, ...(added.sourceAliases ?? [])),
    name: isUnnamed(added.name) ? kept.name : added.name,
    currentBalance: added.currentBalance,
    lastUpdatedDate: added.lastUpdatedDate,
    pluggyReserveId: added.pluggyReserveId,
    joined: { before: kept, other: added },
  };
  return list.flatMap((c) => (c.id === addedId ? [] : [c.id === keptId ? joined : c]));
}

/** Undoes the last join. The bank's balance stays with the cofrinho it belongs to. */
export function separateCofrinho(list: CofrinhoSnapshot[], id: string): CofrinhoSnapshot[] {
  return list.flatMap((c) => {
    if (c.id !== id || !c.joined) return [c];
    const { before, other } = c.joined;
    const { currentBalance, lastUpdatedDate, pluggyReserveId } = c;
    return [before, { ...other, currentBalance, lastUpdatedDate, pluggyReserveId, needsReview: true }];
  });
}

/** `reservesBalance` only ever counts the user's own cofrinhos, never the gross Pluggy total. */
export function recomputeReserves(
  accounts: FinancialAccount[],
  cofrinhos: CofrinhoSnapshot[] | undefined
): FinancialAccount[] {
  if (!cofrinhos || cofrinhos.length === 0) return accounts;
  const banks = accounts.filter(isOwnBankAccount);
  const fallback =
    banks.find((a) => a.type === 'CHECKING' && a.institutionName === 'Mercado Pago') ??
    banks.find((a) => (a.reserves?.length ?? 0) > 0) ??
    banks.find((a) => a.reservesBalance > 0);
  const holderOf = (c: CofrinhoSnapshot) =>
    banks.find((a) => a.reserves?.some((r) => r.id === c.pluggyReserveId)) ?? fallback;

  return accounts.map((acc) => {
    if (acc.id !== fallback?.id && !(acc.reserves?.length ?? 0)) return acc;
    const own = cofrinhos.filter((c) => !c.excludeFromTotals && !c.closed && holderOf(c)?.id === acc.id);
    const total = own.reduce((sum, c) => sum + c.currentBalance, 0);
    // While one of them is not linked to a reserve it may be the same money as another entry:
    // never show more than the bank reports.
    const reported = (acc.reserves ?? []).reduce((sum, r) => sum + r.amount, 0);
    const others = cofrinhos
      .filter((c) => c.excludeFromTotals && acc.reserves?.some((r) => r.id === c.pluggyReserveId))
      .reduce((sum, c) => sum + c.currentBalance, 0);
    const mayRepeat = Boolean(acc.reserves?.length) && own.some((c) => !c.pluggyReserveId);
    return {
      ...acc,
      reservesBalance: round2(mayRepeat ? Math.min(total, reported - others) : total),
      reservesCount: own.length,
    };
  });
}

export function withOwnReserves(state: FinanceState): FinanceState {
  return { ...state, accounts: recomputeReserves(state.accounts, state.cofrinhos) };
}
