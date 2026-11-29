import test from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout } from '../src/lib/withTimeout.ts';

test('returns a product result before its timeout', async () => {
  assert.deepEqual(await withTimeout(Promise.resolve(['monthly']), 100, 'timed out'), ['monthly']);
});

test('settles a product lookup that never responds', async () => {
  await assert.rejects(
    withTimeout(new Promise<never>(() => {}), 5, 'Google Play price lookup timed out.'),
    /Google Play price lookup timed out\./,
  );
});
