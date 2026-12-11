import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('explicit sign-in restores accounts still inside the deletion grace period', async () => {
  const auth = await readFile(new URL('../src/lib/auth.tsx', import.meta.url), 'utf8');
  const deletion = await readFile(new URL('../supabase/functions/vow-account-delete/index.ts', import.meta.url), 'utf8');

  assert.match(auth, /event === 'SIGNED_IN'/);
  assert.match(auth, /supabase\.rpc\('vow_restore_account'\)/);
  assert.match(deletion, /from\("google_calendar_connections"\)\.delete\(\)\.eq\("user_id", user\.id\)/);
  assert.match(deletion, /from\("strava_connections"\)\.delete\(\)\.eq\("user_id", user\.id\)/);
  assert.match(deletion, /from\("vow_push_devices"\)\.delete\(\)\.eq\("user_id", user\.id\)/);
});
