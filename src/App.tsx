import React from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { FinanceProvider, useFinance } from './store/FinanceContext';
import { PageTransition } from './components/ui/MotionPrimitives';
import { LockGate } from './components/lock/LockGate';
import { AppShell } from './components/layout/AppShell';
import { HoverTipProvider } from './components/ui/HoverTip';
import { HomePage } from './pages/HomePage';
import { TransactionsPage } from './pages/TransactionsPage';
import { BudgetPage } from './pages/BudgetPage';
import { AccountsPage } from './pages/AccountsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { InvestmentsPage } from './pages/InvestmentsPage';
import { YieldsPage } from './pages/YieldsPage';
import { DebtsPage } from './pages/DebtsPage';
import { TagsPage } from './pages/TagsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { FinanceDataProvider } from './data/provider';
import type { RouteId } from './domain/types';

function renderRoute(route: RouteId): React.ReactNode {
  switch (route) {
    case 'home':
      return <HomePage />;
    case 'transactions':
      return <TransactionsPage />;
    case 'budget':
      return <BudgetPage />;
    case 'accounts':
      return <AccountsPage />;
    case 'invoices':
      return <InvoicesPage />;
    case 'investments':
      return <InvestmentsPage />;
    case 'yields':
      return <YieldsPage />;
    case 'debts':
      return <DebtsPage />;
    case 'tags':
      return <TagsPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <HomePage />;
  }
}

function FinanceRouter() {
  const { activeRoute } = useFinance();

  return (
    <AppShell>
      <AnimatePresence mode="wait">
        <PageTransition key={activeRoute} routeKey={activeRoute}>
          {renderRoute(activeRoute)}
        </PageTransition>
      </AnimatePresence>
    </AppShell>
  );
}

export function App({ provider }: { provider?: FinanceDataProvider }) {
  return (
    <MotionConfig reducedMotion="user">
      <LockGate>
        <FinanceProvider provider={provider}>
          <HoverTipProvider>
            <FinanceRouter />
          </HoverTipProvider>
        </FinanceProvider>
      </LockGate>
    </MotionConfig>
  );
}

export default App;
