'use client';

import { IconMoon, IconSun } from '@tabler/icons-react';

export function ThemeToggle(): React.ReactNode {
  function toggle() {
    const nextDark = document.documentElement.dataset.theme !== 'dark';
    const theme = nextDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem('kommex-theme', theme);
    window.dispatchEvent(new Event('kommex-theme-change'));
  }

  return (
    <button
      type="button"
      className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-subtle hover:text-foreground"
      aria-label="Alternar tema"
      title="Alternar tema"
      onClick={toggle}
    >
      <IconSun className="theme-when-dark size-5" />
      <IconMoon className="theme-when-light size-5" />
    </button>
  );
}
