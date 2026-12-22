import type { ThemeMode } from '../../data/types';
import { GrootMark } from '../icons/Icons';
import { ThemeSwitch } from './ThemeSwitch';

export interface TopBarProps {
  title: string;
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
}

export function TopBar({ title, theme, onThemeChange }: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <span className="topbar-brand" aria-label="Groot">
          <span className="brand-mark">
            <GrootMark size={17} />
          </span>
          <span className="brand-name">Groot</span>
        </span>
        <span className="topbar-divider" aria-hidden="true" />
        <h1 className="topbar-title">{title}</h1>
      </div>

      <ThemeSwitch
        theme={theme}
        onChange={onThemeChange}
        variant="compact"
        ariaLabel="Theme toggle"
      />
    </header>
  );
}
