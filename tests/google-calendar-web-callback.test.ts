import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('web Google Calendar callback safely hands the result back to VOW', async () => {
  const callbackPage = await readFile(new URL('../public/calendar/oauth/callback/index.html', import.meta.url), 'utf8');
  const callbackScript = await readFile(new URL('../public/calendar-oauth-callback.js', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const connect = await readFile(new URL('../src/components/Connect.tsx', import.meta.url), 'utf8');

  assert.match(callbackPage, /calendar-oauth-callback\.js/);
  assert.match(callbackScript, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(callbackScript, /vow:google-calendar-oauth-result/);
  assert.match(callbackScript, /vow:open-connect-after-oauth/);
  assert.match(callbackScript, /window\.location\.replace\('\/'\)/);
  assert.match(callbackScript, /slice\(0, 300\)/);
  assert.doesNotMatch(callbackScript, /access_token|refresh_token|client_secret|authorization_code/i);

  assert.match(app, /vow:open-connect-after-oauth/);
  assert.match(app, /navigate\('connect'\)/);
  assert.match(connect, /vow:google-calendar-oauth-result/);
  assert.match(connect, /refreshGoogleCalendarStatus/);
});
