import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanWeekWindows, mergePlanWindows } from '../supabase/functions/vow-goal-ai/planWindows.ts';
import { remainingCooldownSeconds, retryAfterSeconds } from '../src/lib/goalAICooldown.ts';

test('bounds 52-week plans into contiguous windows sized for the selected days', () => {
  const windows = createPlanWeekWindows(52, 4);
  assert.equal(windows.length, 7);
  assert.ok(windows.every(({ startWeek, endWeek }) => endWeek - startWeek + 1 <= 8));
  assert.deepEqual(windows.flatMap(({ startWeek, endWeek }) =>
    Array.from({ length: endWeek - startWeek + 1 }, (_, index) => startWeek + index)),
  Array.from({ length: 52 }, (_, index) => index + 1));
  assert.equal(createPlanWeekWindows(52, 7).every(({ startWeek, endWeek }) => endWeek - startWeek + 1 <= 4), true);
});

test('merges locally numbered window sessions without changing outline weeks', () => {
  const outline: Record<string, unknown> = { outcome: 'Learn piano', weekly_focus: ['week 1', 'week 2', 'week 3'], milestones: [{ week: 3 }], session_templates: [] };
  const result = mergePlanWindows(outline, [
    { window: { startWeek: 1, endWeek: 2 }, plan: { weekly_session_templates: [{ week: 1 }, { week: 2 }], session_templates: [{ day: 'Monday' }] } },
    { window: { startWeek: 3, endWeek: 3 }, plan: { weekly_session_templates: [{ week: 1 }] } },
  ], 3);
  assert.deepEqual(result.weekly_session_templates, [{ week: 1 }, { week: 2 }, { week: 3 }]);
  assert.deepEqual(result.weekly_focus, outline.weekly_focus);
  assert.deepEqual(result.session_templates, [{ day: 'Monday' }]);
});

test('rejects missing or out-of-order plan windows', () => {
  assert.throws(() => mergePlanWindows({}, [
    { window: { startWeek: 2, endWeek: 2 }, plan: { weekly_session_templates: [{ week: 1 }] } },
  ], 2), /PLAN_WINDOW_RANGE_INVALID/);
  assert.throws(() => mergePlanWindows({}, [
    { window: { startWeek: 1, endWeek: 2 }, plan: { weekly_session_templates: [{ week: 1 }] } },
  ], 2), /PLAN_WINDOW_SESSIONS_INCOMPLETE/);
});

test('parses server cooldowns safely and rounds partial seconds up', () => {
  assert.equal(retryAfterSeconds({ retry_after_seconds: 30 }), 30);
  assert.equal(retryAfterSeconds({ retry_after_seconds: 1.2 }), 2);
  assert.equal(retryAfterSeconds({ retry_after_seconds: 0 }), null);
  assert.equal(retryAfterSeconds(null), null);
  assert.equal(remainingCooldownSeconds(10_900, 10_000), 1);
  assert.equal(remainingCooldownSeconds(9_000, 10_000), 0);
});
