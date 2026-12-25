import type { Transaction } from './types';

/** "T491", or "T491.b" for a part of a divided transaction. */
const CODE = /^T(\d+)(?:\.([a-z]+))?$/;

const numberOf = (code: string) => Number(CODE.exec(code)?.[1] ?? 0);

/** The code typed in a search, or null. "t491" finds the parts of T491 too. */
export function parseCodeSearch(text: string): string | null {
  const [, number, part] = /^t(\d+)(?:\.([a-z]+))?$/i.exec(text.trim()) ?? [];
  return number ? `T${Number(number)}${part ? `.${part.toLowerCase()}` : ''}` : null;
}

export function matchesCode(tx: Transaction, code: string): boolean {
  return tx.code === code || (tx.code?.startsWith(`${code}.`) ?? false);
}

/** a, b… z, aa, ab… */
function partName(index: number): string {
  const rest = Math.floor(index / 26);
  return (rest > 0 ? partName(rest - 1) : '') + String.fromCharCode(97 + (index % 26));
}

/**
 * Writes the permanent code of each transaction on it, and returns the new ones by id.
 * `known` is every code ever given, including those of deleted transactions, so that none is
 * used twice. New ones follow the order of the dates within the same arrival.
 */
export function assignTransactionCodes(
  transactions: Transaction[],
  known: ReadonlyMap<string, string>
): Map<string, string> {
  const added = new Map<string, string>();
  const codeOf = (id: string) => known.get(id) ?? added.get(id);
  const used = new Set(known.values());
  const give = (id: string, code: string) => {
    added.set(id, code);
    used.add(code);
    return code;
  };

  // Data written before there was a list of codes keeps the ones it already shows
  if (known.size === 0) {
    for (const tx of transactions) if (tx.code && CODE.test(tx.code) && !used.has(tx.code)) give(tx.id, tx.code);
  }

  let last = 0;
  for (const code of used) last = Math.max(last, numberOf(code));
  const nextNumber = (id: string) => give(id, `T${(last += 1)}`);
  const nextPart = (id: string, parentId: string) => {
    const root = `T${numberOf(codeOf(parentId) ?? nextNumber(parentId))}`;
    let i = 0;
    while (used.has(`${root}.${partName(i)}`)) i += 1;
    return give(id, `${root}.${partName(i)}`);
  };

  const waiting = transactions
    .filter((tx) => !codeOf(tx.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const tx of waiting) {
    if (tx.splitParentId) nextPart(tx.id, tx.splitParentId);
    else nextNumber(tx.id);
  }
  for (const tx of transactions) tx.code = codeOf(tx.id);
  return added;
}
