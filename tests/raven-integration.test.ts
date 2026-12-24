import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Raven progress is reachable from the primary app navigation', () => {
  const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(shell, /view: 'progress', label: 'Progress'/);
  assert.match(shell, /'progress' \| 'profile'/);
  assert.match(app, /import \{ ProgressPage \} from '@\/components\/Raven'/);
  assert.match(app, /view === 'progress' && <ProgressPage \/>/);
});

test('Dashboard shows the same Raven score and streak and links to the full progress view', () => {
  const dashboard = readFileSync(new URL('../src/components/Dashboard.tsx', import.meta.url), 'utf8');
  assert.match(dashboard, /calculateRavenSnapshot\(allSessions, previousSnapshotRes\.data\?\.snapshot/);
  assert.match(dashboard, /aria-label="Raven progress snapshot"/);
  assert.match(dashboard, /progressSnapshot\.current_streak/);
  assert.match(dashboard, /onNavigate\('progress'\)/);
});

test('Weekly Review uses Raven signals and persists weekly snapshots and awards idempotently', () => {
  const review = readFileSync(new URL('../src/components/WeeklyReview.tsx', import.meta.url), 'utf8');
  assert.match(review, /calculateRavenSnapshot\(allSessions, previousRavenSnapshot\)/);
  assert.match(review, /Raven progress signal:/);
  assert.match(review, /\.from\(['"]raven_weekly_snapshots['"]\)\s*\.upsert\(/);
  assert.match(review, /onConflict: 'user_id,week_start'/);
  assert.match(review, /\.from\(['"]raven_awards['"]\)\s*\.upsert\(/);
  assert.match(review, /onConflict: 'user_id,award_key', ignoreDuplicates: true/);
});
