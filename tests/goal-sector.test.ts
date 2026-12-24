import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGoalCategory, normalizeGoalSector } from '../src/lib/goalCategories.ts';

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
  assert.equal(normalizeGoalCategory('Aerospace Engineering'), 'career');
  assert.equal(normalizeGoalCategory('Uncatalogued Field'), 'general');
});
