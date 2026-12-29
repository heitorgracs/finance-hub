import { createDayFinder, getDayNumber } from './localDate';
import { doesRuleMatchTransaction } from './rulesEngine';
import { keepByPick, keepByText } from './stateCache';
import type { FinanceState, FinancialAccount, Transaction, UserSetField } from './types';

export const SALARY_RE = /\bsalarios?\b|\bfolha\s+(de\s+)?pag/;
export const THIRTEENTH_RE = /\b13\s*(o|º|°)?\s*sal|\bdecimo\s+terceiro\b|\bgratificacao\s+(de\s+)?natal/;
export const FGTS_RE = /\bfgts\b/;
export const SWEEP_RE = /\b(aplicacao|aplic|resgate|resg)\s+(de\s+)?poupanca\s+integr/;
export const COFRINHO_RE = /^dinheiro\s+(reservado|retirado)\b/;
export const CANCELLATION_RE =
  /\b(cancelamento|cancelado|cancelada|estorno|estornado|estornada|reembolso|devolucao|devolvido)\b/;
export const CARD_BILL_RE =
  /pagamento\s+de\s+fatura|pagto\s+fatura|fatura\s+cartao|boleto\s+mercado\s+pago|pgto\s+fatura/;

export const normText = keepByText((value) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
);

/** What the bank wrote, even after the user renamed the transaction. */
export function bankText(tx: Transaction): string {
  return normText(tx.pluggyOriginal?.description ?? tx.description);
}

/** The bank moving money between its own accounts (digital account <-> investment account). */
const BANK_LEG_RE =
  /transferencia\s+(enviada\s+para\s+a\s+conta\s+investimento|recebida\s+da\s+conta\s+digital)/;

export function dateDiffDays(dateA: string, dateB: string): number {
  const days = Math.abs(getDayNumber(dateA) - getDayNumber(dateB));
  return Number.isNaN(days) ? 999 : days;
}

export function isUserSet(tx: Transaction, field: UserSetField): boolean {
  return tx.userSetFields?.includes(field) ?? false;
}

/** The user filed it under a bucket: it is spending, whatever it looks like. */
export function isUserSpending(tx: Transaction): boolean {
  return Boolean(tx.bucketId) && isUserSet(tx, 'bucketId');
}

/** The user said this is not a transfer between their accounts. */
function isRejected(tx: Transaction): boolean {
  return isUserSet(tx, 'isInternalTransfer') ? !tx.isInternalTransfer : isUserSpending(tx);
}

export function isOwnBankAccount(acc: FinancialAccount | undefined): boolean {
  return acc?.type === 'CHECKING' || acc?.type === 'SAVINGS';
}

const words = (list: string) => new Set(list.split(/\s+/).filter(Boolean));

/** Words banks use to describe a movement. What is left of a description names someone. */
const GENERIC_WORDS = words(`
  pix enviado enviada enviados envio recebido recebida recebimento receb deb debito cred credito
  chave pagamento pagto pgto pag boleto transferencia transferencias transf transfer ted doc tev
  deposito dep dinheiro conta contas corrente poupanca digital investimento entre proprias propria
  mesma mesmo tit titular titularidade internet online eletronica eletronico bancaria bancario
  interbancaria emitida emitido automatica automatico agendado agendada agendamento via por sua seu
  saida entrada instituicao banco dados valor efetuado efetuada realizado realizada cpf cnpj ag agencia
  de da do das dos para com em no na ao pela pelo
`);
const CARD_WORDS = words('cartao fatura visa mastercard elo cc aut');
const CONNECTIVES = words('de da do das dos');
const NAME_SUFFIXES = words('filho filha junior jr neto neta sobrinho segundo ltda eireli me mei sa');

const tokenize = keepByText((text): readonly string[] =>
  normText(text)
    .replace(/[^a-z]+/g, ' ')
    .split(' ')
    .filter((t) => t.length >= 2)
);

const nameTokens = (name: string): string[] => tokenize(name).filter((t) => !CONNECTIVES.has(t));

