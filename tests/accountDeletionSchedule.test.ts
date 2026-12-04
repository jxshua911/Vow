import assert from 'node:assert/strict';
import test from 'node:test';
import { getAccountDeletionSchedule } from '../supabase/functions/_shared/accountDeletionSchedule.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

test('a new deletion request starts an exact 14-day recovery window', () => {
  const now = Date.parse('2026-01-01T12:00:00.000Z');
  const schedule = getAccountDeletionSchedule(null, now);

  assert.equal(schedule.deletedAt, '2026-01-01T12:00:00.000Z');
  assert.equal(Date.parse(schedule.deletionExpiresAt) - now, 14 * DAY_MS);
  assert.equal(schedule.preservesExistingDeadline, false);
});

test('repeated deletion requests preserve the original deadline, even after expiry', () => {
  const original = {
    account_status: 'deleted',
    deleted_at: '2026-01-01T12:00:00.000Z',
    deletion_expires_at: '2026-01-15T12:00:00.000Z',
  };
  const repeated = getAccountDeletionSchedule(original, Date.parse('2026-01-16T12:00:00.000Z'));

  assert.equal(repeated.deletedAt, original.deleted_at);
  assert.equal(repeated.deletionExpiresAt, original.deletion_expires_at);
  assert.equal(repeated.preservesExistingDeadline, true);
});

test('invalid prior deletion timestamps start a fresh grace window instead of emitting invalid dates', () => {
  const schedule = getAccountDeletionSchedule({
    account_status: 'deleted',
    deleted_at: 'invalid',
    deletion_expires_at: 'invalid',
  }, Date.parse('2026-02-01T00:00:00.000Z'));

  assert.equal(schedule.deletedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(schedule.deletionExpiresAt, '2026-02-15T00:00:00.000Z');
  assert.equal(schedule.preservesExistingDeadline, false);
});
