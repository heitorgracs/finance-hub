import { getCofrinhoMovement } from './calculations';
import {
  bankText, CARD_BILL_RE, COFRINHO_RE, createCounterpartyReader, getOwnTransferPairs, isOwnBankAccount, isUserSet, isUserSpending, SWEEP_RE,
} from './ownTransfers';
import { getFullPayeeName } from './recurrences';
import type { SetupChoices, TransferChoice } from './setup';
import type { FinanceState, Transaction } from './types';

/** Money between accounts of the user, as the first steps show it. */
export interface SetupTransfer {
  /** Of the half that left, or of the only one known. */
  id: string;
  /** Both halves, when the two are known. */
  ids: string[];
  date: string;
  amount: number;
  from: string;
  to: string;
  /** It already was one before the first steps. */
  isKnown: boolean;
  isOwn: boolean;
}

const SENT_RE = /\b(pix|ted|doc|tev|transf\w*)\b/;

/** What already is a transfer, what the name typed by the user reveals, and what the user said it is. Newest first. */
export function getSetupTransfers(state: FinanceState, userName: string | undefined, own: Readonly<Record<string, boolean>>): SetupTransfer[] {
  const named = userName ? { ...state, preferences: { ...state.preferences, userName } } : state;
  const accounts = new Map(state.accounts.map((a) => [a.id, a]));
  const nameOf = (tx: Transaction) => accounts.get(tx.accountId)?.name ?? '';
  const used = new Set<string>();
  const list: SetupTransfer[] = [];
  const add = (tx: Transaction, ids: string[], isKnown: boolean, from: string, to: string) => {
    ids.forEach((id) => used.add(id));
    list.push({ id: tx.id, ids, date: tx.date, amount: tx.amount, from, to, isKnown, isOwn: own[tx.id] ?? true });
  };
  for (const { out, in: incoming } of getOwnTransferPairs(named)) {
    add(out, [out.id, incoming.id], out.isInternalTransfer && incoming.isInternalTransfer, nameOf(out), nameOf(incoming));
  }
  const read = createCounterpartyReader(named);
  for (const tx of state.transactions) {
    if (used.has(tx.id) || tx.type === 'TRANSFER' || tx.isHiddenFromReports) continue;
    const text = bankText(tx);
    const isOut = tx.type === 'EXPENSE';
    const isBank = isOwnBankAccount(accounts.get(tx.accountId));
    // Card bills, cofrinhos and the sweep of the bank move money too, but have their own places in the app
    const isOther = !isBank || [CARD_BILL_RE, COFRINHO_RE, SWEEP_RE].some((re) => re.test(text)) || getCofrinhoMovement(tx) !== null;
    const isKnown = tx.isInternalTransfer && !isOther;
    const isFound =
      isOut && !tx.isInternalTransfer && !isOther && !tx.reserveUse && !isUserSet(tx, 'isInternalTransfer') && !isUserSpending(tx) &&
      SENT_RE.test(text) && read(text).kind === 'OWNER';
    if (!isKnown && !isFound && own[tx.id] !== true) continue;
    const other = getFullPayeeName(tx);
    add(tx, [tx.id], tx.isInternalTransfer, isOut ? nameOf(tx) : other, isOut ? other : nameOf(tx));
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** Only what changes: the others stay as they are. */
export const getTransferChoices = (list: SetupTransfer[]): TransferChoice[] =>
  list.filter((t) => t.isOwn !== t.isKnown).map(({ ids, isOwn }) => ({ ids, isOwn }));

export function withOwner(choices: SetupChoices, transfers: TransferChoice[], userName: string | undefined): SetupChoices {
  const name = userName?.trim();
  return {
    ...choices,
    ...(transfers.length > 0 ? { transfers } : {}),
    ...(name ? { preferences: { ...choices.preferences, userName: name } } : {}),
  };
}
