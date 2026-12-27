export { useThemedColors as useTheme, darkColors, lightColors } from './contexts/ThemeContext';
export type { Theme } from './contexts/ThemeContext';

import { darkColors, Theme } from './contexts/ThemeContext';

/**
 * Single visual system (Meu Carro em Dia-inspired), following the phone's
 * appearance: dark -> black background, #1C1C1E cards, white actions;
 * light -> #F2F2F7 background, white cards, black actions. Semantic
 * colors exist only for status (vencida/em breve/em dia). No
 * customizable accent, no card shadows. Prefer the useTheme() hook so
 * the palette tracks the system scheme; the static exports below are
 * the dark palette, kept only for non-hook compatibility.
 */
export const colors = darkColors;
export const theme: Theme = darkColors;

export const formatBRL = (value: number): string =>
  value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const generateId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2);
