import assert from 'node:assert/strict';
import test from 'node:test';
import { validateSupabaseBuildConfig } from '../scripts/supabaseBuildConfig.ts';

test('rejects a build when the Supabase URL and client key are missing', () => {
  assert.deepEqual(validateSupabaseBuildConfig({}), [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY',
  ]);
});

test('requires a Supabase client key even when the URL is set', () => {
  assert.deepEqual(validateSupabaseBuildConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co' }), [
    'VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY',
  ]);
});

test('accepts the publishable key', () => {
  assert.deepEqual(
    validateSupabaseBuildConfig({
      VITE_SUPABASE_URL: 'https://project.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    }),
    [],
  );
});

test('accepts the legacy anon key fallback', () => {
  assert.deepEqual(
    validateSupabaseBuildConfig({
      VITE_SUPABASE_URL: 'https://project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJub25lIn0.example',
    }),
    [],
  );
});

test('treats whitespace-only configuration as missing', () => {
  assert.deepEqual(
    validateSupabaseBuildConfig({
      VITE_SUPABASE_URL: '  ',
      VITE_SUPABASE_PUBLISHABLE_KEY: '\t',
    }),
    ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY'],
  );
});
