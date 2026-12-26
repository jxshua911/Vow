import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('VOW guide navigates real screens and spotlights live product areas', async () => {
  const tour = await readFile(new URL('../src/components/ProductTour.tsx', import.meta.url), 'utf8');
  const goals = await readFile(new URL('../src/components/Goals.tsx', import.meta.url), 'utf8');
  const dashboard = await readFile(new URL('../src/components/Dashboard.tsx', import.meta.url), 'utf8');
  const review = await readFile(new URL('../src/components/WeeklyReview.tsx', import.meta.url), 'utf8');
  const shell = await readFile(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');

  for (const title of ['Your dashboard', 'Start with a goal', 'Your personalised plan', 'Work through sessions', 'Adapt when life changes', 'Learn from each week']) {
    assert.match(tour, new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(tour, /onNavigate\(step\.view\)/);
  assert.match(tour, /skipIfMissing: true/);
  assert.match(tour, /function nextStep\(\)/);
  assert.match(tour, /boxShadow: '0 0 0 9999px/);
  assert.match(goals, /vow:tour-open-first-goal/);
  assert.match(goals, /data-vow-tour="personalised-plan"/);
  assert.match(goals, /data-vow-tour="sessions-progress"/);
  assert.match(goals, /data-vow-tour="adapt-plan"/);
  assert.match(dashboard, /data-vow-tour="dashboard"/);
  assert.match(review, /data-vow-tour="weekly-review"/);
  assert.match(shell, /data-vow-tour=\{tourTarget\}/);
  assert.match(shell, /tourTarget = 'create-goal'/);
});
