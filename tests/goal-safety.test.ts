import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectGoalSafetyText } from '../supabase/functions/vow-goal-ai/inputSafety.ts';

test('collects every user-authored goal field and clarification answer for moderation', () => {
  const value = collectGoalSafetyText({
    mode: 'goal-plan',
    message: 'Please make a practical plan.',
    goal: {
      id: 'opaque-goal-id',
      user_id: 'opaque-user-id',
      title: 'Learn marine navigation',
      outcome: 'Plan a safe coastal navigation study programme',
      why_it_matters: 'I want to build sound judgement and seamanship.',
      description: 'Use recognised training standards.',
    },
    answers: ['I am a beginner.', 'I have access to supervised instruction.'],
    context: { experience: 'No prior certification', constraints: ['Study on weekends'] },
  });

  for (const expected of [
    'Please make a practical plan.',
    'Learn marine navigation',
    'Plan a safe coastal navigation study programme',
    'I want to build sound judgement and seamanship.',
    'Use recognised training standards.',
    'I am a beginner.',
    'I have access to supervised instruction.',
    'No prior certification',
    'Study on weekends',
  ]) assert.ok(value.includes(expected), `missing moderation input: ${expected}`);

  assert.equal(value.includes('opaque-goal-id'), false);
  assert.equal(value.includes('opaque-user-id'), false);
});

test('moderation input is bounded even with deeply nested or oversized user data', () => {
  const value = collectGoalSafetyText({
    goal: { title: 'A'.repeat(500), description: 'B'.repeat(5000) },
    message: 'C'.repeat(5000),
    answers: Array.from({ length: 20 }, () => 'D'.repeat(1500)),
    context: { nested: { deeper: { ignored: 'not collected beyond the safe depth' } } },
  });
  assert.ok(value.length <= 12000);
  assert.equal(value.includes('not collected beyond the safe depth'), false);
});

test('goal AI enforces the shared server moderation service before entitlement or model calls', () => {
  const edge = readFileSync(
    new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url),
    'utf8',
  );
  const safety = readFileSync(
    new URL('../supabase/functions/vow-content-safety/index.ts', import.meta.url),
    'utf8',
  );
  assert.match(edge, /collectGoalSafetyText\(payload\)/);
  assert.match(edge, /functions\/v1\/vow-content-safety/);
  assert.match(edge, /CONTENT_SAFETY_UNAVAILABLE/);
  const moderationCall = edge.indexOf('const safety = await moderateGoalPayload');
  const entitlementCall = edge.indexOf('reservePlanningEntitlement(uid');
  const aiCall = edge.indexOf('await ai(req');
  assert.ok(moderationCall >= 0 && entitlementCall > moderationCall && aiCall > moderationCall);
  assert.match(safety, /MAX_BODY_BYTES = 16 \* 1024/);
  assert.match(safety, /MAX_TEXT_LENGTH = 12000/);
});
