import assert from 'node:assert/strict';
import test from 'node:test';
import { deferDuringQuietHours } from '../src/lib/quietHours.ts';

function localDate(year: number, month: number, day: number, hour: number, minute = 0, second = 0) {
  return new Date(year, month - 1, day, hour, minute, second);
}

test('disabled quiet hours do not change the reminder time', () => {
  const at = localDate(2026, 12, 24, 23, 15, 30);
  const result = deferDuringQuietHours(at, { enabled: false, start: '22:00', end: '07:00' });
  assert.strictEqual(result, at);
  assert.equal(result.getTime(), at.getTime());
});

test('overnight quiet hours defer late-night reminders to the next morning', () => {
  const at = localDate(2026, 12, 24, 23, 15, 30);
  const result = deferDuringQuietHours(at, { enabled: true, start: '22:00', end: '07:00' });
  assert.notStrictEqual(result, at);
  assert.equal(result.getFullYear(), 2026);
  assert.equal(result.getMonth(), 11);
  assert.equal(result.getDate(), 25);
  assert.equal(result.getHours(), 7);
  assert.equal(result.getMinutes(), 0);
  assert.equal(result.getSeconds(), 0);
  assert.equal(at.getDate(), 24, 'the original date must not be mutated');
  assert.equal(at.getHours(), 23, 'the original time must not be mutated');
});

test('overnight quiet hours defer early-morning reminders to the same morning end', () => {
  const at = localDate(2026, 12, 24, 5, 40);
  const result = deferDuringQuietHours(at, { enabled: true, start: '22:00', end: '07:00' });
  assert.equal(result.getDate(), 24);
  assert.equal(result.getHours(), 7);
  assert.equal(result.getMinutes(), 0);
});

test('daytime quiet hours defer only reminders within the configured interval', () => {
  const inside = localDate(2026, 12, 24, 13, 45);
  const deferred = deferDuringQuietHours(inside, { enabled: true, start: '13:30', end: '14:30' });
  assert.equal(deferred.getHours(), 14);
  assert.equal(deferred.getMinutes(), 30);

  const outside = localDate(2026, 12, 24, 15, 0);
  assert.strictEqual(
    deferDuringQuietHours(outside, { enabled: true, start: '13:30', end: '14:30' }),
    outside,
  );
});

test('equal quiet-hours boundaries disable the window instead of deferring all day', () => {
  const at = localDate(2026, 12, 24, 12, 0);
  assert.strictEqual(
    deferDuringQuietHours(at, { enabled: true, start: '08:00', end: '08:00' }),
    at,
  );
});

test('invalid quiet-hours values safely fall back to 22:00–07:00', () => {
  const at = localDate(2026, 12, 24, 23, 30);
  const result = deferDuringQuietHours(at, { enabled: true, start: 'invalid', end: 'invalid' });
  assert.equal(result.getDate(), 25);
  assert.equal(result.getHours(), 7);
  assert.equal(result.getMinutes(), 0);
});

test('invalid dates are returned untouched', () => {
  const invalid = new Date(Number.NaN);
  assert.strictEqual(
    deferDuringQuietHours(invalid, { enabled: true, start: '22:00', end: '07:00' }),
    invalid,
  );
  assert.ok(Number.isNaN(invalid.getTime()));
});
