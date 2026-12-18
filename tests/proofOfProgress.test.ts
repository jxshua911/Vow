import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('proof of progress stores private self-reported activity and reflection records', async () => {
  const service = await readFile(new URL('../src/lib/goalVerification.ts', import.meta.url), 'utf8');
  const component = await readFile(new URL('../src/components/GoalProofOfProgress.tsx', import.meta.url), 'utf8');

  assert.match(service, /source:\s*'self_report'/);
  assert.match(service, /evidenceType:\s*'activity'\s*\|\s*'reflection'/);
  assert.match(service, /milestone_id:\s*input\.milestoneId\s*\|\|\s*null/);
  assert.match(service, /\.eq\('user_id', user\.user\.id\)/);
  assert.match(component, /Proof of Progress/);
  assert.match(component, /private and self-reported/);
  assert.match(component, /does not independently verify/);
  assert.match(component, /Record progress/);
  assert.match(component, /Save changes/);
  assert.match(component, /Delete/);
});

test('proof of progress migration enforces goal and milestone ownership', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261218100000_add_proof_of_progress.sql', import.meta.url), 'utf8');

  assert.match(migration, /ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES public\.milestones\(id\) ON DELETE SET NULL/i);
  assert.match(migration, /DROP CONSTRAINT IF EXISTS goal_evidence_goal_id_source_evidence_type_observed_at_key/i);
  assert.match(migration, /g\.id = goal_evidence\.goal_id AND g\.user_id = \(SELECT auth\.uid\(\)\)/i);
  assert.match(migration, /m\.id = goal_evidence\.milestone_id\s+AND m\.goal_id = goal_evidence\.goal_id/i);
  assert.equal((migration.match(/CREATE POLICY/g) || []).length, 4);
});
