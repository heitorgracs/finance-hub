import {
  classifyMonthTransactions,
  createCofrinhoResolver,
  getCofrinhoMovement,
  getCofrinhoOwner,
  getCoverOwner,
  getMonthlySummary,
  round2,
} from './calculations';
import { todayIso } from './localDate';
import type { FinanceState, Transaction } from './types';

export interface ReconciliationPart {
  id: 'CARD_TIMING' | 'DEBT_PAID' | 'THIRD_PARTY' | 'UNPAIRED_INTERNAL' | 'HIDDEN' | 'ACCOUNTS_CHANGE';
  /** Short PT-BR sentence ready for the screen. */
  label: string;
  /** Signed; positive raises the month's leftover. */
  amount: number;
  transactionIds: string[];
}

/** Explains the month's leftover: sum(parts) + unexplained === leftover. */
export interface CashReconciliation {
  month: string;
  leftover: number;
  parts: ReconciliationPart[];
  unexplained: number;
}

const PAIR_TOLERANCE = 0.05;
const PAIR_MAX_DAYS = 2;

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Change a transaction causes in the balance of its bank account. */
export function getBankCashEffect(tx: Transaction): number {
  const movement = getCofrinhoMovement(tx);
  if (movement) return round2(-movement.flow);
  const amount = round2(tx.amount);
  if (tx.type === 'INCOME') return amount;
  if (tx.type === 'EXPENSE') return -amount;
  // TRANSFER has no direction of its own: money out unless the text says otherwise.
  const comesIn =
    tx.cashFlowCategory === 'RESGATE' ||
    /\b(recebid[ao]|resgate|deposito)\b/.test(normalize(tx.description));
  return comesIn ? amount : -amount;
}

