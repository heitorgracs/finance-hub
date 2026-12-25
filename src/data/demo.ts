/** Replaced when Vite builds the app (see vite.config.ts). Absent under Node. */
declare const __FINANCE_HUB_DEMO__: boolean | undefined;

/** Demo mode shows invented data. Only the test suites turn it on. */
export const IS_DEMO = typeof __FINANCE_HUB_DEMO__ !== 'undefined' && __FINANCE_HUB_DEMO__;

/** The month the invented data was written for. */
export const DEMO_MONTH = '2026-12';

/** These ids let the app and the server recognise invented records without loading them. */
export const DEMO_ACCOUNT_IDS: ReadonlySet<string> = new Set([
  'acc-nubank-checking',
  'acc-inter-checking',
  'acc-mp-checking',
  'acc-nubank-card',
  'acc-mp-card',
]);
export const DEMO_RECURRENCE_IDS: ReadonlySet<string> = new Set([
  'rec-salario',
  'rec-aluguel',
  'rec-internet',
  'rec-academia',
  'rec-assinaturas',
  'rec-aporte',
]);
export const DEMO_RULE_IDS: ReadonlySet<string> = new Set([
  'rule-btg-aporte',
  'rule-fatura-interna',
  'rule-delivery',
  'rule-transporte',
  'rule-educacao',
]);

export function hasDemoAccounts(state: { accounts: Array<{ id: string }> }): boolean {
  return state.accounts.some((a) => DEMO_ACCOUNT_IDS.has(a.id));
}
