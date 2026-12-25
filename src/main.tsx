import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { isDemoSession } from './data/demoSession';

async function start(): Promise<void> {
  // Loaded only when asked for: the invented data stays out of the code of the real app
  const provider = isDemoSession()
    ? new (await import('./data/demoProvider')).DemoSessionProvider()
    : undefined;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App provider={provider} />
    </StrictMode>
  );
}

void start();