const startsWithTokens = (list: string[], prefix: string[]) =>
  prefix.length <= list.length && prefix.every((t, i) => list[i] === t);

function isSubsequence(part: string[], whole: string[]): boolean {
  let i = 0;
  for (const token of whole) if (token === part[i]) i += 1;
  return i === part.length;
}

/**
 * OWNER: the holder's full name. MAYBE: could be the holder (first name only, missing
 * surname), never enough alone. NONE: the bank named nobody. OTHER: someone else.
 */
export type Counterparty = { kind: 'OWNER' | 'MAYBE' | 'NONE' | 'OTHER'; key: string };
export type DescribeCounterparty = (description: string) => Counterparty;

export function createCounterpartyReader(
  state: Pick<FinanceState, 'accounts' | 'preferences'>,
  confirmedNames: ReadonlySet<string> = new Set()
): DescribeCounterparty {
  const fromBanks = state.accounts
    .map((a) => a.ownerName ?? '')
    .map(nameTokens)
    .filter((t) => t.length >= 2);
  const typed = nameTokens(state.preferences.userName ?? '');
  // A first name alone says less than what the banks say; a full one adds to it
  const owners = typed.length >= 2 || (typed.length > 0 && fromBanks.length === 0) ? [...fromBanks, typed] : fromBanks;
  const ownerWords = new Set(owners.flat());
  const institutionWords = new Set(
    state.accounts.filter(isOwnBankAccount).flatMap((a) => tokenize(a.institutionName))
  );

  const compare = (rest: string[], owner: string[]): Counterparty['kind'] => {
    if (rest[0] !== owner[0]) return 'OTHER';
    if (rest.some((t) => NAME_SUFFIXES.has(t) && !owner.includes(t))) return 'OTHER';
    if (owner.length >= 2 && rest.length === owner.length) {
      const last = owner.length - 1;
      const sameStart = startsWithTokens(rest, owner.slice(0, last));
      if (sameStart && rest[last] === owner[last]) return 'OWNER';
      // Statements cut long names: "ANA SOUZA PEREI".
      if (sameStart && last >= 2 && rest[last].length >= 3 && owner[last].startsWith(rest[last])) {
        return 'OWNER';
      }
    }
    if (owner.length >= 3 && startsWithTokens(rest, owner)) return 'OWNER';
    return isSubsequence(rest, owner) || isSubsequence(owner, rest) ? 'MAYBE' : 'OTHER';
  };

  return (description) => {
    const rest = tokenize(description).filter(
      (t) => ownerWords.has(t) || !(GENERIC_WORDS.has(t) || institutionWords.has(t))
    );
    const key = rest.join(' ');
    if (rest.length === 0) return { kind: 'NONE', key };
    if (confirmedNames.has(key)) return { kind: 'OWNER', key };
    const kinds = owners.map((owner) => compare(rest, owner));
    const kind = kinds.includes('OWNER') ? 'OWNER' : kinds.includes('MAYBE') ? 'MAYBE' : 'OTHER';
    return { kind, key };
  };
}

export interface TxPair {
  out: Transaction;
  in: Transaction;
}

const centsApart = (a: Transaction, b: Transaction) =>
  Math.round(Math.abs(a.amount - b.amount) * 100);
/** Between currencies the official rate only comes near: the exchange fee and tax take from what arrives. */
const isSameAmount = (out: Transaction, incoming: Transaction) =>
  centsApart(out, incoming) <= 5 ||
  (out.foreign?.currencyCode !== incoming.foreign?.currencyCode &&
    incoming.amount >= out.amount * 0.92 &&
    incoming.amount <= out.amount * 1.01);
const isLinked = (a: Transaction, b: Transaction) =>
  a.transferPairId === b.id && b.transferPairId === a.id;

