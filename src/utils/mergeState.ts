import type { FinanceState } from '../domain/types';

type Dict = Record<string, unknown>;

const isDict = (value: unknown): value is Dict =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Identity of a list item; null when the list has none and must be merged as one value. */
function getItemKey(item: unknown): string | null {
  if (!isDict(item)) return null;
  if (typeof item.id === 'string') return item.id;
  if (typeof item.merchantKey === 'string') {
    return `${item.merchantKey}|${String(item.transactionType ?? '')}`;
  }
  return null;
}

function indexByKey(list: unknown[]): Map<string, unknown> | null {
  const map = new Map<string, unknown>();
  for (const item of list) {
    const key = getItemKey(item);
    if (key === null || map.has(key)) return null;
    map.set(key, item);
  }
  return map;
}

function mergeLists(base: unknown[], local: unknown[], server: unknown[]): unknown[] {
  const baseByKey = indexByKey(base);
  const localByKey = indexByKey(local);
  const serverByKey = indexByKey(server);
  if (!baseByKey || !localByKey || !serverByKey) return local;

  const merged: unknown[] = [];
  for (const [key, item] of serverByKey) {
    if (localByKey.has(key)) {
      merged.push(mergeValue(baseByKey.get(key), localByKey.get(key), item));
    } else if (!baseByKey.has(key)) {
      merged.push(item); // created on the server
    } // else: deleted here
  }
  // Items missing on the server were created here, unless the base had them (deleted there)
  const created = [...localByKey].filter(([key]) => !serverByKey.has(key) && !baseByKey.has(key));
  const firstKey = localByKey.keys().next().value;
  const createdOnTop = created.some(([key]) => key === firstKey);
  const createdItems = created.map(([, item]) => item);
  return createdOnTop ? [...createdItems, ...merged] : [...merged, ...createdItems];
}

function mergeValue(base: unknown, local: unknown, server: unknown): unknown {
  if (same(local, server)) return local;
  if (same(local, base)) return server;
  if (same(server, base)) return local;
  if (Array.isArray(local) && Array.isArray(server)) {
    return mergeLists(Array.isArray(base) ? base : [], local, server);
  }
  if (isDict(local) && isDict(server)) {
    const baseDict = isDict(base) ? base : {};
    const merged: Dict = {};
    for (const key of new Set([...Object.keys(server), ...Object.keys(local)])) {
      const value = mergeValue(baseDict[key], local[key], server[key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }
  return local;
}

/**
 * Three-way merge: takes from `server` everything that was not changed here since `base`,
 * the last server state this tab knew. When both changed the same field, `local` wins.
 */
export function mergeState(
  base: FinanceState,
  local: FinanceState,
  server: FinanceState
): FinanceState {
  return mergeValue(base, local, server) as FinanceState;
}
