import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export type VowTheme = 'light' | 'dark';
export type VowThemePreference = VowTheme | 'system';

interface ThemeContextValue {
  theme: VowTheme;
  themePreference: VowThemePreference;
  setTheme: (theme: VowTheme) => void;
  setThemePreference: (preference: VowThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  themePreference: 'system',
  setTheme: () => undefined,
  setThemePreference: () => undefined,
  toggleTheme: () => undefined,
});

function getSystemTheme(): VowTheme {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

function getInitialPreference(): VowThemePreference {
  try {
    const savedPreference = localStorage.getItem('vow:theme-preference');
    if (savedPreference === 'system' || savedPreference === 'light' || savedPreference === 'dark') return savedPreference;
    // Preserve explicit choices made by earlier app versions. New installs use system mode.
    const legacyTheme = localStorage.getItem('vow:theme');
    if (legacyTheme === 'light' || legacyTheme === 'dark') return legacyTheme;
  } catch {
    // Storage may be unavailable during first render.
  }
  return 'system';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themePreference, setThemePreferenceState] = useState<VowThemePreference>(getInitialPreference);
  const [systemTheme, setSystemTheme] = useState<VowTheme>(getSystemTheme);
  const theme: VowTheme = themePreference === 'system' ? systemTheme : themePreference;
  const [showThemeSplash, setShowThemeSplash] = useState(false);
  const timerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    try {
      localStorage.setItem('vow:theme', theme);
      localStorage.setItem('vow:theme-preference', themePreference);
    } catch {
      // Storage may be unavailable in private browsing or under device policy.
    }
  }, [theme, themePreference]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      const nextTheme: VowTheme = event.matches ? 'dark' : 'light';
      if (themePreference === 'system' && nextTheme !== theme) showSplashAfterSwitch();
      setSystemTheme(nextTheme);
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [themePreference, theme]);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  function showSplashAfterSwitch() {
    setShowThemeSplash(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setShowThemeSplash(false), 900);
  }

  function setThemePreference(nextPreference: VowThemePreference) {
    const nextTheme = nextPreference === 'system' ? systemTheme : nextPreference;
    if (nextTheme !== theme) showSplashAfterSwitch();
    setThemePreferenceState(nextPreference);
  }

  function setTheme(nextTheme: VowTheme) {
    setThemePreference(nextTheme);
  }

  function toggleTheme() {
    setThemePreference(theme === 'light' ? 'dark' : 'light');
  }

  return <ThemeContext.Provider value={{ theme, themePreference, setTheme, setThemePreference, toggleTheme }}>
    {children}
    {showThemeSplash && (
      <div className="vow-theme-splash" data-theme={theme} role="status" aria-label={`Switched to ${theme} mode`}>
        <img className="vow-theme-splash-logo" src={theme === 'dark' ? '/vow-splash-dark.webp' : '/vow-splash-light.webp'} alt="VOW" />
      </div>
    )}
  </ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() { return useContext(ThemeContext); }
