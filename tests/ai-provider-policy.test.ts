import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('VOW goal AI routes only through Groq then Mistral', async () => {
  const source = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');

  assert.match(source, /type AiProvider = "groq" \| "mistral"/);
  assert.match(source, /PROVIDER_PRIORITY: readonly AiProvider\[\] = \["groq", "mistral"\]/);
  assert.doesNotMatch(source, /callQwen|callNova|callOpenAI|DASHSCOPE_API_KEY|AWS_BEARER_TOKEN_BEDROCK|VOW_AI_ENABLE_PAID_FALLBACK/);
});
