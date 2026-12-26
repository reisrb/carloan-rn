import React, { createContext, useContext } from 'react';
const colors = {
  dark: true,
  bg: '#000000',
  card: '#1C1C1E',
  cardElevated: '#2C2C2E',
  material: 'rgba(28,28,30,0.72)',
  primary: '#FFFFFF',
  onPrimary: '#000000',
  text: '#FFFFFF',
  textSecondary: '#8E8E93',
  textTertiary: '#636366',
  border: 'rgba(255,255,255,0.09)',
  separator: 'rgba(255,255,255,0.06)',
  // Compatibility aliases only — monochrome, never a colored accent.
  accent: '#FFFFFF',
  accentDark: '#FFFFFF',
  accentSubtle: 'rgba(255,255,255,0.08)',
  accentBorder: 'rgba(255,255,255,0.18)',
  spend: '#FF3B30',
  danger: '#FF3B30',
  warning: '#FF9F0A',
  success: '#30D158',
  orange: '#FF9F0A',
  shadow: { shadowColor: '#000000', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  shadowMd: { shadowColor: '#000000', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
  shadowLg: { shadowColor: '#000000', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0, shadowRadius: 0, elevation: 0 },
};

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
