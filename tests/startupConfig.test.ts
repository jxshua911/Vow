import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getSupabaseConfigError } from '../src/lib/supabaseConfig.ts';

test('Supabase build configuration requires a URL and a client key', () => {
  const error = getSupabaseConfigError({});
  assert.match(error ?? '', /VITE_SUPABASE_URL/);
  assert.match(error ?? '', /VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY/);
});

test('Supabase build configuration accepts either supported client key', () => {
  assert.equal(getSupabaseConfigError({
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  }), null);
  assert.equal(getSupabaseConfigError({
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'legacy-anon-key',
  }), null);
});

test('Supabase build configuration rejects whitespace-only values', () => {
  const error = getSupabaseConfigError({ VITE_SUPABASE_URL: ' ', VITE_SUPABASE_ANON_KEY: '\t' });
  assert.match(error ?? '', /VITE_SUPABASE_URL/);
  assert.match(error ?? '', /VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY/);
});

test('native startup errors dismiss the splash and retain an accessible diagnostic', () => {
  const startup = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.match(startup, /hideNativeSplashAfterStartupError/);
  assert.match(startup, /SplashScreen\.hide\(\)/);
  assert.match(startup, /role="alert"/);
});
