import React, { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';

const shadowNone = {
  shadowColor: '#000000',
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0,
  shadowRadius: 0,
  elevation: 0,
};

export const darkColors = {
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
  shadow: shadowNone,
  shadowMd: shadowNone,
  shadowLg: shadowNone,
};

export type Theme = Omit<typeof darkColors, 'dark'> & { dark: boolean };

/** iOS light counterpart: grouped gray background, white cards, black actions. */
export const lightColors: Theme = {
  dark: false,
  bg: '#F2F2F7',
  card: '#FFFFFF',
  cardElevated: '#E9E9EE',
  material: 'rgba(248,248,248,0.75)',
  primary: '#000000',
  onPrimary: '#FFFFFF',
  text: '#000000',
  textSecondary: '#8E8E93',
  textTertiary: '#AEAEB2',
  border: 'rgba(0,0,0,0.09)',
  separator: 'rgba(0,0,0,0.08)',
  // Compatibility aliases only — monochrome, never a colored accent.
  accent: '#000000',
  accentDark: '#000000',
  accentSubtle: 'rgba(0,0,0,0.06)',
  accentBorder: 'rgba(0,0,0,0.16)',
  spend: '#FF3B30',
  danger: '#FF3B30',
  warning: '#FF9500',
  success: '#34C759',
  orange: '#FF9500',
  shadow: shadowNone,
  shadowMd: shadowNone,
  shadowLg: shadowNone,
};

/**
 * The app follows the phone's appearance: dark phone -> black visual,
 * light phone -> iOS grouped light visual. Both are the same monochrome,
 * fluid iOS-like identity; there is no customizable accent color or
 * background variant (those mixed the old look into every screen).
 * On the PWA, useColorScheme tracks prefers-color-scheme live.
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

export function useThemedColors(): Theme {
  const scheme = useColorScheme();
  return scheme === 'light' ? lightColors : darkColors;
}
