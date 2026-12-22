import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

test('goal generation uses a bounded detailed block and reusable day templates for longer horizons', async () => {
  const edge = await read('../supabase/functions/vow-goal-ai/index.ts');
  assert.match(edge, /const MAX = \{ plan: 10000, planRetry: 7000/);
  assert.match(edge, /weekly_session_templates \(detailed entries only for weeks 1 through min\(duration_weeks, 2\)/);
  assert.match(edge, /session_templates \(one complete reusable fallback template per selected day/);
  assert.match(edge, /DETAIL-BUDGET RULE: Fully detail only the first two weeks/);
  assert.match(edge, /expandWeeklyFocus\(b\?\.weekly_focus, w, milestones/);
  assert.match(edge, /const detailedWeeks = Math\.min\(w, 2\)/);
  assert.match(edge, /const detailedTasks = planned[\s\S]*Number\(item\.week\) <= detailedWeeks/);
  assert.doesNotMatch(edge, /const tasks = planned\.map/);
  assert.match(edge, /Array\.isArray\(b\?\.weekly_focus\) \? b\.weekly_focus\.map/);
  assert.doesNotMatch(edge, /\.\.\.focus\.map/);
  assert.match(edge, /INCOMPLETE_SESSION_TEMPLATES/);
  assert.match(edge, /record\(uid, requestId, "goal-plan", "error", Date\.now\(\) - startedAt, validationError\)/);
  const client = await read('../src/components/GoalPlanner.tsx');
  assert.match(client, /goalCommitted = true/);
  assert.match(client, /if \(goalCommitted\)/);
  assert.match(client, /await releasePlanningReservation\(\)/);
  assert.match(client, /GOAL_SAVE_\$\{failureStage\.toUpperCase\(\)\}/);
  assert.match(edge, /validationError === "INCOMPLETE_WEEKLY_TEMPLATES"/);
  assert.match(edge, /validationError === "INCOMPLETE_SESSION_TEMPLATES"/);
});
