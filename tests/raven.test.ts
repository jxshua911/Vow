import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRavenWeeks, calculateRavenSnapshot, calculateStreaks, getRavenAwards } from '../src/lib/raven.ts';
import type { Session } from '../src/types/database.ts';

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'session-1',
    goal_id: 'goal-1',
    milestone_id: null,
    user_id: 'user-1',
    title: 'Tracked work',
    day_of_week: null,
    scheduled_at: null,
    duration_minutes: 30,
    status: 'completed',
    moved_count: 0,
    plan_version: 1,
    external_event_id: null,
    completed_at: null,
    notes: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  } as Session;
}

test('completed flexible-day sessions are counted using completed_at', () => {
  const now = new Date('2026-12-24T18:00:00.000Z');
  const weeks = buildRavenWeeks([
    session({ completed_at: '2026-12-24T10:00:00.000Z' }),
  ], now);

  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].week_start, '2026-12-21');
  assert.equal(weeks[0].committed, 1);
  assert.equal(weeks[0].completed, 1);
  assert.equal(weeks[0].completion_pct, 100);
});

test('scheduled work remains in its committed week even when completed later', () => {
  const weeks = buildRavenWeeks([
    session({
      scheduled_at: '2026-12-14T09:00:00.000Z',
      completed_at: '2026-12-22T09:00:00.000Z',
    }),
  ], new Date('2026-12-24T18:00:00.000Z'));

  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].week_start, '2026-12-14');
  assert.equal(weeks[0].completed, 1);
  assert.deepEqual(calculateStreaks([
    session({ scheduled_at: '2026-12-14T09:00:00.000Z', completed_at: '2026-12-22T09:00:00.000Z' }),
  ], new Date('2026-12-24T18:00:00.000Z')), { current: 0, best: 1 });
});

test('future scheduled work and future-dated completions do not inflate progress', () => {
  const now = new Date('2026-12-24T18:00:00.000Z');
  const weeks = buildRavenWeeks([
    session({ status: 'scheduled', scheduled_at: '2026-12-25T09:00:00.000Z', completed_at: null }),
    session({ status: 'completed', completed_at: '2026-12-25T09:00:00.000Z' }),
    session({ status: 'skipped', scheduled_at: '2026-12-26T09:00:00.000Z', completed_at: null }),
  ], now);
  const snapshot = calculateRavenSnapshot([
    session({ status: 'scheduled', scheduled_at: '2026-12-25T09:00:00.000Z', completed_at: null }),
    session({ status: 'completed', completed_at: '2026-12-25T09:00:00.000Z' }),
    session({ status: 'skipped', scheduled_at: '2026-12-26T09:00:00.000Z', completed_at: null }),
  ], null, now);

  assert.equal(weeks.length, 0);
  assert.equal(snapshot.total_sessions, 0);
  assert.equal(snapshot.total_completed, 0);
  assert.equal(snapshot.completion_pct, 0);
});

test('multiple completed sessions on one date count as one streak day', () => {
  const now = new Date('2026-12-24T18:00:00.000Z');
  const streaks = calculateStreaks([
    session({ id: 'a', completed_at: '2026-12-22T08:00:00.000Z' }),
    session({ id: 'b', completed_at: '2026-12-22T18:00:00.000Z' }),
    session({ id: 'c', completed_at: '2026-12-23T12:00:00.000Z' }),
    session({ id: 'd', completed_at: '2026-12-24T12:00:00.000Z' }),
  ], now);

  assert.deepEqual(streaks, { current: 3, best: 3 });
});

test('a missed calendar day breaks a current streak without erasing the best streak', () => {
  const streaks = calculateStreaks([
    session({ id: 'a', completed_at: '2026-12-18T12:00:00.000Z' }),
    session({ id: 'b', completed_at: '2026-12-19T12:00:00.000Z' }),
    session({ id: 'c', completed_at: '2026-12-20T12:00:00.000Z' }),
    session({ id: 'd', completed_at: '2026-12-23T12:00:00.000Z' }),
    session({ id: 'e', completed_at: '2026-12-24T12:00:00.000Z' }),
  ], new Date('2026-12-24T18:00:00.000Z'));

  assert.deepEqual(streaks, { current: 2, best: 3 });
});

test('weekly signals refer to the calendar week, not merely the last week with old activity', () => {
  const snapshot = calculateRavenSnapshot([
    session({
      status: 'completed',
      scheduled_at: '2026-12-14T09:00:00.000Z',
      completed_at: '2026-12-14T10:00:00.000Z',
    }),
  ], null, new Date('2026-12-24T18:00:00.000Z'));

  assert.equal(snapshot.recent_weeks.length, 1);
  assert.equal(snapshot.signals.includes('You are maintaining strong completion this week.'), false);
  assert.equal(snapshot.signals.includes('This week is showing a meaningful consistency drop.'), false);
});

test('award generation is idempotent and rewards sustained completion evidence', () => {
  const now = new Date('2026-12-24T18:00:00.000Z');
  const snapshot = calculateRavenSnapshot([
    session({ id: 'a', status: 'completed', completed_at: '2026-12-22T12:00:00.000Z' }),
    session({ id: 'b', status: 'completed', completed_at: '2026-12-23T12:00:00.000Z' }),
    session({ id: 'c', status: 'completed', completed_at: '2026-12-24T12:00:00.000Z' }),
  ], null, now);
  const first = getRavenAwards(snapshot, [], now);
  const second = getRavenAwards(snapshot, first, now);

  assert.ok(first.some((award) => award.key === 'first_completion'));
  assert.ok(first.some((award) => award.key === 'three_day_streak'));
  assert.ok(first.some((award) => award.key === 'perfect_week'));
  assert.deepEqual(second, []);
});
