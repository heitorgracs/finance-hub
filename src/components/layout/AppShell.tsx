import React, { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, CircleCheck, Eye, EyeOff, CircleHelp, Moon, RefreshCw, Sun } from 'lucide-react';
import { getPendingTasks, getPendingTitle, type PendingId } from '../../domain/stories/pending';
import type { RouteId } from '../../domain/types';
import { useKeyboardNavigation } from '../../hooks/useKeyboardNavigation';
import { OfflineBanner, OfflineScreen } from './OfflineNotice';
import { ScreenGuide } from './ScreenGuide';
import { DemoBanner, Welcome } from './Welcome';
import { openUpdateWindow, useAppUpdate } from '../../data/appUpdate';
import { isDemoSession } from '../../data/demoSession';
import { useFinance } from '../../store/FinanceContext';
import { cn, formatSyncTimestampBR } from '../../utils/format';
import { requestSettingsTab } from '../settings/tabRequest';
import { DropdownMenu, ToastStack, type DropdownMenuItem } from '../ui/DataTableControls';
import { Logo } from '../ui/Logo';
import { TipContent, useHoverTip } from '../ui/HoverTip';
import { SetupFlow } from '../setup/SetupFlow';
import { AppUpdateWindow } from './AppUpdateWindow';
import { MonthSwitch } from './MonthSwitch';
import { ReferenceOverlay } from './ReferenceOverlay';
import { UpdatesPanel } from './UpdatesPanel';
import { Modal, SPRING_SNAPPY } from '../ui/MotionPrimitives';

interface NavItem {
  id: RouteId;
  label: string;
  shortcut: string;
}

interface Section {
  label: string;
  /** The first page is the one the section opens. */
  pages: NavItem[];
}

const SECTIONS: Section[] = [
  { label: 'Início', pages: [{ id: 'home', label: 'Início', shortcut: '1' }] },
  { label: 'Orçamento', pages: [{ id: 'budget', label: 'Orçamento', shortcut: '3' }] },
  { label: 'Transações', pages: [{ id: 'transactions', label: 'Transações', shortcut: '2' }] },
  {
    label: 'Contas',
    pages: [
      { id: 'accounts', label: 'Saldos', shortcut: '4' },
      { id: 'invoices', label: 'Faturas', shortcut: '5' },
      { id: 'debts', label: 'Dívidas', shortcut: '7' },
    ],
  },
  {
    label: 'Patrimônio',
    pages: [
      { id: 'investments', label: 'Investimentos', shortcut: '6' },
      { id: 'yields', label: 'Rendimentos', shortcut: '0' },
    ],
  },
];

/** Reached from the profile menu. */
const SETTINGS_SECTION: Section = {
  label: 'Ajustes',
  pages: [
    { id: 'settings', label: 'Configurações', shortcut: '9' },
    { id: 'tags', label: 'Tags', shortcut: '8' },
  ],
};

