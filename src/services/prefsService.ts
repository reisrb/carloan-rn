/**
 * Legacy appearance preferences. The app now has one fixed dark
 * monochrome visual, so accent/background customization no longer
 * exists. Kept only so old imports keep compiling.
 */
export type BackgroundStyle = 'neutro';

export interface AppPrefs {
  accentHex: string;
  background: BackgroundStyle;
}

const DEFAULTS: AppPrefs = { accentHex: '#FFFFFF', background: 'neutro' };

export const prefsService = {
  async load(): Promise<AppPrefs> {
    return DEFAULTS;
  },
  async save(_prefs: Partial<AppPrefs>): Promise<void> {},
};

export const PRESET_ACCENTS: { label: string; hex: string }[] = [];

export function accentDarkFor(_hex: string): string {
  return '#FFFFFF';
}
