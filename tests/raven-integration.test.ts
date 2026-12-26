import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Progress remains part of goal tracking without a separate navigation tab', () => {
  const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(shell, /view: 'progress', label: 'Progress'/);
  assert.doesNotMatch(shell, /'progress' \| 'profile'/);
  assert.doesNotMatch(app, /import \{ ProgressPage \} from '@\/components\/Raven'/);
  assert.doesNotMatch(app, /view === 'progress' && <ProgressPage \/>/);
});

test('Dashboard shows a neutral progress summary without internal branding or a separate route', () => {
  const dashboard = readFileSync(new URL('../src/components/Dashboard.tsx', import.meta.url), 'utf8');
  assert.match(dashboard, /calculateRavenSnapshot\(allSessions, previousSnapshotRes\.data\?\.snapshot/);
  assert.match(dashboard, /aria-label="Progress overview"/);
  assert.match(dashboard, />Your progress</);
  assert.match(dashboard, /progressSnapshot\.current_streak/);
  assert.doesNotMatch(dashboard, /onNavigate\('progress'\)/);
  assert.doesNotMatch(dashboard, /Raven progress/);
});

test('Weekly Review uses private progress signals without exposing the internal Raven name', () => {
  const review = readFileSync(new URL('../src/components/WeeklyReview.tsx', import.meta.url), 'utf8');
  assert.match(review, /calculateRavenSnapshot\(allSessions, previousRavenSnapshot\)/);
  assert.match(review, /VOW progress signal:/);
  assert.doesNotMatch(review, /Raven progress signal:/);
  assert.match(review, /weekSessions\.length === 0 \? ""/);
  assert.match(review, /\.from\(['"]raven_weekly_snapshots['"]\)\s*\.upsert\(/);
  assert.match(review, /onConflict: 'user_id,week_start'/);
  assert.match(review, /\.from\(['"]raven_awards['"]\)\s*\.upsert\(/);
  assert.match(review, /onConflict: 'user_id,award_key', ignoreDuplicates: true/);
});
