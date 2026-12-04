import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('primary navigation exposes current-page state and a keyboard skip link', () => {
  const root = join(import.meta.dirname, '..');
  const source = readFileSync(join(root, 'src/components/AppShell.tsx'), 'utf8');
  assert.match(source, /href="#vow-main-content"/);
  assert.match(source, /aria-label="Primary navigation"/);
  assert.match(source, /aria-label="Mobile navigation"/);
  assert.match(source, /aria-current=\{.*\? 'page' : undefined\}/);
  assert.match(source, /id="vow-main-content"/);
});
