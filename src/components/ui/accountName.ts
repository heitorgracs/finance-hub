import type { FinancialAccount } from '../../domain/types';
import { resolveInstitutionDisplay } from './InstitutionBadge';

const displayOf = (account: FinancialAccount) =>
  resolveInstitutionDisplay(account.institutionName, account.name, account.type, account.accentColor);

/** Away from its bank's mark, a name used twice needs the bank, or the kind of account. */
export function getAccountName(accounts: readonly FinancialAccount[], account: FinancialAccount): string {
  const { accountLabel, institution } = displayOf(account);
  const same = accounts.filter((a) => a.id !== account.id && displayOf(a).accountLabel === accountLabel);
  if (same.length === 0) return accountLabel;
  if (same.some((a) => displayOf(a).institution !== institution)) return `${accountLabel} (${institution})`;
  return account.type === 'SAVINGS' && same.some((a) => a.type !== 'SAVINGS')
    ? `${accountLabel} (poupança)`
    : accountLabel;
}
