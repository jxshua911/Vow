import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('adaptive replan is an explicit, confirmed operation with immutable progress', async () => {
  const edge = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../supabase/migrations/20261221103000_add_atomic_goal_replan.sql', import.meta.url), 'utf8');
  const goalAi = await readFile(new URL('../src/components/GoalAI.tsx', import.meta.url), 'utf8');

  assert.match(edge, /"goal-replan"/);
  assert.match(edge, /const adaptive = mode === "goal-replan"/);
  assert.match(edge, /completedSessions/);
  assert.match(edge, /skippedSessions/);
  assert.match(edge, /remainingSessions/);
  assert.match(edge, /vow_apply_goal_replan_internal/);
  assert.match(edge, /Do not include completed or skipped sessions/);
  assert.match(edge, /Keep each remaining session's existing scheduled date, weekday, and duration unchanged/);

  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /status in \('scheduled', 'moved'\)/);
  assert.match(migration, /completed_sessions_preserved/);
  assert.match(migration, /skipped_sessions_preserved/);
  assert.match(migration, /plan_version = v_next_version/);
  assert.match(migration, /insert into public\.plan_adjustments/);
  assert.match(migration, /to service_role/);
  assert.doesNotMatch(migration, /update public\.sessions s\s+set title = u\.title,\s+notes = u\.notes,\s+plan_version = v_next_version/);

  assert.match(goalAi, /Replan remaining sessions/);
  assert.match(goalAi, /goal.status === 'active' \|\| goal.status === 'locked'/);
  assert.match(goalAi, /role="dialog"/);
  assert.match(goalAi, /Confirm and replan/);
  assert.match(goalAi, /mode: 'goal-replan'/);
  assert.match(goalAi, /vow:refresh/);
  assert.match(goalAi, /google-calendar-events/);
});
