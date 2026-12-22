import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Google Play Premium is unavailable unless product and base plan are configured', async () => {
  const config = await readFile(new URL('../src/lib/premiumConfig.ts', import.meta.url), 'utf8');
  const purchases = await readFile(new URL('../src/lib/premiumPurchases.ts', import.meta.url), 'utf8');
  const upgrade = await readFile(new URL('../src/components/Upgrade.tsx', import.meta.url), 'utf8');
  assert.match(config, /VOW_PREMIUM_MONTHLY &&[\s\S]*VOW_PREMIUM_MONTHLY_BASE_PLAN/);
  assert.match(purchases, /if \(!premiumCatalogueConfigured\(\)\) return \{ products: \[\] \}/);
  assert.match(upgrade, /premiumCatalogueConfigured\(\)/);
  assert.match(upgrade, /Price unavailable/);
});