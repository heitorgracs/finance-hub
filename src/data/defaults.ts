import type { BudgetBucket, FinanceState, Tag } from '../domain/types';

export const STATE_VERSION = 1;

export const DEFAULT_BUDGET_BUCKETS: BudgetBucket[] = [
  {
    id: 'fixed',
    name: 'Custos Fixos',
    kind: 'EXPENSE',
    color: '#3B82F6',
    targetPercent: 30,
    targetAmount: 4350,
  },
  {
    id: 'comfort',
    name: 'Conforto',
    kind: 'EXPENSE',
    color: '#EC4899',
    targetPercent: 15,
    targetAmount: 2175,
  },
  {
    id: 'goals',
    name: 'Metas',
    kind: 'INVESTMENT',
    color: '#A855F7',
    targetPercent: 15,
    targetAmount: 2175,
  },
  {
    id: 'pleasures',
    name: 'Prazeres',
    kind: 'EXPENSE',
    color: '#F97316',
    targetPercent: 10,
    targetAmount: 1450,
  },
  {
    id: 'knowledge',
    name: 'Conhecimento',
    kind: 'EXPENSE',
    color: '#EAB308',
    targetPercent: 5,
    targetAmount: 725,
  },
  {
    id: 'freedom',
    name: 'Liberdade Financeira',
    kind: 'INVESTMENT',
    color: '#6366F1',
    targetPercent: 25,
    targetAmount: 3625,
  },
];

export const DEFAULT_TAGS: Tag[] = [
  { id: 'tag-moradia', name: 'Moradia', color: '#3B82F6' },
  { id: 'tag-mercado', name: 'Supermercado', color: '#10B981' },
  { id: 'tag-alimentacao', name: 'Alimentação', color: '#F97316' },
  { id: 'tag-transporte', name: 'Transporte', color: '#06B6D4' },
  { id: 'tag-saude', name: 'Saúde', color: '#EF4444' },
  { id: 'tag-assinaturas', name: 'Assinaturas', color: '#8B5CF6' },
  { id: 'tag-lazer', name: 'Lazer & Viagens', color: '#EC4899' },
  { id: 'tag-educacao', name: 'Educação', color: '#EAB308' },
  { id: 'tag-tecnologia', name: 'Tecnologia', color: '#6366F1' },
  { id: 'tag-salario', name: 'Salário', color: '#22C55E' },
  { id: 'tag-freelance', name: 'Consultoria', color: '#14B8A6' },
  { id: 'tag-aporte', name: 'Aporte B3', color: '#A78BFA' },
  { id: 'tag-reserva', name: 'Metas & Reserva', color: '#C084FC' },
  { id: 'tag-compras', name: 'Compras', color: '#FB7185' },
];

/** Starting point of a new database: categories to choose from, and no amount at all. */
export function createEmptyState(): FinanceState {
  return {
    version: STATE_VERSION,
    connections: [],
    accounts: [],
    transactions: [],
    buckets: DEFAULT_BUDGET_BUCKETS.map((b) => ({ ...b, targetAmount: 0 })),
    tags: DEFAULT_TAGS.map((t) => ({ ...t })),
    rules: [],
    recurrences: [],
    b3Positions: [],
    b3Dividends: [],
    debts: [],
    benchmarks: [],
    preferences: {
      userName: '',
      referenceMonthlyIncome: 0,
      budgetMode: 'PERCENT',
      financialMonthStartDay: 1,
      creditCardReferenceMode: 'purchase_month',
      autoClassifyOnSync: true,
    },
  };
}
