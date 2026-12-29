import type { Language } from './localization';

export type ThemePreference = 'system' | 'light' | 'dark';
export type AppearancePreferences = { language: Language; theme: ThemePreference; effective: 'light' | 'dark' };
export type AppearanceContext = {
  preferences: AppearancePreferences;
  applyLanguage: (language: Language, persist?: boolean) => void;
  applyTheme: (theme: ThemePreference) => void;
};
