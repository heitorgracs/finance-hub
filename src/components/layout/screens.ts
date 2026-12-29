import type { ComponentType } from 'react';
import type { RouteId } from '../../domain/types';

/** Home comes with the app; the others, in files of their own. */
export type LazyRoute = Exclude<RouteId, 'home'>;

const FILES: Record<LazyRoute, () => Promise<ComponentType>> = {
  path: () => import('../../pages/PathPage').then((m) => m.PathPage),
  closing: () => import('../../pages/ClosingPage').then((m) => m.ClosingPage),
  days: () => import('../../pages/DaysPage').then((m) => m.DaysPage),
  habits: () => import('../../pages/HabitsPage').then((m) => m.HabitsPage),
  bills: () => import('../../pages/BillsPage').then((m) => m.BillsPage),
  transactions: () => import('../../pages/TransactionsPage').then((m) => m.TransactionsPage),
  budget: () => import('../../pages/BudgetPage').then((m) => m.BudgetPage),
  accounts: () => import('../../pages/AccountsPage').then((m) => m.AccountsPage),
  invoices: () => import('../../pages/InvoicesPage').then((m) => m.InvoicesPage),
  investments: () => import('../../pages/InvestmentsPage').then((m) => m.InvestmentsPage),
  yields: () => import('../../pages/YieldsPage').then((m) => m.YieldsPage),
  debts: () => import('../../pages/DebtsPage').then((m) => m.DebtsPage),
  tags: () => import('../../pages/TagsPage').then((m) => m.TagsPage),
  settings: () => import('../../pages/SettingsPage').then((m) => m.SettingsPage),
};

const screens = new Map<LazyRoute, ComponentType>();

export const isLoaded = (route: LazyRoute): boolean => screens.has(route);
export const getScreen = (route: LazyRoute): ComponentType | undefined => screens.get(route);

export async function loadScreen(route: LazyRoute): Promise<void> {
  if (!screens.has(route)) screens.set(route, await FILES[route]());
}

/** One at a time and in the background, so that every screen opens at once later, even with the server off. */
export async function preloadScreens(): Promise<void> {
  for (const route of Object.keys(FILES) as LazyRoute[]) {
    // Asked for again when the screen is opened, and only then is a failure shown
    await loadScreen(route).catch(() => undefined);
  }
}
