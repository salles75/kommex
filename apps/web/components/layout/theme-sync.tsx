'use client';

import { useEffect } from 'react';

const themeKey = 'kommex-theme';

export function applyStoredTheme(): void {
  const saved = localStorage.getItem(themeKey);
  if (saved === 'dark' || saved === 'light') {
    document.documentElement.dataset.theme = saved;
    return;
  }
  delete document.documentElement.dataset.theme;
}

export function ThemeSync(): null {
  useEffect(() => {
    const sync = () => {
      applyStoredTheme();
      window.dispatchEvent(new Event('kommex-theme-change'));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === themeKey) sync();
    };
    sync();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return null;
}
