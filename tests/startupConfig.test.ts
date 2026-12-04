import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getSupabaseConfigError } from '../src/lib/supabaseConfig.ts';

test('Supabase build configuration requires a URL and a client key', () => {
  const error = getSupabaseConfigError({});

  assert.match(error ?? '', /VITE_SUPABASE_URL/);
  assert.match(error ?? '', /VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY/);
  assert.match(error ?? '', /protected Actions secrets/);
});

test('Supabase build configuration accepts either supported client key', () => {
  assert.equal(getSupabaseConfigError({
    VITE_SUPABASE_URL: 'set',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'set',
  }), null);

  assert.equal(getSupabaseConfigError({
    VITE_SUPABASE_URL: 'set',
    VITE_SUPABASE_ANON_KEY: 'set',
  }), null);
});

test('Supabase build configuration rejects whitespace-only values', () => {
  const error = getSupabaseConfigError({
    VITE_SUPABASE_URL: ' ',
    VITE_SUPABASE_ANON_KEY: '\t',
  });

  assert.match(error ?? '', /VITE_SUPABASE_URL/);
  assert.match(error ?? '', /VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY/);
});

test('Android startup failures dismiss the native splash and expose the diagnostic', () => {
  const startup = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');

  assert.match(startup, /hideNativeSplashAfterStartupError/);
  assert.match(startup, /SplashScreen\.hide\(\)/);
  assert.match(startup, /Follow the diagnostic below/);
});
