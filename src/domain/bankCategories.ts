import { isReportableTransaction, round2 } from './calculations';
import { createPersonFinder, guessCode, isDelivery, PEOPLE } from './payeeGuess';
import { createPicker } from './stateCache';
import type { BudgetBucket, FinanceState, Tag, Transaction } from './types';

interface Target {
  /** Tags of a new database, best first. After a rename, the id still finds the tag. */
  tags: { id: string; name: string }[];
  bucketId: string;
  /** Start of the category code used by Pluggy, and how the screen calls it. */
  categories: Record<string, string>;
}

const FOOD = { id: 'tag-alimentacao', name: 'Alimentação' };

/**
 * Only categories that say what was bought. Pix, transfers, "services" and "utilities" say how
 * the money left or are too broad, so they suggest nothing. The bank also uses the general food
 * and transport categories as a guess, even for a Pix to a person.
 */
const TARGETS: Target[] = [
  {
    tags: [{ id: 'tag-moradia', name: 'Moradia' }],
    bucketId: 'fixed',
    categories: {
      '0701': 'Telefone e internet', '1701': 'Aluguel', '17020001': 'Água', '17020002': 'Energia',
      '17020003': 'Gás', '1704': 'IPTU', '2002': 'Seguro da casa',
    },
  },
  { tags: [{ id: 'tag-mercado', name: 'Supermercado' }, FOOD], bucketId: 'fixed', categories: { '10': 'Mercado' } },
  {
    tags: [FOOD],
    bucketId: 'pleasures',
    categories: { '1101': 'Restaurantes', '1102': 'Entrega de comida' },
  },
  {
    tags: [{ id: 'tag-transporte', name: 'Transporte' }],
    bucketId: 'comfort',
    categories: {
      '1901': 'Táxi e aplicativos', '1902': 'Transporte público', '1903': 'Aluguel de carro',
      '1904': 'Bicicleta', '1905': 'Carro', '2004': 'Seguro do carro',
    },
  },
  {
    tags: [{ id: 'tag-saude', name: 'Saúde' }],
    bucketId: 'fixed',
    categories: { '1802': 'Farmácia', '18': 'Saúde', '0703': 'Academia e bem-estar', '2003': 'Plano de saúde' },
  },
  {
    tags: [{ id: 'tag-educacao', name: 'Educação' }],
    bucketId: 'knowledge',
    categories: { '0702': 'Cursos e escola' },
  },
  {
    tags: [{ id: 'tag-assinaturas', name: 'Assinaturas' }],
    bucketId: 'comfort',
    categories: { '0902': 'Vídeo', '0903': 'Música', '09': 'Serviços digitais' },
  },
  {
    tags: [{ id: 'tag-lazer', name: 'Lazer & Viagens' }, { id: 'tag-lazer', name: 'Lazer' }],
    bucketId: 'pleasures',
    categories: { '0704': 'Ingressos', '0901': 'Jogos', '12': 'Viagens', '21': 'Lazer' },
  },
  {
    tags: [{ id: 'tag-compras', name: 'Compras' }],
    bucketId: 'comfort',
    categories: { '0802': 'Eletrônicos', '0804': 'Roupas', '08': 'Compras', '1703': 'Casa' },
  },
];

/** Created when the first steps find payments to people. */
export const PEOPLE_TAG: Tag = { id: 'tag-pessoas', name: 'Pagamentos a outras pessoas', color: '#94A3B8', scope: 'EXPENSE' };
TARGETS.push({ tags: [PEOPLE_TAG, { id: PEOPLE_TAG.id, name: 'Pessoas' }], bucketId: '', categories: { [PEOPLE]: 'Pix para pessoas' } });

/** Cashback arrives under shopping, and it is not a purchase. */
const IGNORED = ['0809'];

function findTarget(code: string): { target: Target; label: string } | null {
  if (IGNORED.some((start) => code.startsWith(start))) return null;
  for (const size of [8, 4, 2]) {
    const start = code.slice(0, size);
    for (const target of TARGETS) {
      const label = target.categories[start];
      if (label) return { target, label };
    }
  }
  return null;
}

const clean = (text: string) => text.trim().toLocaleLowerCase('pt-BR');

function findTag(tags: Tag[], target: Target): Tag | undefined {
  for (const wanted of target.tags) {
    const found = tags.find((t) => t.id === wanted.id) ?? tags.find((t) => clean(t.name) === clean(wanted.name));
    if (found && found.scope !== 'INCOME') return found;
  }
  return undefined;
}

/** Where spending with this tag usually goes; null when that bucket no longer exists. */
export function getBucketForTag(state: Pick<FinanceState, 'tags' | 'buckets'>, tagId: string): string | null {
  const target = TARGETS.find((t) => findTag(state.tags, t)?.id === tagId);
  return state.buckets.find((b) => b.id === target?.bucketId)?.id ?? null;
}

export interface TagSuggestion {
  tagId: string;
  /** Null when the bucket no longer exists. */
  bucketId: BudgetBucket['id'] | null;
  /** What the bank called these purchases, most frequent first. */
  labels: string[];
  transactionIds: string[];
  total: number;
}

const canSuggest = (tx: Transaction) =>
  tx.type === 'EXPENSE' &&
  tx.tagIds.length === 0 &&
  !tx.review &&
  !tx.reserveUse &&
  !tx.userSetFields?.includes('tagIds') &&
  isReportableTransaction(tx);
const pickSuggested = createPicker(() => canSuggest);

/** The tag for payments to people, there or still to be created. */
export const findPeopleTag = (tags: Tag[]): Tag | undefined => findTag(tags, TARGETS.at(-1)!);

/** Tags for spending without one, from the bank's own category or, when it says nothing, from the name. Nothing changes until the user agrees. */
export function getTagSuggestions(state: Pick<FinanceState, 'transactions' | 'tags' | 'buckets' | 'accounts' | 'preferences'>): TagSuggestion[] {
  const isPerson = createPersonFinder(state);
  const found = new Map<string, TagSuggestion & { counts: Map<string, number> }>();
  for (const tx of pickSuggested(state)) {
    const code = guessCode(tx);
    const match =
      (isDelivery(code) ? null : findTarget(tx.bankCategory ?? '')) ?? findTarget(code) ?? (isPerson(tx) ? findTarget(PEOPLE) : null);
    const tag = match && findTag(state.tags, match.target);
    if (!match || !tag) continue;
    const { bucketId } = match.target;
    const key = `${tag.id}|${bucketId}`;
    const group = found.get(key) ?? {
      tagId: tag.id,
      bucketId: state.buckets.some((b) => b.id === bucketId) ? bucketId : null,
      labels: [],
      transactionIds: [],
      total: 0,
      counts: new Map<string, number>(),
    };
    group.transactionIds.push(tx.id);
    group.total = round2(group.total + tx.amount);
    group.counts.set(match.label, (group.counts.get(match.label) ?? 0) + 1);
    found.set(key, group);
  }
  return [...found.values()]
    .map(({ counts, ...group }) => ({
      ...group,
      labels: [...counts].sort((a, b) => b[1] - a[1]).map(([label]) => label),
    }))
    .sort((a, b) => b.total - a.total);
}

export const countSuggested = (list: TagSuggestion[]): number =>
  list.reduce((sum, group) => sum + group.transactionIds.length, 0);
