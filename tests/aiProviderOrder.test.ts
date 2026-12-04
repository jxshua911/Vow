import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const index = readFileSync(join(root, 'supabase/functions/vow-goal-ai/index.ts'), 'utf8');

test('AI provider routing remains Groq, Mistral, Nova', () => {
  const groq = index.indexOf('"groq"');
  const mistral = index.indexOf('"mistral"');
  const nova = index.indexOf('"nova"');
  assert.ok(groq >= 0 && mistral > groq && nova > mistral);
  assert.match(index, /return \(.*groq.*mistral.*nova.*AiProvider/s);
  assert.doesNotMatch(index, /type AiProvider = .*qwen/);
});

test('Nova uses the configured AWS Bedrock bearer credential', () => {
  assert.match(index, /Deno\.env\.get\("AWS_BEARER_TOKEN_BEDROCK"\)/);
  assert.doesNotMatch(index, /Deno\.env\.get\("NOVA_API_KEY"\)/);
});
