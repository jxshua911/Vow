import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('push-device cleanup is scoped to the signed-in account before session teardown', async () => {
  const notifications = await readFile(new URL('../src/lib/notifications.ts', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/Profile.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const calendar = await readFile(new URL('../src/components/NativeCalendarSync.tsx', import.meta.url), 'utf8');

  assert.match(notifications, /\.eq\('token', token\)\s*\.eq\('user_id', ownerId\)/);
  assert.match(notifications, /PREF_KEY_PREFIX = 'vow:notification-preferences:'/);
  assert.match(notifications, /authSession\?\.user\?\.id/);
  assert.match(calendar, /ENABLE_KEY_PREFIX \+ userId/);
  assert.match(calendar, /enabledUserId !== userId/);
  assert.ok(
    profile.indexOf('await clearCloudPushRegistration(session?.user.id)') <
      profile.indexOf('await supabase.auth.signOut({ scope: \'local\' })'),
  );
  const appCleanup = app.indexOf('await clearCloudPushRegistration(session.user.id)');
  const suspendedSignOut = app.indexOf('const { error: signOutError } = await supabase.auth.signOut({ scope: \'local\' })');
  assert.ok(appCleanup >= 0 && suspendedSignOut > appCleanup);
});

test('Profile notification toggle delegates FCM registration to the preference setter', async () => {
  const profile = await readFile(new URL('../src/components/Profile.tsx', import.meta.url), 'utf8');
  const notifications = await readFile(new URL('../src/lib/notifications.ts', import.meta.url), 'utf8');
  assert.match(profile, /await setNotificationPreferences\(\{ enabled: true \}\)/);
  assert.doesNotMatch(profile, /setupCloudPushNotifications\(/);
  assert.match(notifications, /if \(Capacitor\.getPlatform\(\) === 'android' && isRemotePushConfigured\(\)\)/);
  assert.match(notifications, /await setupCloudPushNotifications\(\)\.catch/);
});

test('Android uses one reminder delivery channel and preserves local quiet-hours behavior', async () => {
  const notifications = await readFile(new URL('../src/lib/notifications.ts', import.meta.url), 'utf8');

  assert.match(notifications, /PUSH_REGISTRATION_ACTIVE_KEY/);
  assert.match(notifications, /async function shouldUseRemotePush/);
  assert.match(notifications, /preferences\.quietHoursEnabled\) return false/);
  assert.match(notifications, /if \(await shouldUseRemotePush\(preferences\)\)\s*\{\s*await cancelAllVowNotifications\(\);\s*return;/);
  assert.match(notifications, /if \(getNotificationPreferences\(\)\.quietHoursEnabled\) return Promise\.resolve\(\)/);
  assert.match(notifications, /if \(next\.quietHoursEnabled\)\s*\{[\s\S]*?await clearCloudPushRegistration\(\)/);
  assert.match(notifications, /Once FCM registration is confirmed, server reminders replace local/);
  assert.match(notifications, /next\.quietHoursEnabled \|\| !isRemotePushConfigured\(\)/);
  assert.match(notifications, /await clearCloudPushRegistration\(\)/);
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /return clearCloudPushRegistration\(\)/);
});

test('push device registration includes the user notification channel preference', async () => {
  const notifications = await readFile(new URL('../src/lib/notifications.ts', import.meta.url), 'utf8');
  assert.match(notifications, /vow_touch_push_device[\s\S]*p_channel_id:/);
  assert.match(notifications, /syncUserUpcomingActionReminders/);
  assert.match(notifications, /syncSessionActionReminders\(session\.id, session\.title\)/);
});

test('Android FCM and local notifications resolve valid monochrome icons and register once after first-run grant', async () => {
  const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const capConfig = await readFile(new URL('../capacitor.config.ts', import.meta.url), 'utf8');
  const monochromeIcon = await readFile(new URL('../android/app/src/main/res/drawable/ic_vow_monochrome.xml', import.meta.url), 'utf8');
  const sendPush = await readFile(new URL('../supabase/functions/vow-send-push/index.ts', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const notifications = await readFile(new URL('../src/lib/notifications.ts', import.meta.url), 'utf8');

  assert.match(sendPush, /icon:\s*"ic_vow_monochrome"/);
  assert.match(monochromeIcon, /<vector[\s\S]*#FFFFFFFF/);
  assert.match(manifest, /com\.google\.firebase\.messaging\.default_notification_icon/);
  assert.match(manifest, /@drawable\/ic_vow_monochrome/);
  assert.match(manifest, /com\.google\.firebase\.messaging\.default_notification_channel_id/);
  assert.match(capConfig, /LocalNotifications:\s*\{[\s\S]*smallIcon:\s*'ic_stat_vow'/);

  const promptStart = app.indexOf('const promptKey = `vow:notification-permission-prompted:');
  const promptEnd = app.indexOf('  }, [session, termsAccepted]);', promptStart);
  assert.ok(promptStart >= 0 && promptEnd > promptStart);
  const firstRunFlow = app.slice(promptStart, promptEnd);
  assert.match(firstRunFlow, /await setNotificationPreferences\(\{ enabled: true \}\)/);
  assert.doesNotMatch(firstRunFlow, /setupCloudPushNotifications\(/);
  assert.match(notifications, /if \(Capacitor\.getPlatform\(\) === 'android' && isRemotePushConfigured\(\)\)/);
  assert.match(notifications, /await setupCloudPushNotifications\(\)\.catch/);
});
