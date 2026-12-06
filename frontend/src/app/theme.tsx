import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

type Theme = 'light' | 'dark';
const Context = createContext<{ theme: Theme; toggle(): void }>({ theme: 'dark', toggle() {} });

function initialTheme(): Theme {
  try {
    const saved = JSON.parse(localStorage.getItem('DSA_THEME') ?? 'null');
    if (saved?.data === 'light' || saved?.data === 'dark') return saved.data;
  } catch { /* Fall back to the preference applied before first paint. */ }
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const chosen = useRef(false);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#05070b' : '#f8fafc');
    // Persist only an explicit choice: writing the OS-derived default would freeze it forever.
    if (!chosen.current) return;
    try { localStorage.setItem('DSA_THEME', JSON.stringify({ _version: 1, data: theme })); }
    catch { /* The theme stays selected for this page when storage is disabled. */ }
  }, [theme]);
  return <Context.Provider value={{ theme, toggle: () => { chosen.current = true; setTheme((value) => value === 'dark' ? 'light' : 'dark'); } }}>{children}</Context.Provider>;
}
export const useTheme = () => useContext(Context);
