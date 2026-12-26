import React, { createContext, useContext } from 'react';
import { colors } from '../theme';

/**
 * The app has one fixed visual identity: dark, monochrome, iOS-like.
 * There is no light theme, customizable accent color, or background
 * variant anymore — those were the source of the mixed old/new look.
 * The prefs API is kept as a no-op so existing imports keep compiling.
 */
interface ThemeContextValue {
  accentHex: string;
  background: string;
  setAccent: (hex: string) => void;
  setBackground: (bg: string) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  accentHex: '#FFFFFF',
  background: 'neutro',
  setAccent: () => {},
  setBackground: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeContext.Provider
    value={{ accentHex: '#FFFFFF', background: 'neutro', setAccent: () => {}, setBackground: () => {} }}
  >
    {children}
  </ThemeContext.Provider>
);

export const useThemePrefs = () => useContext(ThemeContext);

export function useThemedColors() {
  return colors;
}
