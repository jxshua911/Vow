import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('calendar sync and Google OAuth state are account-scoped and handle callbacks cleanly', async () => {
  const calendar = await readFile(new URL('../src/components/Calendar.tsx', import.meta.url), 'utf8');
  const connect = await readFile(new URL('../src/components/Connect.tsx', import.meta.url), 'utf8');
  const gcalAuth = await readFile(new URL('../supabase/functions/google-calendar-auth/index.ts', import.meta.url), 'utf8');
  const callbackHtml = await readFile(new URL('../public/calendar/oauth/callback/index.html', import.meta.url), 'utf8');
  const callbackScript = await readFile(new URL('../public/calendar-oauth-callback.js', import.meta.url), 'utf8');

  assert.doesNotMatch(calendar, /localStorage\.getItem\('vow:native-calendar-sync'\)/);
  assert.match(calendar, /localStorage\.getItem\(`vow:native-calendar-sync:\$\{userId\}`\)/);
  assert.doesNotMatch(connect, /localStorage\.getItem\('vow:connections'\)/);
  assert.match(connect, /CONNECTIONS_KEY_PREFIX \+ userId/);
  assert.match(connect, /vow:google-calendar-connected/);
  assert.match(connect, /vow:google-calendar-error/);
  assert.match(connect, /getWebCalendarRedirectUri/);
  assert.match(gcalAuth, /https:\/\/vowglobal\.online\/calendar\/oauth\/callback/);
  assert.match(gcalAuth, /https:\/\/app\.vowglobal\.online\/calendar\/oauth\/callback/);
  assert.match(callbackHtml, /calendar-oauth-callback\.js/);
  assert.match(callbackScript, /vow:google-calendar-oauth-result/);
});
