import assert from 'node:assert/strict';
import test from 'node:test';
import { deferDuringQuietHours } from '../src/lib/quietHours.ts';

test('quiet hours leave reminders unchanged when disabled', () => {
  const at = new Date(2026, 11, 18, 23, 30);
  assert.equal(deferDuringQuietHours(at, { enabled: false, start: '22:00', end: '07:00' }), at);
});

test('quiet hours defer a daytime reminder to the same-day end', () => {
  const at = new Date(2026, 11, 18, 14, 20);
  const result = deferDuringQuietHours(at, { enabled: true, start: '13:00', end: '15:30' });
  assert.equal(result.getDate(), 18);
  assert.equal(result.getHours(), 15);
  assert.equal(result.getMinutes(), 30);
});

test('overnight quiet hours defer late-night reminders to the next morning', () => {
  const at = new Date(2026, 11, 18, 23, 20);
  const result = deferDuringQuietHours(at, { enabled: true, start: '22:00', end: '07:00' });
  assert.equal(result.getDate(), 19);
  assert.equal(result.getHours(), 7);
  assert.equal(result.getMinutes(), 0);
});

test('overnight quiet hours defer early-morning reminders to that morning end', () => {
  const at = new Date(2026, 11, 18, 2, 20);
  const result = deferDuringQuietHours(at, { enabled: true, start: '22:00', end: '07:00' });
  assert.equal(result.getDate(), 18);
  assert.equal(result.getHours(), 7);
  assert.equal(result.getMinutes(), 0);
});

test('reminders outside quiet hours keep their original time', () => {
  const at = new Date(2026, 11, 18, 12, 20);
  assert.equal(deferDuringQuietHours(at, { enabled: true, start: '22:00', end: '07:00' }), at);
});
