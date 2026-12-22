import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('adaptive replan is explicit, confirmed, preserves completed work, and shares planning actions', async () => {
  const edge = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../supabase/migrations/20261220200741_formalize_planning_action_entitlements.sql', import.meta.url), 'utf8');
  const goalAi = await readFile(new URL('../src/components/GoalAI.tsx', import.meta.url), 'utf8');

  assert.match(edge, /"goal-replan"/);
  assert.match(edge, /mode === "goal-plan" \|\| mode === "goal-replan"[\s\S]{0,90}\? "planning_action"/);
  assert.match(edge, /completedSessions/);
  assert.match(edge, /skippedSessions/);
  assert.match(edge, /remainingSessions/);
  assert.match(edge, /vow_apply_goal_replan_internal/);
  assert.match(edge, /Do not include completed or skipped sessions/);
  assert.match(edge, /Keep each remaining session's existing scheduled date, weekday, and duration unchanged/);

  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /status in \('scheduled', 'moved'\)/i);
  assert.match(migration, /completed_sessions_preserved/);
  assert.match(migration, /skipped_sessions_preserved/);
  assert.match(migration, /plan_version = v_next_version/i);
  assert.match(migration, /insert into public\.plan_adjustments/i);
  assert.match(migration, /v_reservation_feature <> 'planning_action'/i);
  assert.match(migration, /REPLAN_PLANNING_ACTION_REQUIRED/);
  assert.match(migration, /to service_role/i);
  assert.doesNotMatch(migration, /update public\.sessions s\s+set title = u\.title,\s+notes = u\.notes,\s+plan_version = v_next_version/i);

  assert.match(goalAi, /Replan remaining sessions/);
  assert.match(goalAi, /goal.status === 'active' \|\| goal.status === 'locked'/);
  assert.match(goalAi, /role="dialog"/);
  assert.match(goalAi, /Confirm and replan/);
  assert.match(goalAi, /mode: 'goal-replan'/);
  assert.match(goalAi, /vow:refresh/);
  assert.match(goalAi, /google-calendar-events/);
});
