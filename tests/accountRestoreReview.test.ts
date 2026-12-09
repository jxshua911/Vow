import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('sign-out and account deletion perform push cleanup without blocking local sign-out', () => {
  const root = join(import.meta.dirname, '..');
  const profile = readFileSync(join(root, 'src/components/Profile.tsx'), 'utf8');
  assert.match(profile, /Promise\.allSettled\(\[cancelAllVowNotifications\(\), clearCloudPushRegistration\(\)\]\)/);
  assert.doesNotMatch(profile, /await Promise\.all\(\[cancelAllVowNotifications\(\), clearCloudPushRegistration\(\)\]\)/);
});

test('web notification preferences are persisted remotely', () => {
  const root = join(import.meta.dirname, '..');
  const notifications = readFileSync(join(root, 'src/lib/notifications.ts'), 'utf8');
  const webBranch = notifications.slice(notifications.indexOf('if (!Capacitor.isNativePlatform())'), notifications.indexOf('if (!next.enabled)', notifications.indexOf('if (!Capacitor.isNativePlatform())')));
  assert.match(webBranch, /persistRemoteReminderPreference\(next, userId\)/);
});

test('account restoration calls the restore RPC before billing reconciliation', () => {
  const root = join(import.meta.dirname, '..');
  const restore = readFileSync(join(root, 'supabase/functions/vow-account-restore/index.ts'), 'utf8');
  const restoreIndex = restore.indexOf('rpc("vow_restore_account")');
  const stripeIndex = restore.indexOf('cancel_at_period_end: "false"', restoreIndex);
  assert.ok(restoreIndex >= 0);
  assert.ok(stripeIndex > restoreIndex);
  assert.match(restore, /billing_status_unverified/);
});
