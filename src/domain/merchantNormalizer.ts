import type { MerchantMemoryEntry, TransactionType } from './types';

/**
 * Normalizes a bank/card transaction description into a stable merchant key
 * for smart classification memory and sibling matching.
 */
const HOW_IT_WAS_PAID = new Set(
  ('deb debito cred credito pix qr cod codigo din dinamico est estatico ted doc tev boleto pagamento pagto pgto pag compra cartao ' +
    'transferencia transf enviado enviada recebido recebida envio conta saque internet chave aut auto de com por para via').split(' ')
);

/** "DEB PIX QR COD" says how it was paid and not to whom. */
export function hasNoPayee(description: string): boolean {
  const words = description.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return words.every((word) => HOW_IT_WAS_PAID.has(word));
}

export function normalizeMerchantKey(description: string): string {
  if (!description) return '';

  let s = description
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  // Preserve well-known delivery/transport brands before stripping generic gateway prefixes
  if (/^ifd\s*\*/i.test(s)) {
    return 'ifood';
  }
  if (/^99food\s*\*/i.test(s)) {
    return '99food';
  }

  // Strip common Brazilian payment gateway prefixes (DL *, MP*, PG *, EC*, PAG*, EBW*, INT*)
  s = s.replace(/^(dl|mp|pg|ec|pag|ebw|int|mercpago|mercadopago)\s*\*\s*/i, '');

  // Strip Pix / TED / card operation prefixes so same recipient matches across rails
  s = s.replace(
    /^(pagamento\s+com\s+pix|pix\s+enviado\s+para|pix\s+enviado|pix\s+recebido\s+de|pix\s+recebido|pix\s+para|pix\s+de|transferencia\s+pix\s+para|transferencia\s+pix|compra\s+no\s+debito|compra\s+no\s+credito|compra\s+cartao)\s+/i,
    ''
  );

  // Strip installment markers like "1/12", "02 / 06", "parc 1/3", "parcela 2 de 6"
  s = s.replace(/\b(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\b/gi, ' ');

  // Strip trailing dates (DD/MM/YYYY or DD/MM) and note numbers
  s = s.replace(/\bnota\s*n[oº°.]?\s*\d+\b/gi, ' ');
  s = s.replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, ' ');

  // Strip punctuation noise except letters, digits, and spaces
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();

  // Normalize repeated brand tokens like "mercadolivre mercadolivre"
  const words = s.split(' ').filter(Boolean);
  if (words.length === 2 && words[0] === words[1]) {
    s = words[0];
  }

  return s.slice(0, 64);
}

/**
 * Finds the best matching MerchantMemoryEntry for a transaction description.
 * When `transactionType` is provided, strictly separates INCOME vs EXPENSE so
 * e.g. "Pix recebido X" never cross-contaminates "Pix enviado X".
 */
export function findMatchingMerchantMemory(
  description: string,
  memory?: MerchantMemoryEntry[],
  transactionType?: TransactionType
): MerchantMemoryEntry | null {
  if (!memory || memory.length === 0) return null;
  const key = normalizeMerchantKey(description);
  if (!key) return null;

  const isTypeCompatible = (entry: MerchantMemoryEntry): boolean => {
    if (!transactionType) return true;
    if (entry.transactionType) {
      return entry.transactionType === transactionType;
    }
    // Legacy entries without transactionType: never apply bucket-bearing EXPENSE entries to INCOME
    if (transactionType === 'INCOME') {
      return entry.bucketId === null;
    }
    return true;
  };

  const compatible = memory.filter(isTypeCompatible);
  if (compatible.length === 0) return null;

  // 1. Exact key match (prefer explicit transactionType match over legacy untyped entry)
  const exactTyped = transactionType
    ? compatible.find(
        (entry) => entry.merchantKey === key && entry.transactionType === transactionType
      )
    : undefined;
  if (exactTyped) return exactTyped;

  const exact = compatible.find((entry) => entry.merchantKey === key);
  if (exact) return exact;

  // 2. Prefix/contains match for sufficiently specific keys (length >= 5)
  let best: MerchantMemoryEntry | null = null;
  for (const entry of compatible) {
    if (!entry.merchantKey || entry.merchantKey.length < 5) continue;
    if (key.includes(entry.merchantKey) || entry.merchantKey.includes(key)) {
      if (!best || entry.merchantKey.length > best.merchantKey.length) {
        best = entry;
      }
    }
  }
  return best;
}
