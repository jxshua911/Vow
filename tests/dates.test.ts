import test from 'node:test';
import assert from 'node:assert/strict';
import { endOfMonth, startOfMonth } from '../src/lib/dates.ts';

test('month boundaries use the local calendar and include the full final day', () => {
  const input = new Date(2026, 10, 28, 13, 45, 12, 500);
  const start = startOfMonth(input);
  const end = endOfMonth(input);
  assert.deepEqual([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours()], [2026, 10, 1, 0]);
  assert.deepEqual([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours(), end.getMinutes(), end.getSeconds(), end.getMilliseconds()], [2026, 10, 30, 23, 59, 59, 999]);
});
