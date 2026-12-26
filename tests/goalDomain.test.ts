import assert from 'node:assert/strict';
import test from 'node:test';
import { plannerCategory } from '../supabase/functions/vow-goal-ai/goalDomain.ts';

test('classifies explicit app monetization goals as business', () => {
  assert.equal(plannerCategory('career', 'Monetize my app in one week'), 'business');
  assert.equal(plannerCategory('money', 'Build a subscription pricing model for my app'), 'business');
  assert.equal(plannerCategory('career', 'Generate revenue from my app'), 'business');
});

test('does not turn ordinary career goals into business goals', () => {
  assert.equal(plannerCategory('career', 'Find a marketing manager role'), 'career');
  assert.equal(plannerCategory('career', 'Prepare for a sales manager interview'), 'career');
});
