import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('explicit sign-in restores accounts still inside the deletion grace period', async () => {
  const auth = await readFile(new URL('../src/lib/auth.tsx', import.meta.url), 'utf8');
  const deletion = await readFile(new URL('../supabase/functions/vow-account-delete/index.ts', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const purge = await readFile(new URL('../supabase/functions/vow-account-purge-expired/index.ts', import.meta.url), 'utf8');

  assert.match(auth, /event === 'SIGNED_IN'/);
  assert.match(auth, /supabase\.rpc\('vow_restore_account'\)/);
  assert.match(deletion, /from\("google_calendar_connections"\)\.delete\(\)\.eq\("user_id", user\.id\)/);
  assert.match(deletion, /from\("strava_connections"\)\.delete\(\)\.eq\("user_id", user\.id\)/);
  assert.match(deletion, /from\("vow_push_devices"\)\.delete\(\)\.eq\("user_id", user\.id\)/);
  assert.match(app, /accountState\?\.status === 'deletion_pending'/);
  assert.match(app, /AccountDeletionPendingPage/);
  assert.match(app, /accountState\?\.status === 'purge_pending'/);
  assert.doesNotMatch(app, /functions\.invoke\('vow-account-purge-expired'/);
  assert.match(purge, /x-vow-account-purge-secret/);
  assert.match(purge, /vow_validate_account_purge_cron_secret/);
});

test('restoring a grace-period account reloads user settings and bounds startup network waits', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /withStartupTimeout/);
  assert.match(app, /\}, \[session, accountStateVersion\]\);/);
});
