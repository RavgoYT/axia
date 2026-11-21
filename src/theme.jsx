// theme.jsx — reconstructed drop-in (the original was not in the uploaded
// zip). API matches every existing call site: useTheme() -> { theme,
// setTheme, toggleTheme } with theme in {'light','dark'}, mirrored onto
// <html data-theme="..."> so global.css tokens switch, persisted so a
// reload keeps the person's choice.
import { createContext, useContext, useEffect, useState, useCallback } from 'react';

const ThemeContext = createContext({ theme: 'light', setTheme: () => {}, toggleTheme: () => {} });

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('graphtool:theme') || 'light'; } catch { return 'light'; }
  });
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('graphtool:theme', theme); } catch { /* private mode */ }
  }, [theme]);
  const toggleTheme = useCallback(() => setTheme(t => (t === 'dark' ? 'light' : 'dark')), []);
  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() { return useContext(ThemeContext); }
