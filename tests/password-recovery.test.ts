import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('password recovery events route users to a verified password update screen', async () => {
  const auth = await readFile(new URL('../src/lib/auth.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const screen = await readFile(new URL('../src/components/PasswordRecoveryPage.tsx', import.meta.url), 'utf8');

  assert.match(auth, /event === 'PASSWORD_RECOVERY'/);
  assert.match(app, /passwordRecovery && session/);
  assert.match(screen, /supabase\.auth\.updateUser\(\{ password \}\)/);
  assert.match(screen, /isPasswordCompromised\(password\)/);
  assert.match(screen, /password !== confirmation/);
});
