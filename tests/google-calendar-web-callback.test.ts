import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const RESULT_KEY = 'vow:google-calendar-oauth-result';
const OPEN_CONNECT_KEY = 'vow:open-connect-after-oauth';

async function loadCallbackFiles() {
  const callbackPage = await readFile(new URL('../public/calendar/oauth/callback/index.html', import.meta.url), 'utf8');
  const callbackScript = await readFile(new URL('../public/calendar-oauth-callback.js', import.meta.url), 'utf8');
  return { callbackPage, callbackScript };
}

function executeCallback(script: string, search: string, failStorage = false) {
  const values = new Map<string, string>();
  const warnings: unknown[][] = [];
  const location = {
    search,
    replaced: null as string | null,
    replace(path: string) { this.replaced = path; },
  };
  const localStorage = {
    setItem(key: string, value: string) {
      if (failStorage) throw new Error('Storage unavailable');
      values.set(key, value);
    },
  };

  runInNewContext(script, {
    window: { location },
    localStorage,
    URLSearchParams,
    Date,
    console: { warn: (...args: unknown[]) => warnings.push(args) },
  });

  return { values, location, warnings };
}

test('web Google Calendar callback hands a successful result back to VOW', async () => {
  const { callbackPage, callbackScript } = await loadCallbackFiles();
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const connect = await readFile(new URL('../src/components/Connect.tsx', import.meta.url), 'utf8');
  const result = executeCallback(callbackScript, '?success=true');

  assert.match(callbackPage, /calendar-oauth-callback\.js/);
  assert.equal(result.location.replaced, '/');
  assert.equal(result.values.get(OPEN_CONNECT_KEY), 'true');

  const stored = JSON.parse(result.values.get(RESULT_KEY) ?? 'null');
  assert.equal(stored.success, true);
  assert.equal(stored.error, null);
  assert.equal(typeof stored.receivedAt, 'number');

  assert.match(app, /vow:open-connect-after-oauth/);
  assert.match(app, /navigate\('connect'\)/);
  assert.match(connect, /vow:google-calendar-oauth-result/);
  assert.match(connect, /refreshGoogleCalendarStatus/);
});

test('web Google Calendar callback preserves a bounded authorization error', async () => {
  const { callbackScript } = await loadCallbackFiles();
  const longError = 'x'.repeat(500);
  const result = executeCallback(callbackScript, `?success=false&error=${encodeURIComponent(longError)}`);

  assert.equal(result.location.replaced, '/');
  assert.equal(result.values.get(OPEN_CONNECT_KEY), 'true');
  const stored = JSON.parse(result.values.get(RESULT_KEY) ?? 'null');
  assert.equal(stored.success, false);
  assert.equal(stored.error.length, 300);
});

test('web Google Calendar callback returns to VOW if local storage is unavailable', async () => {
  const { callbackScript } = await loadCallbackFiles();
  const result = executeCallback(callbackScript, '?success=true', true);

  assert.equal(result.location.replaced, '/');
  assert.equal(result.values.size, 0);
  assert.equal(result.warnings.length, 1);
});

test('web callback never stores OAuth tokens or client secrets in the browser result', async () => {
  const { callbackScript } = await loadCallbackFiles();
  const result = executeCallback(callbackScript, '?success=true&access_token=forbidden&refresh_token=forbidden');
  const stored = result.values.get(RESULT_KEY) ?? '';

  assert.doesNotMatch(callbackScript, /access_token|refresh_token|client_secret|authorization_code/i);
  assert.doesNotMatch(stored, /forbidden|access_token|refresh_token|client_secret/i);
});
