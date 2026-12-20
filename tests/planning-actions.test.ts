import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

test('only successful goal-plan generation and explicit AI replanning reserve the shared planning-action pool', async () => {
  const edge = await read('../supabase/functions/vow-goal-ai/index.ts');
  const goalAI = await read('../src/components/GoalAI.tsx');
  assert.match(edge, /mode === "goal-plan" \|\| mode === "goal-replan"[\s\S]{0,90}\? "planning_action"/);
  assert.match(edge, /goal_id: typeof p\?\.goal_id === "string"[\s\S]{0,180}p\?\.goal\?\.id/);
  assert.match(edge, /entitlement_reservation_id: entitlementReservationId/);
  assert.doesNotMatch(edge, /finalizePlanningEntitlement/);
  assert.match(edge, /Keep the reservation open while the user reviews the generated plan/);
  assert.match(edge, /vow_apply_goal_replan_internal/);
  assert.match(goalAI, /mode: 'goal-replan'/);
  assert.match(goalAI, /planning_reserved \?\? 0/);
  assert.doesNotMatch(edge, /const feature = mode === "goal-clarify"[\s\S]{0,120}\? "adaptive_replan"/);
});

test('the client commits a generated plan and its action in one database transaction', async () => {
  const planner = await read('../src/components/GoalPlanner.tsx');
  const migration = await read('../supabase/migrations/20261220200741_formalize_planning_action_entitlements.sql');
  const hardening = await read('../supabase/migrations/20261220201058_secure_goal_plan_activation_and_single_use_reservations.sql');
  assert.match(planner, /entitlement_reservation_id/);
  assert.match(planner, /lock_goal_plan_and_commit/);
  assert.match(planner, /p_reservation_id: planningReservationRef\.current/);
  assert.match(planner, /vow_release_goal_plan_reservation/);
  assert.match(planner, /planning_used \+ \(snapshot\.planning_reserved/);
  assert.match(planner, /async function askQuestions/);
  const askStart = planner.indexOf('async function askQuestions');
  const buildStart = planner.indexOf('async function buildPlan');
  assert.doesNotMatch(planner.slice(askStart, buildStart), /checkPlanningEntitlement/);
  assert.match(planner.slice(buildStart), /checkPlanningEntitlement/);
  assert.match(migration, /private\.commit_goal_plan_entitlement/);
  assert.match(migration, /PLANNING_ACTION_RESERVATION_REQUIRED/);
  assert.match(migration, /SAVED_GOAL_PLAN_REQUIRED/);
  assert.match(hardening, /VOW_GOAL_PLAN_SAVE_REQUIRED/);
  assert.match(hardening, /current_setting\('vow\.goal_plan_save_id'/);
  assert.match(hardening, /PLANNING_ACTION_RESERVATION_ALREADY_USED/);
  assert.match(hardening, /REVOKE ALL ON FUNCTION private\.lock_goal_plan_secure[\s\S]*?authenticated/);
  assert.match(migration, /public\.vow_finalize_entitlement_reservation_internal/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.lock_goal_plan\([\s\S]*?lock_goal_plan_and_commit\([\s\S]*?NULL/);
});

test('manual goal management is free and paused goals retain the active slot', async () => {
  const planner = await read('../src/components/GoalPlanner.tsx');
  const migration = await read('../supabase/migrations/20261220200741_formalize_planning_action_entitlements.sql');
  const goals = await read('../src/components/Goals.tsx');
  assert.match(planner, /async function checkCreateEntitlement/);
  assert.match(planner, /consumeEntitlement\('create_goal'/);
  assert.match(migration, /status IN \('active', 'locked', 'paused'\)/);
  assert.match(migration, /goal_id', NEW\.id/);
  assert.match(goals, /g\.status === 'paused'/);
  assert.match(goals, /refreshEntitlementSnapshot\(\)/);
});

test('Momentum Reward grants at most one extra action per cycle for a goal completed by the halfway point', async () => {
  const migration = await read('../supabase/migrations/20261220200741_formalize_planning_action_entitlements.sql');
  const entitlements = await read('../src/lib/entitlements.ts');
  const dashboard = await read('../src/components/Dashboard.tsx');
  const snapshotMigration = await read('../supabase/migrations/20261220201722_separate_reserved_and_consumed_planning_actions.sql');
  assert.match(migration, /UNIQUE \(user_id, period_start\)/);
  assert.match(migration, /v_planned_days < 14/);
  assert.match(migration, /v_elapsed_days > pg_catalog\.floor\(v_planned_days::numeric \/ 2\)/);
  assert.match(migration, /v_limit := 3 \+ v_bonus/);
  assert.match(migration, /'momentum_reward_granted', v_bonus > 0/);
  assert.match(entitlements, /momentum_reward_granted: boolean/);
  assert.match(entitlements, /planning_reserved: number/);
  assert.match(snapshotMigration, /'planning_used', v_planning_used/);
  assert.match(snapshotMigration, /'planning_reserved', v_planning_reserved/);
  assert.match(dashboard, /pending/);
  assert.match(dashboard, /Momentum Reward · \+1 action this month/);
});