/** One-to-one matching by amount and date. The result never depends on array order. */
export function matchOneToOne(
  outs: Transaction[],
  ins: Transaction[],
  /** Lower is better; null means the two cannot be the same movement. */
  rank: (out: Transaction, incoming: Transaction) => number | null
): TxPair[] {
  const candidates: Array<TxPair & { settled: number; days: number; rank: number; diff: number }> = [];
  const near = createDayFinder(ins, 2);
  for (const out of outs) {
    for (const incoming of near(out.date)) {
      if (!isSameAmount(out, incoming)) continue;
      const diff = centsApart(out, incoming);
      const days = dateDiffDays(out.date, incoming.date);
      if (days > 2) continue;
      const score = rank(out, incoming);
      if (score === null) continue;
      candidates.push({
        out,
        in: incoming,
        // Pairs already recognised in an earlier run are kept.
        settled: isLinked(out, incoming)
          ? 0
          : out.isInternalTransfer && incoming.isInternalTransfer
            ? 1
            : 2,
        days,
        rank: score,
        diff,
      });
    }
  }
  candidates.sort(
    (a, b) =>
      a.settled - b.settled ||
      a.days - b.days ||
      a.rank - b.rank ||
      a.diff - b.diff ||
      a.out.date.localeCompare(b.out.date) ||
      a.out.id.localeCompare(b.out.id) ||
      a.in.id.localeCompare(b.in.id)
  );
  const used = new Set<string>();
  const pairs: TxPair[] = [];
  for (const c of candidates) {
    if (used.has(c.out.id) || used.has(c.in.id)) continue;
    used.add(c.out.id).add(c.in.id);
    pairs.push({ out: c.out, in: c.in });
  }
  return pairs;
}

type Rail = 'BOLETO' | 'PIX' | 'PIX_PURCHASE' | 'TED' | 'TRANSFER' | 'DEPOSIT' | 'BANK_LEG';

const railOf = (tx: Transaction): Rail | null => railsByText[tx.type](bankText(tx));

const railsByText: Record<Transaction['type'], (text: string) => Rail | null> = {
  INCOME: keepByText((n) => readRail('INCOME', n)),
  EXPENSE: keepByText((n) => readRail('EXPENSE', n)),
  TRANSFER: keepByText((n) => readRail('TRANSFER', n)),
};

function readRail(type: Transaction['type'], n: string): Rail | null {
  if (BANK_LEG_RE.test(n)) return 'BANK_LEG';
  if (
    [SALARY_RE, THIRTEENTH_RE, FGTS_RE, SWEEP_RE, COFRINHO_RE, CANCELLATION_RE].some((re) => re.test(n))
  ) {
    return null;
  }
  if (type === 'EXPENSE' && /\bboleto\b/.test(n)) return 'BOLETO';
  if (/\bpix\b/.test(n)) {
    if (/\bqr\b/.test(n)) return null;
    return /\bpagamento\s+(com\s+|via\s+)?pix\b/.test(n) ? 'PIX_PURCHASE' : 'PIX';
  }
  if (type === 'INCOME' && /\bdeposito\b/.test(n)) return 'DEPOSIT';
  if (/\bted\b|\bdoc\b/.test(n)) return 'TED';
  if (/\btransf|\btev\b/.test(n)) return 'TRANSFER';
  return null;
}

/** Whether these two rails fit without the bank naming the holder on either side. */
function railsMatchAlone(out: Rail, incoming: Rail): boolean {
  if (out === 'BOLETO') return incoming === 'DEPOSIT';
  if (out === 'PIX_PURCHASE') return false;
  if (incoming === 'DEPOSIT' || incoming === 'TRANSFER' || incoming === 'BANK_LEG') return true;
  const isPlainTransfer = out === 'TRANSFER' || out === 'BANK_LEG';
  return isPlainTransfer || (incoming === 'TED' && out === 'TED');
}

/** Both halves still point at each other and still describe the same movement. */
function isPairIntact(
  a: Transaction,
  b: Transaction | undefined,
  accountById: ReadonlyMap<string, FinancialAccount>
): boolean {
  if (!b || !isLinked(a, b) || isRejected(a) || isRejected(b)) return false;
  const [out, incoming] = a.type === 'EXPENSE' ? [a, b] : [b, a];
  return (
    out.type === 'EXPENSE' &&
    incoming.type === 'INCOME' &&
    isOwnBankAccount(accountById.get(a.accountId)) &&
    isOwnBankAccount(accountById.get(b.accountId)) &&
    (a.accountId !== b.accountId || (railOf(a) === 'BANK_LEG' && railOf(b) === 'BANK_LEG')) &&
    isSameAmount(out, incoming) &&
    dateDiffDays(a.date, b.date) <= 2
  );
}

