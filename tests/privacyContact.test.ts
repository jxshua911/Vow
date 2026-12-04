import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('privacy contact addresses use the approved VOW support domain', () => {
  const root = join(import.meta.dirname, '..');
  const html = readFileSync(join(root, 'public/privacy.html'), 'utf8');
  assert.match(html, /mailto:support@vowglobal\.online/);
  assert.doesNotMatch(html, /mailto:99joshuanathan@gmail\.com/);
});
