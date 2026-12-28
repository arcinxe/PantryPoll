export type GuestLanguage = 'pl' | 'en';

export function chooseGuestLanguage(preferred: readonly string[], saved?: string | null): GuestLanguage {
  if (saved === 'pl' || saved === 'en') return saved;
  return preferred.some((language) => language.toLowerCase().startsWith('pl')) ? 'pl' : 'en';
}

export function localized(polish: string | null | undefined, english: string | null | undefined, language: GuestLanguage): string {
  return language === 'en' && english?.trim() ? english : polish ?? '';
}
