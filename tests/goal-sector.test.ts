import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGoalCategory, normalizeGoalSector } from '../src/lib/goalCategories.ts';
import { plannerCategory, plannerSector } from '../supabase/functions/vow-goal-ai/goalDomain.ts';

test('goal sectors remain open vocabulary instead of being forced into a fixed list', () => {
  const sectors = [
    'Agricultural engineering',
    'Aerospace systems',
    'Environmental conservation',
    'Public policy',
    'Maritime navigation',
    'Museum conservation',
    'Quantum computing',
    'Community health outreach',
  ];

  for (const sector of sectors) {
    assert.equal(normalizeGoalSector(sector), sector);
  }
});

test('sector labels are normalized without losing meaningful wording', () => {
  assert.equal(normalizeGoalSector('  Marine   Engineering  '), 'Marine Engineering');
  assert.equal(normalizeGoalSector('  '), 'General');
  assert.equal(normalizeGoalSector('A'.repeat(140)).length, 100);
});

test('broad compatibility categories still map legacy sector names', () => {
  assert.equal(normalizeGoalCategory('Sports'), 'fitness');
  assert.equal(normalizeGoalCategory('Education'), 'learning');
  assert.equal(normalizeGoalCategory('Finance'), 'money');
  assert.equal(normalizeGoalCategory('Engineering'), 'career');
  assert.equal(normalizeGoalCategory('Uncatalogued Field'), 'general');
});

test('server goal-generation categories are broad compatibility buckets, not sector limits', () => {
  assert.equal(plannerCategory('Engineering'), 'career');
  assert.equal(plannerCategory('Public Service'), 'career');
  assert.equal(plannerCategory('Agriculture'), 'personal');
  assert.equal(plannerCategory('Health Sciences'), 'health');
  assert.equal(plannerCategory('Unknown Interdisciplinary Field'), 'general');
});

test('server goal-generation preserves any specialist sector independently', () => {
  const sectors = [
    'Aerospace systems engineering',
    'Indigenous language revitalisation',
    'Marine conservation',
    'Public-sector procurement',
    'Quantum information science',
    'Restoration ecology',
    'Culinary entrepreneurship',
    'Unfamiliar interdisciplinary field',
  ];
  for (const sector of sectors) {
    assert.equal(plannerSector(sector), sector);
  }
  assert.equal(plannerSector('  Marine   Engineering  '), 'Marine Engineering');
  assert.equal(plannerSector(''), 'Unclassified');
});
