import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('theme defaults to the device setting and persists explicit or system preferences', async () => {
  const theme = await readFile(new URL('../src/lib/theme.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/Profile.tsx', import.meta.url), 'utf8');
  assert.match(theme, /return 'system';/);
  assert.match(theme, /prefers-color-scheme: dark/);
  assert.match(theme, /localStorage\.setItem\('vow:theme-preference', themePreference\)/);
  assert.match(theme, /themePreference === 'system' \? systemTheme : themePreference/);
  assert.match(profile, /value=\{themePreference\}/);
  assert.match(profile, /<option value="system">System default<\/option>/);
  assert.match(profile, /setThemePreference/);
});
