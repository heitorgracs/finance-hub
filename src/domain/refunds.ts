import { isReportableTransaction, normalizeText } from './calculations';
import { countStart, createKeeper, getOrAdd, getTransactionsByAccount, getWhole, groupBy, keepByText } from './stateCache';
import type { FinanceState, Transaction } from './types';

const STOP_WORDS = new Set([
  'estorno',
  'estornado',
  'estornada',
  'cancelamento',
  'cancelado',
  'cancelada',
  'devolucao',
  'reembolso',
  'compra',
  'credito',
  'cartao',
  'pagamento',
  'parcela',
  'parcial',
]);

/** The different words that name the merchant, with a space between them. */
const getMerchantName = keepByText((description) =>
  [
    ...new Set(
      normalizeText(description)
        .replace(/[^a-z0-9 ]/g, ' ')
        .split(' ')
        .filter((word) => word.length >= 4 && !STOP_WORDS.has(word))
    ),
  ].join(' ')
);

interface Purchase {
  tx: Transaction;
  /** Place in the state: of two on the same day, the first one wins. */
  place: number;
}

const byAge = (a: Purchase, b: Purchase) =>
  a.tx.date < b.tx.date ? -1 : a.tx.date > b.tx.date ? 1 : b.place - a.place;

type FindLatest = (refund: Transaction) => { fits?: Purchase; sameAmount?: Purchase };

/** Among purchases of one merchant, the latest that a refund fits in and the latest of its amount. */
function createLatestFinder(purchases: Purchase[]): FindLatest {
  const list = [...purchases].sort(byAge);
  // The closest older purchase that cost more: smaller refunds never look at the ones between
  const larger: number[] = [];
  list.forEach(({ tx }, i) => {
    let at = i - 1;
    while (at >= 0 && list[at].tx.amount <= tx.amount) at = larger[at];
    larger.push(at);
  });
  const byAmount = groupBy([...list.keys()], (i) => list[i].tx.amount);
  const amounts = [...byAmount.keys()].sort((a, b) => a - b);

  return (refund) => {
    const isSmaller = (amount: number) => amount < refund.amount - 0.05;
    const known = countStart(list, ({ tx }) => tx.date <= refund.date);
    let fits = known - 1;
    while (fits >= 0 && isSmaller(list[fits].tx.amount)) fits = larger[fits];
    let same = -1;
    for (let i = countStart(amounts, isSmaller); i < amounts.length; i++) {
      if (Math.abs(amounts[i] - refund.amount) > 0.05) {
        if (amounts[i] > refund.amount) break;
        continue;
      }
      const places = byAmount.get(amounts[i])!;
      same = Math.max(same, places[countStart(places, (at) => at < known) - 1] ?? -1);
    }
    return { fits: list[fits], sameAmount: list[same] };
  };
}

interface Merchant {
  purchases: Purchase[];
  find?: FindLatest;
}

interface Card {
  all: Merchant;
  byWord: Map<string, Merchant[]>;
}

const keepCard = createKeeper<Card>();

function readCard(transactions: readonly Transaction[]): Card {
  const purchases: Purchase[] = [];
  transactions.forEach((tx, place) => {
    if (tx.type === 'EXPENSE' && isReportableTransaction(tx)) purchases.push({ tx, place });
  });
  const byWord: Card['byWord'] = new Map();
  for (const [name, list] of groupBy(purchases, ({ tx }) => getMerchantName(tx.description))) {
    const merchant: Merchant = { purchases: list };
    for (const word of name.split(' ')) getOrAdd(byWord, word, () => []).push(merchant);
  }
  return { all: { purchases }, byWord };
}

/** Most recent purchase a card refund can belong to, so both share bucket and tags. */
export function findRefundedPurchase(state: FinanceState, refund: Transaction): Transaction | null {
  // Purchases after the refund are never looked at, so a past day reads the card it already knows
  const transactions = getTransactionsByAccount(getWhole(state)).get(refund.accountId);
  if (!transactions) return null;
  const card = keepCard(transactions, [], () => readCard(transactions));
  const latest = (merchant: Merchant) => (merchant.find ??= createLatestFinder(merchant.purchases))(refund);
  const name = getMerchantName(refund.description);
  if (!name) return latest(card.all).sameAmount?.tx ?? null;
  const words = name.split(' ');

  const shared = new Map<Merchant, number>();
  for (const word of words) {
    for (const merchant of card.byWord.get(word) ?? []) shared.set(merchant, (shared.get(merchant) ?? 0) + 1);
  }
  let best: Purchase | undefined;
  let bestScore = 0;
  for (const [merchant, count] of shared) {
    // One generic word in common ("loja", "mercado") does not make it the same merchant.
    if (count * 2 < words.length || count * 2 + 1 < bestScore) continue;
    const { fits, sameAmount } = latest(merchant);
    const found = sameAmount ?? fits;
    if (!found) continue;
    const score = count * 2 + (sameAmount ? 1 : 0);
    if (score > bestScore || (score === bestScore && best && byAge(found, best) > 0)) {
      best = found;
      bestScore = score;
    }
  }
  return best?.tx ?? null;
}
