import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calendarEventsCacheKey,
  filterCalendarSessions,
  filterUpcomingCalendarEvents,
  filterUpcomingScheduledSessions,
  getDisplayedCalendarRange,
  shiftDisplayedCalendarPeriod,
} from '../src/lib/calendarEvents.ts';

test('month range is local and end-exclusive; week range is clipped to the selected month', () => {
  const month = new Date(2026, 10, 1, 12);
  const monthRange = getDisplayedCalendarRange(month, 'month');
  assert.deepEqual(
    [monthRange.start.getFullYear(), monthRange.start.getMonth(), monthRange.start.getDate()],
    [2026, 10, 1],
  );
  assert.deepEqual(
    [monthRange.endExclusive.getFullYear(), monthRange.endExclusive.getMonth(), monthRange.endExclusive.getDate()],
    [2026, 11, 1],
  );
  assert.equal(monthRange.endExclusive.getTime(), new Date(2026, 11, 1).getTime());

  const firstWeek = getDisplayedCalendarRange(month, 'week');
  assert.deepEqual(
    [firstWeek.start.getFullYear(), firstWeek.start.getMonth(), firstWeek.start.getDate()],
    [2026, 10, 1],
  );
  assert.deepEqual(
    [firstWeek.endExclusive.getFullYear(), firstWeek.endExclusive.getMonth(), firstWeek.endExclusive.getDate()],
    [2026, 10, 2],
  );
  assert.equal(calendarEventsCacheKey('user-1', month, 'week').includes(':2026-11-01:2026-11-02'), true);
});

test('month navigation clamps month-end dates instead of skipping a month', () => {
  const next = shiftDisplayedCalendarPeriod(new Date(2027, 2, 31, 12), 'month', -1);
  assert.deepEqual([next.getFullYear(), next.getMonth(), next.getDate()], [2027, 1, 28]);

  const nextWeek = shiftDisplayedCalendarPeriod(new Date(2026, 10, 29, 12), 'week', 1);
  assert.deepEqual([nextWeek.getFullYear(), nextWeek.getMonth(), nextWeek.getDate()], [2026, 11, 6]);
});

test('calendar events include only future or ongoing events whose start is in the selected local month', () => {
  const month = new Date(2026, 10, 1, 12);
  const now = new Date(2026, 10, 28, 12);
  const events = [
    { id: 'past', start: { dateTime: new Date(2026, 10, 27, 9).toISOString() }, end: { dateTime: new Date(2026, 10, 27, 10).toISOString() } },
    { id: 'ongoing', start: { dateTime: new Date(2026, 10, 28, 11).toISOString() }, end: { dateTime: new Date(2026, 10, 28, 13).toISOString() } },
    { id: 'future', start: { dateTime: new Date(2026, 10, 28, 12).toISOString() }, end: { dateTime: new Date(2026, 10, 28, 13).toISOString() } },
    { id: 'next-month', start: { dateTime: new Date(2026, 11, 1, 9).toISOString() }, end: { dateTime: new Date(2026, 11, 1, 10).toISOString() } },
    { id: 'starts-before-month', start: { dateTime: new Date(2026, 9, 31, 23).toISOString() }, end: { dateTime: new Date(2026, 10, 1, 1).toISOString() } },
    { id: 'all-day-today', start: { date: '2026-11-28' }, end: { date: '2026-11-29' } },
    { id: 'all-day-past', start: { date: '2026-11-27' }, end: { date: '2026-11-28' } },
    { id: 'invalid', start: { dateTime: 'not-a-date' } },
  ];

  assert.deepEqual(
    filterUpcomingCalendarEvents(events, month, now).map((event) => event.id),
    ['ongoing', 'future', 'all-day-today'],
  );
});

test('only future scheduled sessions inside the selected month are shown as calendar commitments', () => {
  const month = new Date(2026, 10, 1, 12);
  const now = new Date(2026, 10, 28, 12);
  const sessions = [
    { id: 'future', status: 'scheduled', scheduled_at: new Date(2026, 10, 29, 9).toISOString() },
    { id: 'past', status: 'scheduled', scheduled_at: new Date(2026, 10, 27, 9).toISOString() },
    { id: 'completed', status: 'completed', scheduled_at: new Date(2026, 10, 29, 9).toISOString() },
    { id: 'outside-month', status: 'scheduled', scheduled_at: new Date(2026, 11, 1, 9).toISOString() },
    { id: 'unscheduled', status: 'scheduled', scheduled_at: null },
  ];

  assert.deepEqual(filterUpcomingScheduledSessions(sessions, month, now).map((session) => session.id), ['future']);
});

test('calendar grid includes ordered session history while upcoming list remains future-only', () => {
  const month = new Date(2026, 10, 1, 12);
  const now = new Date(2026, 10, 28, 12);
  const sessions = [
    { id: 'future', status: 'scheduled', scheduled_at: new Date(2026, 10, 29, 9).toISOString() },
    { id: 'past-scheduled', status: 'scheduled', scheduled_at: new Date(2026, 10, 27, 9).toISOString() },
    { id: 'completed', status: 'completed', scheduled_at: new Date(2026, 10, 26, 9).toISOString() },
    { id: 'missed', status: 'missed', scheduled_at: new Date(2026, 10, 25, 9).toISOString() },
    { id: 'skipped', status: 'skipped', scheduled_at: new Date(2026, 10, 26, 10).toISOString() },
    { id: 'moved', status: 'moved', scheduled_at: new Date(2026, 10, 28, 13).toISOString() },
    { id: 'outside-month', status: 'scheduled', scheduled_at: new Date(2026, 11, 1, 9).toISOString() },
    { id: 'unscheduled', status: 'scheduled', scheduled_at: null },
    { id: 'invalid', status: 'completed', scheduled_at: 'not-a-date' },
    { id: 'unsupported', status: 'cancelled', scheduled_at: new Date(2026, 10, 24, 9).toISOString() },
  ];

  assert.deepEqual(
    filterCalendarSessions(sessions, month, 'month').map((session) => session.id),
    ['missed', 'completed', 'skipped', 'past-scheduled', 'moved', 'future'],
  );
  assert.deepEqual(
    filterUpcomingScheduledSessions(sessions, month, now).map((session) => session.id),
    ['future'],
  );
});
