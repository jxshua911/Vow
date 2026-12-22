import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('product tour waits for real screen targets and can open a loaded goal', async () => {
  const tour = await readFile(new URL('../src/components/ProductTour.tsx', import.meta.url), 'utf8');
  const goals = await readFile(new URL('../src/components/Goals.tsx', import.meta.url), 'utf8');
  const review = await readFile(new URL('../src/components/WeeklyReview.tsx', import.meta.url), 'utf8');

  assert.match(tour, /new MutationObserver\(locateTarget\)/);
  assert.match(tour, /attempts < 50/);
  assert.match(tour, /data-vow-tour="goal-detail"/);
  assert.match(goals, /\|\| goals\[0\]/);
  assert.match(review, /data-vow-tour="weekly-review"/);
});

test('goal-plan failures expose safe support codes and preserve draft context', async () => {
  const planner = await readFile(new URL('../src/components/GoalPlanner.tsx', import.meta.url), 'utf8');
  const errors = await readFile(new URL('../src/lib/userFacingError.ts', import.meta.url), 'utf8');
  const edge = await readFile(new URL('../supabase/functions/vow-goal-ai/index.ts', import.meta.url), 'utf8');

  assert.match(planner, /diagnosticCode/);
  assert.match(planner, /PLAN_STAGE_\$\{failureStage\.toUpperCase\(\)\}/);
  assert.match(planner, /Support code:/);
  assert.match(planner, /request_id/);
  assert.match(errors, /AI_PROVIDER_FAILED/);
  assert.match(errors, /PLAN_VALIDATION_FAILED/);
  assert.match(edge, /request_id: requestId/);
  assert.match(edge, /code: telemetryCode/);
});

test('embedded journal header stacks its action and uses its own tour target', async () => {
  const journal = await readFile(new URL('../src/components/Journal.tsx', import.meta.url), 'utf8');
  const workspace = await readFile(new URL('../src/components/GoalsJournalWorkspace.tsx', import.meta.url), 'utf8');

  assert.match(journal, /flex flex-col gap-3 sm:flex-row/);
  assert.match(journal, /tourTarget="journal-entry"/);
  assert.match(journal, /'New Entry' : 'Create Entry'/);
  assert.doesNotMatch(workspace, /Reflect on the work/);
});