export function pairOwnTransfers(
  transactions: Transaction[],
  accountById: ReadonlyMap<string, FinancialAccount>,
  state: Pick<FinanceState, 'accounts' | 'preferences'>
): { pairs: TxPair[]; read: DescribeCounterparty } {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const rails = new Map<string, Rail>();
  const isMixed = (a: Transaction, b: Transaction) => {
    const [railA, railB] = [rails.get(a.id), rails.get(b.id)];
    return Boolean(railA && railB) && (railA === 'BANK_LEG') !== (railB === 'BANK_LEG');
  };
  for (const tx of transactions) {
    if (!isOwnBankAccount(accountById.get(tx.accountId))) continue;
    if (isRejected(tx)) continue;
    // Already neutralised another way
    if (tx.isHiddenFromReports && !isUserSet(tx, 'isHiddenFromReports')) continue;
    const rail = railOf(tx);
    if (rail) rails.set(tx.id, rail);
  }

  // Known pairs stay, except a Pix tied to a bank's own leg: the real Pix may have arrived since.
  const kept: TxPair[] = [];
  for (const out of transactions) {
    if (out.type !== 'EXPENSE' || !out.transferPairId) continue;
    const incoming = byId.get(out.transferPairId);
    if (!incoming || !isPairIntact(out, incoming, accountById) || isMixed(out, incoming)) continue;
    kept.push({ out, in: incoming });
  }
  const keptIds = new Set(kept.flatMap((p) => [p.out.id, p.in.id]));
  const open = transactions.filter((t) => rails.has(t.id) && !keptIds.has(t.id));
  const outs = open.filter((t) => t.type === 'EXPENSE');
  const ins = open.filter((t) => t.type === 'INCOME');

  const run = (read: DescribeCounterparty, acceptMaybe: boolean) => {
    const who = new Map(open.map((t) => [t.id, read(bankText(t)).kind]));
    const rank = (out: Transaction, incoming: Transaction): number | null => {
      const [outRail, inRail] = [rails.get(out.id)!, rails.get(incoming.id)!];
      if (outRail === 'BANK_LEG' && inRail === 'BANK_LEG') return 0;
      if (out.accountId === incoming.accountId) return null;
      const kinds = [who.get(out.id)!, who.get(incoming.id)!];
      if (kinds.includes('OTHER') || (!acceptMaybe && kinds.includes('MAYBE'))) return null;
      if (kinds.some((k) => k !== 'NONE')) {
        return outRail === 'BOLETO' && inRail !== 'DEPOSIT' ? null : 0;
      }
      // Nobody is named: only the same day is convincing, unless both were already recognised
      const isKnown = out.isInternalTransfer && incoming.isInternalTransfer;
      return (isKnown || out.date === incoming.date) && railsMatchAlone(outRail, inRail) ? 1 : null;
    };
    // Pix with Pix and the bank's own legs together; only then whatever is left over
    const natural = matchOneToOne(outs, ins, (o, i) => (isMixed(o, i) ? null : rank(o, i)));
    const used = new Set(natural.flatMap((p) => [p.out.id, p.in.id]));
    const mixed = matchOneToOne(
      outs.filter((t) => !used.has(t.id)),
      ins.filter((t) => !used.has(t.id)),
      (o, i) => (isMixed(o, i) ? rank(o, i) : null)
    );
    return [...natural, ...mixed];
  };

  // When only a first name is known, a longer name starting with it is accepted as the
  // holder once it closes two different pairs. A single coincidence proves nothing.
  const read = createCounterpartyReader(state);
  const seen = new Map<string, number>();
  for (const pair of [...kept, ...run(read, true)]) {
    const keys = new Set(
      [pair.out, pair.in]
        .map((t) => read(bankText(t)))
        .filter((c) => c.kind === 'MAYBE' && c.key.includes(' '))
        .map((c) => c.key)
    );
    for (const key of keys) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const confirmed = new Set([...seen].filter(([, count]) => count >= 2).map(([key]) => key));
  const finalRead = confirmed.size > 0 ? createCounterpartyReader(state, confirmed) : read;
  return { pairs: [...kept, ...run(finalRead, false)], read: finalRead };
}

/** The pairs of a state, found once for everything that asks about them. */
export const getOwnTransferPairs = keepByPick(
  (state: FinanceState) => {
    const banks = new Set(state.accounts.filter(isOwnBankAccount).map((a) => a.id));
    return state.transactions.filter((tx) => banks.has(tx.accountId) && (tx.transferPairId || railOf(tx)));
  },
  (transactions, state): readonly TxPair[] =>
    pairOwnTransfers(transactions, new Map(state.accounts.map((a) => [a.id, a])), state).pairs,
  (state) => [state.accounts, state.preferences.userName]
);

/** Writes the partner on both halves of the given pairs. */
export function linkPairs(transactions: Transaction[], pairs: TxPair[]): Transaction[] {
  const partner = new Map(
    pairs.flatMap((p) => [
      [p.out.id, p.in.id],
      [p.in.id, p.out.id],
    ])
  );
  return transactions.map((tx) => {
    const id = partner.get(tx.id);
    return id && tx.transferPairId !== id ? { ...tx, transferPairId: id } : tx;
  });
}

/** Records the partner of pairs recognised before `transferPairId` existed. */
export function linkKnownPairs(state: FinanceState, ids: ReadonlySet<string>): Transaction[] {
  const isMissing = state.transactions.some(
    (t) => ids.has(t.id) && t.isInternalTransfer && !t.transferPairId
  );
  if (!isMissing) return state.transactions;
  const accountById = new Map(state.accounts.map((a) => [a.id, a]));
  const { pairs } = pairOwnTransfers(state.transactions, accountById, state);
  return linkPairs(
    state.transactions,
    pairs.filter(
      (p) =>
        (ids.has(p.out.id) || ids.has(p.in.id)) &&
        p.out.isInternalTransfer &&
        p.in.isInternalTransfer
    )
  );
}

/**
 * Frees both halves of pairs that no longer hold: one was rejected, edited or removed.
 * What cannot be decided alone gets a question instead of silently changing the totals.
 */
export function releaseBrokenPairs(state: FinanceState): Transaction[] {
  const { transactions } = state;
  if (!transactions.some((t) => t.transferPairId)) return transactions;
  const accountById = new Map(state.accounts.map((a) => [a.id, a]));
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const isBroken = (t: Transaction) =>
    Boolean(t.transferPairId) && !isPairIntact(t, byId.get(t.transferPairId!), accountById);
  if (!transactions.some(isBroken)) return transactions;

  const { read } = pairOwnTransfers(transactions, accountById, state);
  return transactions.map((tx) => {
    if (!isBroken(tx)) return tx;
    const partner = byId.get(tx.transferPairId!);
    const { transferPairId: _released, ...rest } = tx;
    if (isUserSet(tx, 'isInternalTransfer')) return rest;
    if (isUserSpending(tx)) {
      const kind = state.buckets.find((b) => b.id === tx.bucketId)?.kind;
      return {
        ...rest,
        isInternalTransfer: false,
        cashFlowCategory: kind === 'INVESTMENT' ? 'APORTE' : 'CONSUMPTION',
      };
    }
    const isOwner = read(bankText(tx)).kind === 'OWNER';
    const isLeg = railOf(tx) === 'BANK_LEG';
    const staysInternal =
      isLeg ||
      (isOwner &&
        (tx.type === 'EXPENSE' || ['Rico', 'XP', 'Clear'].includes(accountById.get(tx.accountId)?.institutionName ?? '')));
    // Only a clear "not a transfer" on the other half settles a half that names nobody
    const isSettled = !isOwner && !isLeg && partner !== undefined && isRejected(partner);
    return {
      ...rest,
      isInternalTransfer: staysInternal,
      cashFlowCategory: staysInternal
        ? 'INTERNAL'
        : tx.type === 'EXPENSE'
          ? 'CONSUMPTION'
          : undefined,
      ...(isSettled ? {} : { review: 'OWNER_TRANSFER_UNPAIRED' as const }),
    };
  });
}

const getInstitutionWords = (accounts: Iterable<FinancialAccount>): ReadonlySet<string> =>
  new Set([...accounts].flatMap((a) => tokenize(a.institutionName)));

const isCardCredit = (tx: Transaction, account: FinancialAccount | undefined): boolean =>
  tx.type === 'INCOME' && account?.type === 'CREDIT_CARD' && /pagamento\s+recebido/.test(bankText(tx));

/** Card bill payments, one to one with the credit the card received. */
export function matchCardBills(
  transactions: Transaction[],
  accountById: ReadonlyMap<string, FinancialAccount>
): { named: TxPair[]; unnamed: (taken: ReadonlySet<string>) => TxPair[] } {
  const credits = transactions.filter((tx) => isCardCredit(tx, accountById.get(tx.accountId)));
  const payments = transactions.filter(
    (tx) => tx.type === 'EXPENSE' && isOwnBankAccount(accountById.get(tx.accountId))
  );
  const institutions = getInstitutionWords(accountById.values());
  const named = matchOneToOne(
    payments.filter((tx) => CARD_BILL_RE.test(bankText(tx))),
    credits,
    () => 0
  );
  const usedByNamed = new Set(named.flatMap((p) => [p.out.id, p.in.id]));
  return {
    named,
    unnamed: (taken) =>
      matchOneToOne(
        payments.filter(
          (tx) =>
            !usedByNamed.has(tx.id) &&
            !taken.has(tx.id) &&
            !tx.isHiddenFromReports &&
            !isUserSpending(tx) &&
            looksLikeCardPayment(bankText(tx), institutions)
        ),
        credits.filter((tx) => !usedByNamed.has(tx.id)),
        () => 0
      ),
  };
}

/**
 * Transactions left out of income and spending as if they had another half, although none is
 * known and nobody was asked. Movements that explain themselves are not halves: savings
 * sweep, cofrinhos, card bills and what a rule of the user marks as internal.
 */
export const findOrphanTransferHalves = keepByPick(
  ({ transactions, accounts }: FinanceState) => {
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const institutions = getInstitutionWords(accounts);
    return transactions.filter((tx) => {
      if (tx.isInternalTransfer) return true;
      if (tx.type === 'INCOME') return isCardCredit(tx, accountById.get(tx.accountId));
      if (tx.type !== 'EXPENSE' || !isOwnBankAccount(accountById.get(tx.accountId))) return false;
      return CARD_BILL_RE.test(bankText(tx)) || looksLikeCardPayment(bankText(tx), institutions);
    });
  },
  findOrphans,
  (state) => [state.accounts, state.rules, getOwnTransferPairs(state)]
);

/** `transactions`: at least the internal ones, the payments that may be of a card and what the cards received. */
function findOrphans(transactions: Transaction[], state: FinanceState): Transaction[] {
  const accountById = new Map(state.accounts.map((a) => [a.id, a]));
  const explained = new Set(
    getOwnTransferPairs(state)
      .filter((p) => p.out.isInternalTransfer && p.in.isInternalTransfer)
      .flatMap((p) => [p.out.id, p.in.id])
  );
  for (const p of matchCardBills(transactions, accountById).unnamed(explained)) {
    explained.add(p.out.id);
  }
  const internalRules = state.rules.filter((r) => r.action.markInternalTransfer);
  const loose = transactions.filter(
    (tx) =>
      tx.isInternalTransfer &&
      tx.type !== 'TRANSFER' &&
      !tx.isHiddenFromReports &&
      !tx.review &&
      !isUserSet(tx, 'isInternalTransfer') &&
      isOwnBankAccount(accountById.get(tx.accountId)) &&
      !explained.has(tx.id) &&
      ![SWEEP_RE, COFRINHO_RE, CARD_BILL_RE].some((re) => re.test(bankText(tx))) &&
      !internalRules.some((rule) => doesRuleMatchTransaction(rule, tx))
  );
  // Two neutral halves that fit each other cancel out, whatever the bank called them
  const fitting = matchOneToOne(
    loose.filter((t) => t.type === 'EXPENSE'),
    loose.filter((t) => t.type === 'INCOME'),
    (o, i) => (o.accountId === i.accountId ? null : 0)
  );
  const fits = new Set(fitting.flatMap((p) => [p.out.id, p.in.id]));
  return loose.filter((tx) => !fits.has(tx.id));
}

/** A bank payment that names nobody, so it can be the other side of a card bill payment. */
const looksLikeCardPayment = (description: string, institutions: ReadonlySet<string>): boolean =>
  getPaymentNames(description)?.every((t) => institutions.has(t)) ?? false;

/** Whom a payment names, besides the usual words; null when it cannot be of a card. */
const getPaymentNames = keepByText((description) => {
  const n = normText(description);
  if (!/\b(pagamento|pagto|pgto|pag|boleto|fatura|cartao|debito|deb|pix|ted|transferencia)\b/.test(n)) {
    return null;
  }
  if ([SALARY_RE, SWEEP_RE, COFRINHO_RE, CANCELLATION_RE, /\bqr\b/].some((re) => re.test(n))) return null;
  return tokenize(n).filter((t) => !GENERIC_WORDS.has(t) && !CARD_WORDS.has(t));
});

/**
 * Extra employer payments in Nov/Dec: whatever exceeds the usual number of salary credits
 * per month, choosing the amounts that look least like a normal payment.
 */
export function findPossibleThirteenths(
  transactions: Transaction[],
  accountById: ReadonlyMap<string, FinancialAccount>,
  thirteenthTagId: string | null
): Set<string> {
  const flagged = new Set<string>();
  const named = (t: Transaction) => THIRTEENTH_RE.test(bankText(t));
  const isTagged = (t: Transaction) => thirteenthTagId !== null && t.tagIds.includes(thirteenthTagId);
  const byMonth = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (tx.type !== 'INCOME' || !isOwnBankAccount(accountById.get(tx.accountId))) continue;
    if (tx.isInternalTransfer || tx.isHiddenFromReports) continue;
    if (!named(tx) && !isTagged(tx) && !SALARY_RE.test(bankText(tx))) continue;
    const month = tx.date.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), tx]);
  }

  const history: Transaction[][] = [];
  for (const month of [...byMonth.keys()].sort()) {
    const credits = byMonth.get(month)!;
    const regular = credits.filter((t) => !named(t) && !isTagged(t));
    if (/-(11|12)$/.test(month)) {
      const answered = (t: Transaction) => isUserSet(t, 'tagIds');
      for (const tx of credits) if (named(tx) && !isTagged(tx) && !answered(tx)) flagged.add(tx.id);

      const recent = history.slice(-4);
      const counts = recent.map((m) => m.length).sort((a, b) => a - b);
      const usual = counts.length > 0 ? Math.max(1, counts[Math.floor(counts.length / 2)]) : 1;
      const usualAmounts = recent.flat().map((t) => t.amount);
      const distance = (t: Transaction) =>
        usualAmounts.length > 0
          ? Math.min(...usualAmounts.map((a) => Math.abs(t.amount - a) / Math.max(a, 0.01)))
          : 0;
      const extras = regular
        .filter((t) => !answered(t))
        .sort(
          (a, b) =>
            distance(b) - distance(a) || b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
        )
        .slice(0, Math.max(0, regular.length - usual));
      for (const tx of extras) flagged.add(tx.id);
    }
    const settled = regular.filter((t) => !flagged.has(t.id));
    if (settled.length > 0) history.push(settled);
  }
  return flagged;
}
