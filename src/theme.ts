export { useThemedColors as useTheme } from './contexts/ThemeContext';

/**
 * Single visual system (Meu Carro em Dia-inspired): fixed dark,
 * black background, #1C1C1E cards, monochrome white/black actions.
 * Semantic colors exist only for status (vencida/em breve/em dia).
 * No customizable accent, no light/old theme, no card shadows.
 */
export const colors = {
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

export type Theme = typeof colors;

// Static fallback (used in CurrencyInput and other non-hook contexts)
export const theme: Theme = colors;

export const formatBRL = (value: number): string =>
  value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const generateId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2);
