import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('web Google Calendar callback safely hands the result back to VOW', async () => {
  const callback = await readFile(new URL('../public/calendar/oauth/callback/index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const connect = await readFile(new URL('../src/components/Connect.tsx', import.meta.url), 'utf8');

  assert.match(callback, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(callback, /vow:google-calendar-oauth-result/);
  assert.match(callback, /vow:open-connect-after-oauth/);
  assert.match(callback, /window\.location\.replace\('\/'\)/);
  assert.match(callback, /slice\(0, 300\)/);
  assert.doesNotMatch(callback, /access_token|refresh_token|client_secret|authorization_code/i);

  assert.match(app, /vow:open-connect-after-oauth/);
  assert.match(app, /navigate\('connect'\)/);
  assert.match(connect, /vow:google-calendar-oauth-result/);
  assert.match(connect, /refreshGoogleCalendarStatus/);
});
