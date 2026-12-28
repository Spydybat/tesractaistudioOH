import { useEffect, useState } from 'react';

export type SystemTheme = 'light' | 'dark';

const LIGHT_QUERY = '(prefers-color-scheme: light)';

export function getSystemTheme(): SystemTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia(LIGHT_QUERY).matches ? 'light' : 'dark';
}

export function applySystemTheme(theme: SystemTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function initSystemThemeListener(): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(LIGHT_QUERY);
  const sync = (matches: boolean) => applySystemTheme(matches ? 'light' : 'dark');
  sync(mq.matches);
  const onChange = (event: MediaQueryListEvent) => sync(event.matches);
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }
  mq.addListener(onChange);
  return () => mq.removeListener(onChange);
}

/**
 * Read-only hook returning the active OS/browser color scheme.
 * Automatically updates on system preference changes with zero manual controls or storage.
 */
export function useSystemTheme(): SystemTheme {
  const [theme, setTheme] = useState<SystemTheme>(() => getSystemTheme());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(LIGHT_QUERY);
    const update = (matches: boolean) => {
      const next: SystemTheme = matches ? 'light' : 'dark';
      applySystemTheme(next);
      setTheme(next);
    };
    update(mq.matches);
    const onChange = (event: MediaQueryListEvent) => update(event.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return theme;
}
