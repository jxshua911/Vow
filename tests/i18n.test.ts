import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getActiveLanguage,
  getIntlLocale,
  getLanguageDirection,
  setActiveLanguage,
  translateUiText,
} from '../src/lib/i18n.ts';
import { formatDate, formatRelative, formatTime } from '../src/lib/dates.ts';

const locales = ['en', 'sw', 'fr', 'ar', 'es'] as const;

test('all launch locales expose the expected direction and date locale', () => {
  assert.deepEqual(locales.map((locale) => getLanguageDirection(locale)), ['ltr', 'ltr', 'ltr', 'rtl', 'ltr']);
  assert.deepEqual(locales.map((locale) => getIntlLocale(locale)), ['en-GB', 'sw-TZ', 'fr-FR', 'ar', 'es-ES']);
});

test('relative-date labels use the active locale for every launch language', () => {
  const original = getActiveLanguage();
  const expected = {
    en: 'In 2 days',
    sw: 'Baada ya siku 2',
    fr: 'Dans 2 jours',
    ar: 'خلال يومين',
    es: 'En 2 días',
  };
  try {
    for (const locale of locales) {
      setActiveLanguage(locale);
      const future = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      assert.equal(formatRelative(future), expected[locale]);
    }
  } finally {
    setActiveLanguage(original);
  }
});

test('relative-date empty labels and translated Today use the selected locale', () => {
  const original = getActiveLanguage();
  try {
    for (const locale of locales) {
      setActiveLanguage(locale);
      assert.equal(formatRelative(new Date().toISOString()), translateUiText(locale, 'Today'));
      assert.equal(formatRelative(null), translateUiText(locale, 'Unscheduled'));
      assert.equal(formatDate(null), translateUiText(locale, 'No deadline'));
      assert.equal(formatTime(null), translateUiText(locale, 'No time set'));
    }
  } finally {
    setActiveLanguage(original);
  }
});
