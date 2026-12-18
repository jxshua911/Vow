import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('onboarding is not marked complete until the first goal is successfully created', async () => {
  const onboarding = await readFile(new URL('../src/components/Onboarding.tsx', import.meta.url), 'utf8');

  assert.match(onboarding, /onboarding_complete:\s*false/);
  assert.match(onboarding, /onCreated=\{\(\) => void finishAfterFirstGoal\(\)\}/);
  assert.match(onboarding, /\.update\(\{ onboarding_complete: true \}\)/);
  assert.match(onboarding, /onCancel=\{\(\) => setShowPlanner\(false\)\}/);
  assert.match(onboarding, /firstGoalCreated \? 'Finish setup' : 'Create my first plan'/);
});
