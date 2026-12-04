import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextConfiguredProvider, providerOrder } from '../supabase/functions/_shared/aiProviderRouting.ts';

const root = join(import.meta.dirname, '..');
const index = readFileSync(join(root, 'supabase/functions/vow-goal-ai/index.ts'), 'utf8');

test('AI provider routing remains Groq, Mistral, Nova', () => {
  assert.match(index, /groq.*mistral.*nova/s);
  assert.match(index, /orderAiProviders\(\{/);
  assert.doesNotMatch(index, /callQwen|DASHSCOPE_API_KEY|QWEN_429|Qwen provider/);
});

test('Nova uses the configured AWS Bedrock bearer credential', () => {
  assert.match(index, /Deno\.env\.get\("AWS_BEARER_TOKEN_BEDROCK"\)/);
  assert.doesNotMatch(index, /Deno\.env\.get\("NOVA_API_KEY"\)/);
});

test('configured providers fall back strictly in Groq, Mistral, Nova order', () => {
  assert.deepEqual(providerOrder({ groq: true, mistral: true, nova: true }), ['groq', 'mistral', 'nova']);
  assert.deepEqual(providerOrder({ groq: true, mistral: false, nova: true }), ['groq', 'nova']);
  assert.deepEqual(providerOrder({ groq: false, mistral: true, nova: false }), ['mistral']);
  assert.deepEqual(providerOrder({ groq: false, mistral: false, nova: false }), []);
});

test('provider fallback never reorders or retries an already attempted provider', () => {
  assert.equal(nextConfiguredProvider([{ provider: 'groq', ok: false }]), 'mistral');
  assert.equal(nextConfiguredProvider([
    { provider: 'groq', ok: false },
    { provider: 'mistral', ok: false },
  ]), 'nova');
  assert.equal(nextConfiguredProvider([{ provider: 'groq', ok: true }]), null);
  assert.equal(nextConfiguredProvider([
    { provider: 'groq', ok: false },
    { provider: 'mistral', ok: false },
    { provider: 'nova', ok: false },
  ]), null);
});
