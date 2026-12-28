import { describe, expect, it } from 'vitest';
import { chooseGuestLanguage, localized } from './localization';

describe('guest localization', () => {
  it('uses the saved preference before the browser language', () => {
    expect(chooseGuestLanguage(['en-US'], 'pl')).toBe('pl');
  });

  it('chooses Polish when it appears in the browser preference list', () => {
    expect(chooseGuestLanguage(['en-US', 'pl-PL'])).toBe('pl');
  });

  it('falls back to Polish for an untranslated English field', () => {
    expect(localized('Herbata zielona', null, 'en')).toBe('Herbata zielona');
  });
});
