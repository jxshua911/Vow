import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGoalDetailSnapshot } from '../src/lib/goalDetailSnapshot.ts';

const cached = {
  goal: { id: 'cached-goal' },
  milestones: [{ id: 'cached-milestone' }],
  sessions: [{ id: 'cached-session' }],
};

test('a successful remote load replaces cached goal detail and remains editable', () => {
  const result = resolveGoalDetailSnapshot(
    {
      goal: { data: { id: 'remote-goal' }, error: null },
      milestones: { data: [{ id: 'remote-milestone' }], error: null },
      sessions: { data: [{ id: 'remote-session' }], error: null },
    },
    cached,
  );

  assert.deepEqual(result, {
    goal: { id: 'remote-goal' },
    milestones: [{ id: 'remote-milestone' }],
    sessions: [{ id: 'remote-session' }],
    readOnly: false,
    error: null,
  });
});

test('a partial remote failure uses cached rows but marks the snapshot read-only', () => {
  const result = resolveGoalDetailSnapshot(
    {
      goal: { data: { id: 'remote-goal' }, error: null },
      milestones: { data: null, error: new Error('network failure') },
      sessions: { data: [], error: null },
    },
    cached,
  );

  assert.equal(result.goal?.id, 'remote-goal');
  assert.deepEqual(result.milestones, cached.milestones);
  assert.deepEqual(result.sessions, []);
  assert.equal(result.readOnly, true);
  assert.match(result.error || '', /read-only/);
});

test('a successful not-found response does not resurrect a cached goal', () => {
  const result = resolveGoalDetailSnapshot(
    {
      goal: { data: null, error: null },
      milestones: { data: [], error: null },
      sessions: { data: [], error: null },
    },
    cached,
  );

  assert.equal(result.goal, null);
  assert.deepEqual(result.milestones, []);
  assert.deepEqual(result.sessions, []);
  assert.equal(result.readOnly, true);
  assert.match(result.error || '', /could not be found/);
});

test('a rejected goal query falls back to cached data without allowing edits', () => {
  const result = resolveGoalDetailSnapshot(
    {
      goal: { data: null, error: new Error('network failure') },
      milestones: { data: null, error: new Error('network failure') },
      sessions: { data: null, error: new Error('network failure') },
    },
    cached,
  );

  assert.equal(result.goal?.id, 'cached-goal');
  assert.deepEqual(result.milestones, cached.milestones);
  assert.deepEqual(result.sessions, cached.sessions);
  assert.equal(result.readOnly, true);
});
