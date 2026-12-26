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


test('new onboarding and reminder copy is translated in every launch language', () => {
  const original = getActiveLanguage();
  const expected = {
    sw: { dashboard: 'Dashibodi', quiet: 'Hakuna muda wa utulivu uliowekwa.' },
    fr: { dashboard: 'Tableau de bord', quiet: 'Aucune période de silence n’est définie.' },
    ar: { dashboard: 'لوحة التحكم', quiet: 'لم يتم تعيين فترة هدوء.' },
    es: { dashboard: 'Panel', quiet: 'No hay un período de silencio configurado.' },
  } as const;
  try {
    for (const locale of locales) {
      setActiveLanguage(locale);
      if (locale === 'en') {
        assert.equal(translateUiText(locale, 'Dashboard'), 'Dashboard');
        assert.equal(translateUiText(locale, 'No quiet period is set.'), 'No quiet period is set.');
      } else {
        assert.equal(translateUiText(locale, 'Dashboard'), expected[locale].dashboard);
        assert.equal(translateUiText(locale, 'No quiet period is set.'), expected[locale].quiet);
      }
    }
  } finally {
    setActiveLanguage(original);
  }
});
