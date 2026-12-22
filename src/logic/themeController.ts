import { readStoredTheme, writeStoredTheme } from '../data/themeStorage';
import type { ThemeMode } from '../data/types';

export function resolveInitialTheme(): ThemeMode {
  const stored = readStoredTheme();
  if (stored) {
    return stored;
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function persistAndApplyTheme(theme: ThemeMode): void {
  applyTheme(theme);
  writeStoredTheme(theme);
}
