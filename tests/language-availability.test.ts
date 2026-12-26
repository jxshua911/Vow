import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

async function readCatalogue() {
  const source = await read('../src/lib/uiTranslations.ts');
  const marker = 'export const UI_TRANSLATIONS = ';
  const start = source.indexOf(marker);
  const end = source.lastIndexOf(' as const;');
  assert.ok(start >= 0 && end > start, 'UI translation catalogue must be a valid exported object');
  return JSON.parse(source.slice(start + marker.length, end)) as Record<string, Record<string, string>>;
}

test('VOW offers exactly the five launch languages and complete UI phrase maps', async () => {
  const i18n = await read('../src/lib/i18n.ts');
  const onboarding = await read('../src/components/Onboarding.tsx');
  const profile = await read('../src/components/Profile.tsx');
  const app = await read('../src/App.tsx');
  const catalog = await readCatalogue();

  assert.match(i18n, /SUPPORTED_VOW_LANGUAGES/);
  assert.match(i18n, /code: 'en'.*code: 'sw'.*code: 'fr'.*code: 'ar'.*code: 'es'/s);
  assert.match(onboarding, /SUPPORTED_VOW_LANGUAGES/);
  assert.match(profile, /SUPPORTED_VOW_LANGUAGES\.map/);
  assert.doesNotMatch(onboarding, /VOW_LANGUAGES\.filter\(\(language\) => language\.code === 'en'\)/);
  assert.doesNotMatch(profile, /English is the only fully supported app language/);
  assert.match(app, /installUiLocalization\(root, appLanguage\)/);
  assert.match(app, /getLanguageDirection\(appLanguage\)/);
  assert.match(app, /setActiveLanguage\(appLanguage\)/);
  assert.match(app, /handleLanguagePreview/);

  const locales = ['en', 'sw', 'fr', 'ar', 'es'];
  assert.deepEqual(Object.keys(catalog).sort(), locales.sort());
  const englishKeys = Object.keys(catalog.en).sort();
  for (const locale of locales) {
    assert.deepEqual(Object.keys(catalog[locale]).sort(), englishKeys, `Missing UI translations for ${locale}`);
  }
  for (const locale of ['sw', 'fr', 'ar', 'es']) {
    for (const key of ['Goals', 'Calendar', 'Profile', 'Make your VOW. Keep your VOW.']) {
      assert.ok(catalog[locale][key], `Missing ${locale} translation for “${key}”`);
      assert.notEqual(catalog[locale][key], key, `Untranslated ${locale} UI phrase: ${key}`);
    }
  }
});

test('Arabic uses RTL while the other launch locales remain LTR', async () => {
  const i18n = await read('../src/lib/i18n.ts');
  const css = await read('../src/index.css');
  assert.match(i18n, /language === 'ar' \? 'rtl' : 'ltr'/);
  assert.match(css, /:root\[dir='rtl'\] \{ direction: rtl; \}/);
  assert.match(css, /:root\[dir='rtl'\] input\[type='date'\]/);
  assert.match(css, /:root\[dir='rtl'\] \.border-l-2/);
});

test('the goal AI uses the saved supported locale and retains structural plan validation', async () => {
  const edge = await read('../supabase/functions/vow-goal-ai/index.ts');
  assert.match(edge, /select\("preferred_language"\)/);
  assert.match(edge, /const supportedLanguages = new Set\(\["en", "sw", "fr", "ar", "es"\]\)/);
  assert.match(edge, /preferredLanguage,\s*plannerCategory\(/);
  assert.match(edge, /language === "en"/);
  assert.match(edge, /INCOMPLETE_SESSION_TEMPLATES/);
  assert.match(edge, /INSUFFICIENT_ACTION_TREE/);
});

test('JavaScript and Android package metadata agree on the integration version', async () => {
  const packageJson = JSON.parse(await read('../package.json')) as { version: string };
  const lock = JSON.parse(await read('../package-lock.json')) as { version: string; packages: { '': { version: string } } };
  const gradle = await read('../android/app/build.gradle');
  assert.equal(packageJson.version, '2.0.6');
  assert.equal(lock.version, packageJson.version);
  assert.equal(lock.packages[''].version, packageJson.version);
  assert.ok(gradle.includes('?: "34"'));
  assert.ok(gradle.includes('?: "2.0.6"'));
});
