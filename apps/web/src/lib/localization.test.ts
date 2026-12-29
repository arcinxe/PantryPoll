import { describe, expect, it } from 'vitest';
import { chooseGuestLanguage, localized, translate } from './localization';

describe('guest localization', () => {
  it('uses the saved preference before the browser language', () => {
    expect(chooseGuestLanguage(['en-US'], 'pl')).toBe('pl');
  });

  it('chooses Polish when it appears in the browser preference list', () => {
    expect(chooseGuestLanguage(['en-US', 'pl-PL'])).toBe('pl');
  });

  it('translates shared interface strings and falls back to the English key', () => {
    expect(translate('pl', 'Sign in')).toBe('Zaloguj się');
    expect(translate('en', 'Sign in')).toBe('Sign in');
  });

  it('falls back to Polish for an untranslated English field', () => {
    expect(localized('Herbata zielona', null, 'en')).toBe('Herbata zielona');
  });
});
