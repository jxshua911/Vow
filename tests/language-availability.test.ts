import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('VOW only offers languages that are fully translated across the app', async () => {
  const onboarding = await readFile(new URL('../src/components/Onboarding.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/Profile.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const goalAi = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');

  assert.match(onboarding, /VOW_LANGUAGES\.filter\(\(language\) => language\.code === 'en'\)/);
  assert.match(onboarding, /only fully supported app language/);
  assert.match(profile, /English is the only fully supported app language/);
  assert.match(profile, /onLanguageChange/);
  assert.match(profile, /useState\\(preferredLanguage \\|\\| 'en'\\)/);
  assert.match(profile, /language === \\(preferredLanguage \\|\\| 'en'\\)/);
  assert.match(app, /const appLanguage = 'en'/);
  assert.match(app, /if \\(\\(settings\\?\\.preferred_language \\|\\| 'en'\\) === language\\)/);
  assert.match(goalAi, /const preferredLanguage = "en"/);
});