const NAV_ITEMS = [...SECTIONS, SETTINGS_SECTION].flatMap((section) => section.pages);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const TOOL_BUTTON =
  'inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-full px-2.5 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-60';

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    state,
    activeRoute,
    setActiveRoute,
    goBack,
    goForward,
    goToPreviousMonth,
    goToNextMonth,
    theme,
    toggleTheme,
    privacyMode,
    togglePrivacyMode,
    isReady,
    toasts,
    dismissToast,
    isSyncing,
    syncAll,
    resetDemoData,
    canResetDemo,
    offlineCopy,
    setSetupStatus,
    navigateToTransactions,
    backendStatus,
  } = useFinance();

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [codesOn, setCodesOn] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [hoveredSection, setHoveredSection] = useState<string | null>(null);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const { bind, hide } = useHoverTip();

  const latestSyncLabel = useMemo(() => {
    const timestamps = state.connections
      .map((c) => c.lastSyncedAt)
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a));
    return timestamps[0] ? formatSyncTimestampBR(timestamps[0]) : null;
  }, [state.connections]);

  const failedConnections = state.connections.filter((c) => c.status === 'LOGIN_ERROR');
  const hasSyncError = failedConnections.length > 0;
  const initials = getInitials(state.preferences.userName);
  const section =
    [...SECTIONS, SETTINGS_SECTION].find((s) => s.pages.some((p) => p.id === activeRoute)) ??
    SECTIONS[0];

  useKeyboardNavigation({
    onNavigate: setActiveRoute,
    onBack: goBack,
    onForward: goForward,
    onPreviousMonth: goToPreviousMonth,
    onNextMonth: goToNextMonth,
    shortcutsModalOpen: shortcutsOpen,
    onToggleShortcutsModal: () => setShortcutsOpen((prev) => !prev),
    onCloseShortcutsModal: () => setShortcutsOpen(false),
    onToggleReference: () => setCodesOn((prev) => !prev),
  });

  // An empty screen does not deserve a tab: Contas links to it, and so does the shortcut
  const pages = section.pages.filter(
    (page) => page.id !== 'debts' || state.debts.length > 0 || activeRoute === 'debts'
  );

  // Without data these screens would only say R$ 0,00
  const isWelcome =
    isReady &&
    !offlineCopy &&
    ['home', 'budget', 'transactions', 'invoices', 'yields'].includes(activeRoute) &&
    [state.accounts, state.transactions, state.connections, state.b3Positions].every((list) => list.length === 0);
  const isSetup =
    isReady &&
    !offlineCopy &&
    !isWelcome &&
    (state.setup === 'PENDING' || state.setup === 'REVIEW') &&
    ['home', 'budget', 'transactions'].includes(activeRoute);
  const canGuide = isReady && !isWelcome && !isSetup && (!offlineCopy || offlineCopy.exists);

  const { info: appVersion } = useAppUpdate();
  const newVersion = appVersion?.canUpdate && state.preferences.checkForUpdates !== false ? appVersion.latest?.version : undefined;
  const pending = useMemo(() => getPendingTasks(state, newVersion, backendStatus.cloudFolder), [state, newVersion, backendStatus.cloudFolder]);
  const canAnswer = isReady && !isWelcome && !offlineCopy;
  const pendingTitle = getPendingTitle(pending.length);
  const toSettings = () => {
    requestSettingsTab('preferencias');
    setActiveRoute('settings');
  };
  const solve: Record<PendingId, () => void> = {
    cloud: toSettings,
    bank: toSettings,
    audit: toSettings,
    setup: () => {
      setSetupStatus('PENDING');
      setActiveRoute('home');
    },
    review: () => navigateToTransactions({ needsReview: true }),
    cofrinhos: () => setActiveRoute('yields'),
    update: openUpdateWindow,
    recurrences: () => navigateToTransactions({ tab: 'recurrence' }),
    tags: () => navigateToTransactions({}),
  };
  const pendingItem: DropdownMenuItem = {
    code: 'GER-19',
    ...(pending.length === 0
      ? {
          label: pendingTitle,
          icon: <CircleCheck className="h-4 w-4 text-[var(--semantic-income)]" />,
          isNote: true,
          testId: 'pending-none',
          onClick: () => undefined,
        }
      : {
          label: pendingTitle,
          icon: <span className="h-2 w-2 rounded-full bg-[var(--semantic-alert)]" />,
          end: <ChevronRight className="h-4 w-4" />,
          isStrong: true,
          testId: 'pending-open',
          onClick: () => undefined,
          submenu: {
            title: 'Pendências',
            items: pending.map((task) => ({
              label: task.label,
              end: task.note ?? task.count ?? <ChevronRight className="h-4 w-4" />,
              testId: `pending-${task.id}`,
              onClick: solve[task.id],
            })),
          },
        }),
  };

  const highlighted = hoveredSection ?? section.label;

  // Another screen starts at its headline, not where the previous one was scrolled to
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [activeRoute]);

  return (
    <div className="min-h-screen w-full bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 bg-[var(--bg-canvas)]">
        <div className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center gap-x-6 px-4 pt-2 md:gap-x-3 lg:gap-x-6 sm:px-8 md:h-[68px] md:flex-nowrap md:pt-0">
          <button
            type="button"
            onClick={() => setActiveRoute('home')}
            data-ref="GER-01"
            className="flex flex-1 items-center gap-2.5 whitespace-nowrap rounded-[6px] text-left text-lg font-semibold tracking-tight md:flex-none"
          >
            <Logo className="h-[22px] w-auto shrink-0" />
            Finance Hub
          </button>

          <nav
            aria-label="Navegação principal" data-ref="GER-02"
            onPointerLeave={() => setHoveredSection(null)}
            className="order-last -mx-2 flex basis-full items-center overflow-x-auto [scrollbar-width:none] md:order-none md:mx-0 md:flex-1 md:basis-auto"
          >
            {SECTIONS.map((item) => {
              const isActive = item === section;
              return (
                <button
                  key={item.label}
                  type="button"
                  data-testid={`nav-${item.pages[0].id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onPointerEnter={(e) => e.pointerType !== 'touch' && setHoveredSection(item.label)}
                  onClick={() => setActiveRoute(item.pages[0].id)}
                  className={cn(
                    'relative h-10 shrink-0 rounded-full px-[7px] text-[14px] transition-colors sm:px-3.5 lg:text-base',
                    isActive
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {highlighted === item.label && (
                    <motion.span
                      layoutId="nav-highlight"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-[var(--bg-elevated)]"
                    />
                  )}
                  <span className="relative">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <MonthSwitch />

          <div className="flex shrink-0 items-center" data-ref="GER-04">
            <button
              type="button"
              data-testid="sync-all-btn" data-ref="GER-04.a"
              disabled={isSyncing}
              onClick={() => void syncAll()}
              aria-label={
                hasSyncError
                  ? 'Sincronizar Pluggy e B3. Há conexão para reconectar'
                  : 'Sincronizar Pluggy e B3'
              }
              className={TOOL_BUTTON}
              {...bind(
                <TipContent
                  title={
                    isSyncing
                      ? 'Sincronizando'
                      : latestSyncLabel
                        ? `Atualizado ${latestSyncLabel.toLowerCase()}`
                        : 'Nenhuma instituição conectada'
                  }
                  note={
                    hasSyncError
                      ? `Precisa entrar de novo: ${failedConnections.map((c) => c.institutionName).join(', ')}`
                      : undefined
                  }
                  action="Clique para buscar Pluggy e B3 agora."
                />
              )}
            >
              <RefreshCw
                className={cn(
                  'h-[18px] w-[18px]',
                  isSyncing && 'animate-spin'
                )}
              />
            </button>
            <UpdatesPanel />

            <button
              type="button"
              data-testid="privacy-toggle" data-ref="GER-04.b"
              onClick={togglePrivacyMode}
              aria-pressed={privacyMode}
              aria-label={privacyMode ? 'Mostrar valores' : 'Ocultar valores'}
              title={privacyMode ? 'Mostrar valores' : 'Ocultar valores'}
              className={cn(TOOL_BUTTON, privacyMode && 'text-[var(--text-primary)]')}
            >
              {privacyMode ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
            </button>

            <button
              type="button"
              data-testid="theme-toggle" data-ref="GER-04.c"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className={TOOL_BUTTON}
            >
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            {canGuide && (
              <button
                type="button"
                data-testid="guide-btn" data-ref="GER-04.f"
                onClick={() => setGuideOpen(true)}
                aria-label="Guia desta tela"
                title="Guia desta tela"
                className={TOOL_BUTTON}
              >
                <CircleHelp className="h-[18px] w-[18px]" />
              </button>
            )}

            <DropdownMenu
              align="right"
              menuClassName="w-[276px]"
              trigger={
                <button
                  type="button"
                  data-testid="profile-menu-btn" data-ref="GER-04.d"
                  aria-label={canAnswer ? `Ajustes e perfil. ${pendingTitle}` : 'Ajustes e perfil'}
                  {...(canAnswer ? bind(<TipContent title={pendingTitle} />) : {})}
                  onClick={hide}
                  className={cn(
                    'relative ml-2 inline-flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold transition-colors',
                    section === SETTINGS_SECTION
                      ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-text)]'
                  )}
                >
                  {canAnswer && (
                    <span
                      aria-hidden
                      data-testid="pending-ring"
                      data-pending={pending.length}
                      className={cn(
                        'pointer-events-none absolute -inset-[5px] rounded-full border-[2.5px] transition-colors duration-500',
                        pending.length > 0 ? 'border-[var(--semantic-alert)]' : 'border-[var(--semantic-income)]'
                      )}
                    />
                  )}
                  {initials}
                </button>
              }
              items={[
                ...(canAnswer ? [pendingItem] : []),
                ...SETTINGS_SECTION.pages.map((page, i) => ({
                  label: page.label,
                  onClick: () => setActiveRoute(page.id),
                  dividerBefore: canAnswer && i === 0,
                })),
                ...(isReady && !offlineCopy && state.transactions.length > 0
                  ? [
                      {
                        label: 'Pré-configuração',
                        onClick: () => {
                          if (!isSetup) setSetupStatus('REVIEW');
                          setActiveRoute('home');
                        },
                      },
                    ]
                  : []),
                { label: 'Atalhos de teclado', onClick: () => setShortcutsOpen(true) },
                {
                  label: codesOn ? 'Esconder códigos da tela' : 'Mostrar códigos da tela',
                  onClick: () => setCodesOn((prev) => !prev),
                },
                ...(canResetDemo
                  ? [
                      {
                        label: 'Resetar dados demo',
                        onClick: resetDemoData,
                        danger: true,
                        dividerBefore: true,
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        </div>
      </header>

      <main
        aria-busy={!isReady}
        className="mx-auto w-full max-w-[1360px] min-w-0 px-4 pb-16 pt-4 sm:px-8 sm:pt-6"
      >
        {pages.length > 1 && (
          <nav
            aria-label={`Páginas de ${section.label}`} data-ref="GER-03"
            className="mb-6 flex gap-6 overflow-x-auto border-b border-[var(--border-subtle)] [scrollbar-width:none]"
          >
            {pages.map((page) => (
              <button
                key={page.id}
                type="button"
                data-testid={`subnav-${page.id}`}
                aria-current={activeRoute === page.id ? 'page' : undefined}
                onClick={() => setActiveRoute(page.id)}
                className={cn(
                  'relative h-10 shrink-0 text-sm transition-colors',
                  activeRoute === page.id
                    ? 'font-semibold text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {page.label}
                {activeRoute === page.id && (
                  <motion.span
                    layoutId="subnav-line"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--text-primary)]"
                  />
                )}
              </button>
            ))}
          </nav>
        )}
        {/* Numbers only appear once the stored data is read, never the sample first */}
        {!isReady && <p data-ref="GER-11" className="py-10 text-[var(--text-secondary)]">Lendo seus dados…</p>}
        {isReady && offlineCopy?.exists && <OfflineBanner savedAt={offlineCopy.savedAt} />}
        {isDemoSession() && <DemoBanner onOpenGuide={() => setGuideOpen(true)} />}
        {isReady && (offlineCopy && !offlineCopy.exists ? <OfflineScreen /> : isWelcome ? <Welcome /> : isSetup ? <SetupFlow /> : children)}
      </main>

      {/* Global Notifications */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {codesOn && <ReferenceOverlay />}
      {guideOpen && canGuide && <ScreenGuide key={activeRoute} route={activeRoute} onClose={closeGuide} />}

      <AppUpdateWindow />

      {/* Keyboard Shortcuts Modal */}
      <Modal
        code="GER-10"
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Atalhos"
        subtitle="Teclado e botões laterais do mouse."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 text-xs" data-testid="keyboard-shortcuts-modal">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--accent)]">
              Histórico (Voltar / Avançar)
            </p>
            <div className="space-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">Voltar para tela anterior</span>
                <div className="flex items-center gap-1.5 font-mono-num text-xs">
                  <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-primary)]">
                    Alt + ←
                  </kbd>
                  <span className="text-[var(--text-tertiary)]">ou</span>
                  <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--accent)]">
                    MB4
                  </kbd>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">Avançar para próxima tela</span>
                <div className="flex items-center gap-1.5 font-mono-num text-xs">
                  <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-primary)]">
                    Alt + →
                  </kbd>
                  <span className="text-[var(--text-tertiary)]">ou</span>
                  <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--accent)]">
                    MB5
                  </kbd>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--accent)]">
              Páginas (1–9, 0 ou Alt + tecla)
            </p>
            <div className="grid grid-cols-1 gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 sm:grid-cols-2">
              {NAV_ITEMS.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-[var(--text-secondary)]">{item.label}</span>
                  <kbd className="shrink-0 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-num text-xs text-[var(--text-primary)]">
                    {item.shortcut}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--accent)]">
              Período &amp; Interface
            </p>
            <div className="space-y-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">Mês anterior / Próximo mês</span>
                <div className="flex items-center gap-1.5 font-mono-num text-xs">
                  <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-primary)]">
                    [
                  </kbd>
                  <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-primary)]">
                    ]
                  </kbd>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">Abrir ou fechar este guia</span>
                <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-num text-xs text-[var(--text-primary)]">
                  ?
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">Mostrar os códigos da tela</span>
                <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-num text-xs text-[var(--text-primary)]">
                  Alt + M
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">Fechar modal ativo</span>
                <kbd className="rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-num text-xs text-[var(--text-primary)]">
                  Esc
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
