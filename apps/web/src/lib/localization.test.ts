import { describe, expect, it } from 'vitest';
import { chooseGuestLanguage, localized, translate } from './localization';

describe('guest localization', () => {
  it('uses the saved preference before the browser language', () => {
    expect(chooseGuestLanguage(['en-US'], 'pl')).toBe('pl');
  });

  it('chooses the first supported browser language and recognizes regional tags', () => {
    expect(chooseGuestLanguage(['en-US', 'pl-PL'])).toBe('en');
    expect(chooseGuestLanguage(['fr-FR', 'pl-PL', 'en-US'])).toBe('pl');
  });

  it('translates shared interface strings and falls back to the English key', () => {
    expect(translate('pl', 'Sign in')).toBe('Zaloguj się');
    expect(translate('en', 'Sign in')).toBe('Sign in');
  });

  it('falls back to Polish for an untranslated English field', () => {
    expect(localized('Herbata zielona', null, 'en')).toBe('Herbata zielona');
  });
});
