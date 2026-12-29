/**
 * The tags after another one was chosen where only the first is shown: the others stay.
 * Choosing none ("Sem tag") clears them all.
 */
export function replacePrimaryTag(tagIds: string[], ...chosen: string[]): string[] {
  const next = chosen.filter(Boolean);
  return next.length === 0 ? [] : [...new Set([...next, ...tagIds.slice(1)])];
}
