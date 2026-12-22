import type { ReactNode } from 'react';
import type { DatabaseConnectionState, PageId, ThemeMode } from '../../data/types';
import { getNavItem } from '../../logic/navigation';
import { FloatingNav } from './FloatingNav';
import { TopBar } from './TopBar';

export interface AppShellProps {
  activePage: PageId;
  onSelectPage: (pageId: PageId) => void;
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  dbStatus: DatabaseConnectionState;
  connectionOnline: boolean;
  isPhoneMode: boolean;
  children: ReactNode;
}

export function AppShell({
  activePage,
  onSelectPage,
  theme,
  onThemeChange,
  dbStatus,
  connectionOnline,
  isPhoneMode,
  children,
}: AppShellProps) {
  const currentItem = getNavItem(activePage);
  const statusLabel = !connectionOnline
    ? 'Laptop unreachable'
    : dbStatus.state === 'ready'
      ? isPhoneMode
        ? 'Connected to laptop'
        : 'Local DB ready'
      : dbStatus.state === 'error'
        ? 'Local DB offline'
        : 'Connecting to DB';

  return (
    <div className="app-shell">
      <TopBar
        title={currentItem.label}
        theme={theme}
        onThemeChange={onThemeChange}
      />

      <FloatingNav activePage={activePage} onSelectPage={onSelectPage} />

      <div className="main-column">
        <main className="page-content">
          <div
            key={activePage}
            className={`page-frame page-enter${
              activePage === 'leads' || activePage === 'outreach' || activePage === 'follow-ups'
                ? ' page-frame--wide'
                : ''
            }`}
          >
            {!connectionOnline ? (
              <div className="inline-banner inline-banner--error offline-banner" role="alert">
                Cannot reach the Groot server on your laptop. Make sure the laptop is on, Groot is running, and your phone is on the same Wi-Fi.
              </div>
            ) : null}
            {children}
          </div>
        </main>

        <footer className="app-footer" title={dbStatus.state === 'error' ? dbStatus.message : undefined}>
          <span className="db-status" data-state={!connectionOnline ? 'error' : dbStatus.state}>
            <span className="db-status-square" aria-hidden="true" />
            <span className="db-status-label">{statusLabel}</span>
          </span>
          {connectionOnline && dbStatus.state === 'ready' ? (
            <span className="db-status-version tabular-nums">v{dbStatus.health.schemaVersion}</span>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
