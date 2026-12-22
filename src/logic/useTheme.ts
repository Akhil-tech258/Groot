import { useCallback, useEffect, useState } from 'react';
import type { ThemeMode } from '../data/types';
import { persistAndApplyTheme, resolveInitialTheme } from './themeController';

export interface ThemeController {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

export function useTheme(): ThemeController {
  const [theme, setThemeState] = useState<ThemeMode>(() => resolveInitialTheme());

  useEffect(() => {
    persistAndApplyTheme(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    persistAndApplyTheme(next);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next: ThemeMode = current === 'light' ? 'dark' : 'light';
      persistAndApplyTheme(next);
      return next;
    });
  }, []);

  return { theme, setTheme, toggleTheme };
}
