import { useCallback, useEffect, useState } from 'react';

export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function getSystemDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

function getStoredOverride(): ResolvedTheme | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function resolveTheme(): ResolvedTheme {
  const override = getStoredOverride();
  if (override) {
    return override;
  }
  return getSystemDark() ? 'dark' : 'light';
}

function applyThemeToDom(override: ResolvedTheme | null, resolved: ResolvedTheme): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = override ?? 'light dark';
  }
  document.documentElement.classList.toggle('dark', resolved === 'dark');
}

export function useTheme() {
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    typeof window !== 'undefined' ? resolveTheme() : 'light',
  );

  useEffect(() => {
    const sync = () => {
      const override = getStoredOverride();
      const next = override ?? (getSystemDark() ? 'dark' : 'light');
      applyThemeToDom(override, next);
      setResolvedTheme(next);
    };

    sync();

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', sync);
    window.addEventListener('storage', sync);

    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const current = resolveTheme();
    const target: ResolvedTheme = current === 'dark' ? 'light' : 'dark';
    const systemTheme: ResolvedTheme = getSystemDark() ? 'dark' : 'light';

    try {
      if (target === systemTheme) {
        localStorage.removeItem(STORAGE_KEY);
        applyThemeToDom(null, target);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
        applyThemeToDom(target, target);
      }
    } catch {
      applyThemeToDom(target, target);
    }

    setResolvedTheme(target);
  }, []);

  return { resolvedTheme, toggleTheme };
}

