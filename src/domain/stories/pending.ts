import { runRecentAudit } from '../auditEngine';
import { countSuggested, getTagSuggestions } from '../bankCategories';
import { getPendingTransactions } from '../calculations';
import { getCofrinhoGaps } from '../cofrinhoPayments';
import { getCofrinhosToReview } from '../cofrinhos';
import { getRecurrenceSuggestions } from '../recurrences';
import type { FinanceState } from '../types';

export type PendingId = 'cloud' | 'bank' | 'audit' | 'setup' | 'review' | 'cofrinhos' | 'update' | 'recurrences' | 'tags';

export interface PendingTask {
  id: PendingId;
  label: string;
  /** How many items wait inside it. Absent when it is a single thing to do. */
  count?: number;
  /** Shown in the place of the count. */
  note?: string;
}

/** From here on, spending without a tag leaves the diagram with nothing to tell. */
const MANY_WITHOUT_TAG = 10;

/**
 * Everything that waits for the user, one entry per subject whatever the number of items.
 * First what makes the numbers wrong, then what needs an answer, then the suggestions.
 */
export function getPendingTasks(state: FinanceState, newVersion?: string, cloudFolder?: string | null): PendingTask[] {
  const banks = state.connections.filter((c) => c.status === 'LOGIN_ERROR');
  const audit = runRecentAudit(state).checks.filter((c) => c.status === 'FAIL').length;
  const inSetup = state.setup === 'LATER' || state.setup === 'PENDING';
  const several = (id: PendingId, label: string, count: number): PendingTask[] => (count > 0 ? [{ id, label, count }] : []);
  // The setup asks about recurrences and tags, so they would be the same task twice
  const tags = inSetup ? 0 : countSuggested(getTagSuggestions(state));

  return [
    // The only one about privacy: it comes before any number
    ...(cloudFolder ? [{ id: 'cloud' as const, label: `Tirar o app do ${cloudFolder}` }] : []),
    ...(banks.length === 1
      ? [{ id: 'bank' as const, label: `Entrar de novo: ${banks[0].institutionName}` }]
      : several('bank', 'Entrar de novo nos bancos', banks.length)),
    ...several('audit', 'Ver contas que não fecham', audit),
    ...(inSetup ? [{ id: 'setup' as const, label: 'Terminar os primeiros passos' }] : []),
    ...several('review', 'Confirmar lançamentos', getPendingTransactions(state).length),
    ...several('cofrinhos', 'Conferir cofrinhos', new Set([...getCofrinhosToReview(state).map((c) => c.id), ...getCofrinhoGaps(state).keys()]).size),
    ...(newVersion ? [{ id: 'update' as const, label: 'Atualizar o app', note: newVersion }] : []),
    ...several('recurrences', 'Responder contas fixas', inSetup ? 0 : getRecurrenceSuggestions(state).length),
    ...several('tags', 'Ver tags sugeridas', tags >= MANY_WITHOUT_TAG ? tags : 0),
  ];
}

export const getPendingTitle = (count: number): string =>
  count === 0 ? 'Tudo em dia' : `${count} ${count === 1 ? 'pendência' : 'pendências'}`;
