import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

test('first-run permission flow enables preferences without registering FCM twice', async () => {
  const app = await read('../src/App.tsx');
  const notifications = await read('../src/lib/notifications.ts');

  const promptStart = app.indexOf('const promptKey = `vow:notification-permission-prompted:');
  assert.ok(promptStart >= 0, 'first-run notification permission flow must exist');
  const promptEnd = app.indexOf('  }, [session, termsAccepted]);', promptStart);
  assert.ok(promptEnd > promptStart, 'first-run notification permission effect must have a closing boundary');
  const firstRunFlow = app.slice(promptStart, promptEnd);

  assert.match(firstRunFlow, /await setNotificationPreferences\(\{ enabled: true \}\)/);
  assert.doesNotMatch(firstRunFlow, /setupCloudPushNotifications\(/);

  // The preference setter owns the single registration attempt once permission
  // has been granted; the app-level startup effect handles later app launches.
  assert.match(notifications, /if \(Capacitor\.getPlatform\(\) === 'android' && isRemotePushConfigured\(\)\)/);
  assert.match(notifications, /await setupCloudPushNotifications\(\)\.catch/);
  assert.match(app, /if \(permission === 'granted' && isRemotePushConfigured\(\)\)/);
});
