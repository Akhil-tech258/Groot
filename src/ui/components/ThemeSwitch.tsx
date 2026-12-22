import type { KeyboardEvent } from 'react';
import type { ThemeMode } from '../../data/types';
import { MoonGlyph, SunGlyph } from '../icons/Icons';

export interface ThemeSwitchProps {
  theme: ThemeMode;
  onChange: (next: ThemeMode) => void;
  variant?: 'compact' | 'full';
  ariaLabel?: string;
}

export function ThemeSwitch({
  theme,
  onChange,
  variant = 'compact',
  ariaLabel = 'Theme',
}: ThemeSwitchProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      onChange('dark');
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      onChange('light');
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange('light');
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange('dark');
    }
  };

  return (
    <div
      className={`theme-switch theme-switch--${variant}`}
      data-mode={theme}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
    >
      <span className="theme-switch-thumb" aria-hidden="true" />
      <button
        type="button"
        role="radio"
        aria-checked={theme === 'light'}
        tabIndex={theme === 'light' ? 0 : -1}
        className="theme-switch-option tactile-press"
        onClick={() => onChange('light')}
      >
        <SunGlyph size={variant === 'full' ? 15 : 14} />
        <span>Light</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={theme === 'dark'}
        tabIndex={theme === 'dark' ? 0 : -1}
        className="theme-switch-option tactile-press"
        onClick={() => onChange('dark')}
      >
        <MoonGlyph size={variant === 'full' ? 14 : 13} />
        <span>Dark</span>
      </button>
    </div>
  );
}
