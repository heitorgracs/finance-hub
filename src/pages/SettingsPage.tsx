import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AllocationSettings } from '../components/settings/AllocationSettings';
import { PreferenceSettings } from '../components/settings/PreferenceSettings';
import { RuleSettings } from '../components/settings/RuleSettings';
import { SETTINGS_TAB_EVENT, clearRequestedSettingsTab, getRequestedSettingsTab, type SettingsTab } from '../components/settings/tabRequest';
import { SPRING_SNAPPY } from '../components/ui/MotionPrimitives';
import { PageHeader } from '../components/ui/PageHeader';
import { getAllocationHeadline } from '../domain/stories/budget';
import type { FinanceState } from '../domain/types';
import { useFinance } from '../store/FinanceContext';
import { cn } from '../utils/format';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'metas', label: 'Metas' },
  { id: 'regras', label: 'Regras' },
  { id: 'preferencias', label: 'Preferências e conexões' },
];

function getHeadline(tab: SettingsTab, state: FinanceState): string {
  if (tab === 'metas') return getAllocationHeadline(state.buckets.map((b) => b.targetPercent));
  if (tab === 'regras') {
    const on = state.rules.filter((rule) => rule.enabled).length;
    if (on === 0) return 'Nenhuma regra ativa.';
    return on === 1 ? 'Uma regra classifica\nseus lançamentos.' : `${on} regras classificam\nseus lançamentos.`;
  }
  const failed = state.connections.filter((c) => c.status === 'LOGIN_ERROR');
  if (failed.length > 0) return `Entre de novo em ${failed.map((c) => c.institutionName).join(' e ')}.`;
  const count = state.connections.length;
  if (count === 0) return 'Nenhuma instituição conectada.';
  return count === 1 ? 'Uma instituição conectada.' : `${count} instituições conectadas.`;
}

export function SettingsPage() {
  const { state } = useFinance();
  const [tab, setTab] = useState<SettingsTab>(() => getRequestedSettingsTab() ?? 'metas');
  useEffect(() => {
    clearRequestedSettingsTab();
    const show = () => {
      setTab((current) => getRequestedSettingsTab() ?? current);
      window.scrollTo(0, 0);
    };
    window.addEventListener(SETTINGS_TAB_EVENT, show);
    return () => {
      window.removeEventListener(SETTINGS_TAB_EVENT, show);
      clearRequestedSettingsTab();
    };
  }, []);

  return (
    <div>
      <PageHeader title="Configurações" code="CFG" headline={getHeadline(tab, state)} />

      <div role="tablist" aria-label="Seções de Configurações" data-ref="CFG-03" className="-ml-3.5 mb-9 mt-6 flex flex-wrap gap-1">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-testid={`settings-tab-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              'relative h-10 whitespace-nowrap rounded-full px-3.5 text-base transition-colors',
              tab === id
                ? 'font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            {tab === id && (
              <motion.span
                layoutId="settings-tab"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-full bg-[var(--bg-elevated)]"
              />
            )}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      {tab === 'metas' && <AllocationSettings />}
      {tab === 'regras' && <RuleSettings />}
      {tab === 'preferencias' && <PreferenceSettings />}
    </div>
  );
}
