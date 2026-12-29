import { useEffect } from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { FinanceProvider, useFinance } from './store/FinanceContext';
import { PageTransition } from './components/ui/MotionPrimitives';
import { LockGate } from './components/lock/LockGate';
import { AppShell } from './components/layout/AppShell';
import { LazyScreen } from './components/layout/LazyScreen';
import { preloadScreens } from './components/layout/screens';
import { HoverTipProvider } from './components/ui/HoverTip';
import { PACE } from './hooks/useTweened';
import { HomePage } from './pages/HomePage';
import type { FinanceDataProvider } from './data/provider';

/** After the figure of Home has settled: until then the computer is busy with it. */
const PRELOAD_DELAY_MS = PACE.open.ms + 900;

function FinanceRouter() {
  const { activeRoute, isReady } = useFinance();

  useEffect(() => {
    if (!isReady) return;
    const timer = window.setTimeout(() => void preloadScreens(), PRELOAD_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isReady]);

  return (
    <AppShell>
      <AnimatePresence mode="wait">
        <PageTransition key={activeRoute} routeKey={activeRoute}>
          {activeRoute === 'home' ? <HomePage /> : <LazyScreen route={activeRoute} />}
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