export function daysBetween(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${dateB.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? Infinity : Math.abs(a - b) / 86_400_000;
}

const isInternal = (tx: Transaction) =>
  tx.isInternalTransfer || tx.cashFlowCategory === 'INTERNAL';

/** Two halves of one movement: opposite directions, same amount, close dates. */
function isPair(a: Transaction, b: Transaction): boolean {
  return (
    Math.abs(a.amount - b.amount) <= PAIR_TOLERANCE + 1e-9 &&
    daysBetween(a.date, b.date) <= PAIR_MAX_DAYS
  );
}

/** Takes from `candidates` the first match of each item and returns the matched ids of both sides. */
function matchOneToOne(items: Transaction[], candidates: Transaction[]): Set<string> {
  const matched = new Set<string>();
  for (const item of items) {
    const match = candidates
      .filter((c) => c.accountId !== item.accountId && !matched.has(c.id) && isPair(item, c))
      .sort((a, b) => daysBetween(a.date, item.date) - daysBetween(b.date, item.date))[0];
    if (!match) continue;
    matched.add(item.id);
    matched.add(match.id);
  }
  return matched;
}

/**
 * The leftover and the change in the bank accounts are two views of the same month.
 * Each part is summed from the transactions that enter one view and not the other;
 * `unexplained` is whatever is left, so a hole in the data cannot hide.
 */
export function getCashReconciliation(
  state: FinanceState,
  month: string,
  today: string = todayIso()
): CashReconciliation {
  const { depoisDeInvestir: leftover } = getMonthlySummary(state, month, today);
  const accountType = new Map(state.accounts.map((a) => [a.id, a.type]));
  const isCard = (tx: Transaction) => accountType.get(tx.accountId) === 'CREDIT_CARD';
  const isBank = (tx: Transaction) => accountType.has(tx.accountId) && !isCard(tx);
  const resolveCofrinho = createCofrinhoResolver(state.cofrinhos);

  const totals = new Map<ReconciliationPart['id'], { amount: number; ids: string[] }>();
  const add = (id: ReconciliationPart['id'], amount: number, txId: string | null) => {
    const part = totals.get(id) ?? { amount: 0, ids: [] };
    part.amount = round2(part.amount + amount);
    if (txId) part.ids.push(txId);
    totals.set(id, part);
  };

  const owners = new Set<string>();
  // Card purchases lower the leftover on the purchase; the bank only on the payment.
  const reported = new Set<string>();
  for (const { tx, kind, amount, covered = 0 } of classifyMonthTransactions(state, month)) {
    reported.add(tx.id);
    // Someone else's share left the user's account but not the user's spending
    if (covered > 0) {
      add('THIRD_PARTY', covered, null);
      owners.add(getCoverOwner(state, tx.coveredBy!));
    }
    if (!isCard(tx)) continue;
    const raisesLeftover = kind === 'INCOME' || kind === 'REFUND' || kind === 'RESGATE';
    add('CARD_TIMING', raisesLeftover ? amount : -(amount + covered), tx.id);
  }

  // Internal halves are matched over all months: a pair can straddle the turn of the month.
  const internals = state.transactions.filter(
    (tx) => isBank(tx) && isInternal(tx) && !tx.isHiddenFromReports && !getCofrinhoMovement(tx)
  );
  const isBillPaymentText = (tx: Transaction) =>
    /pagamento de fatura|pagto fatura|pgto fatura|fatura cartao|boleto mercado pago/.test(
      normalize(tx.description).replace(/\s+/g, ' ')
    );
  const outgoing = internals.filter((tx) => getBankCashEffect(tx) < 0);
  const incoming = internals.filter((tx) => getBankCashEffect(tx) > 0);
  const paired = matchOneToOne(
    outgoing.filter((tx) => !isBillPaymentText(tx)),
    incoming
  );
  const cardCredits = state.transactions.filter(
    (tx) =>
      isCard(tx) &&
      tx.type === 'INCOME' &&
      (isInternal(tx) || /pagamento\s+recebido/i.test(tx.description))
  );
  const matchedToCard = matchOneToOne(
    outgoing.filter((tx) => !paired.has(tx.id)),
    cardCredits
  );

  for (const tx of state.transactions) {
    if (!isBank(tx) || tx.date.slice(0, 7) !== month) continue;
    const cash = getBankCashEffect(tx);
    if (cash === 0) continue;
    add('ACCOUNTS_CHANGE', cash, tx.id);
    if (reported.has(tx.id)) continue;

    const movement = getCofrinhoMovement(tx);
    const cofrinho = movement && resolveCofrinho(movement.rawName);
    if (cofrinho?.excludeFromTotals) {
      const isDebt = tx.reserveUse === 'DEBT' && movement!.flow > 0;
      add(isDebt ? 'DEBT_PAID' : 'THIRD_PARTY', -cash, tx.id);
      owners.add(getCofrinhoOwner(cofrinho));
    } else if (tx.isHiddenFromReports) {
      add('HIDDEN', -cash, tx.id);
    } else if (movement) {
      // Own cofrinho: already in the leftover as guardado or investimentos.
    } else if (cash < 0 && isInternal(tx) && (isBillPaymentText(tx) || matchedToCard.has(tx.id))) {
      add('CARD_TIMING', -cash, tx.id);
    } else if (isInternal(tx) || tx.type === 'TRANSFER') {
      const otherHalfInMonth =
        paired.has(tx.id) &&
        internals.some(
          (other) =>
            paired.has(other.id) &&
            other.accountId !== tx.accountId &&
            getBankCashEffect(other) * cash < 0 &&
            other.date.slice(0, 7) === month &&
            isPair(tx, other)
        );
      add('UNPAIRED_INTERNAL', -cash, otherHalfInMonth ? null : tx.id);
    } else {
      // Dividends and similar credits that no report counts as income.
      add('HIDDEN', -cash, tx.id);
    }
  }

  const who = [...owners].join(', ');
  const labels: Record<ReconciliationPart['id'], [raises: string, lowers: string]> = {
    THIRD_PARTY: [`Foi para o cofrinho de outra pessoa (${who})`, `Veio do cofrinho de outra pessoa (${who})`],
    DEBT_PAID: [`Dívida paga (${who})`, `Dívida paga (${who})`],
    CARD_TIMING: ['Fatura paga de compras de outros meses', 'Compras no cartão ainda não pagas'],
    UNPAIRED_INTERNAL: [
      'Foi para outra conta sua, sem a entrada correspondente',
      'Veio de outra conta sua, sem a saída correspondente',
    ],
    HIDDEN: ['Taxas e saídas fora do relatório', 'Rendimentos e entradas fora do relatório'],
    ACCOUNTS_CHANGE: ['Ficou nas suas contas', 'Saiu do saldo das suas contas'],
  };
  const order = Object.keys(labels) as ReconciliationPart['id'][];
  const parts = order.flatMap((id): ReconciliationPart[] => {
    const total = totals.get(id);
    // Hidden credits and debits can cancel out and still be worth showing one by one
    if (!total || (total.amount === 0 && !(id === 'HIDDEN' && total.ids.length > 0))) return [];
    const label = labels[id][total.amount > 0 ? 0 : 1];
    return [{ id, label, amount: total.amount, transactionIds: total.ids }];
  });

  const explained = parts.reduce((sum, part) => sum + part.amount, 0);
  return { month, leftover, parts, unexplained: round2(leftover - explained) };
}
