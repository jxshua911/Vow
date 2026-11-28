import { addDays, endOfMonth, startOfMonth, startOfWeek, toDateString } from './dates.ts';

export type CalendarView = 'month' | 'week';

export type CalendarEventLike = {
  id?: string;
  start?: { dateTime?: string; date?: string } | null;
  end?: { dateTime?: string; date?: string } | null;
};

export type ScheduledSessionLike = {
  status: string;
  scheduled_at: string | null;
};

export function getDisplayedCalendarRange(date: Date, mode: CalendarView) {
  const monthStart = startOfMonth(date);
  const monthEndExclusive = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  if (mode === 'month') return { start: monthStart, endExclusive: monthEndExclusive };

  const weekStart = startOfWeek(date);
  const weekEndExclusive = addDays(weekStart, 7);
  return {
    start: weekStart < monthStart ? monthStart : weekStart,
    endExclusive: weekEndExclusive > monthEndExclusive ? monthEndExclusive : weekEndExclusive,
  };
}

export function shiftDisplayedCalendarPeriod(date: Date, mode: CalendarView, direction: number): Date {
  if (mode === 'week') return addDays(date, direction * 7);

  const next = new Date(date.getFullYear(), date.getMonth() + direction, 1);
  next.setDate(Math.min(date.getDate(), endOfMonth(next).getDate()));
  return next;
}

export function calendarEventsCacheKey(userId: string, date: Date, mode: CalendarView) {
  const { start, endExclusive } = getDisplayedCalendarRange(date, mode);
  return `vow:calendar-events:${userId}:${mode}:${toDateString(start)}:${toDateString(endExclusive)}`;
}

export function getCalendarEventStart(event: CalendarEventLike): Date | null {
  const start = event.start?.dateTime
    ? new Date(event.start.dateTime)
    : event.start?.date
      ? new Date(`${event.start.date}T00:00:00`)
      : null;
  return start && Number.isFinite(start.getTime()) ? start : null;
}

function getCalendarEventEnd(event: CalendarEventLike, start: Date): Date | null {
  const end = event.end?.dateTime
    ? new Date(event.end.dateTime)
    : event.end?.date
      ? new Date(`${event.end.date}T00:00:00`)
      : event.start?.date
        ? addDays(start, 1)
        : null;
  return end && Number.isFinite(end.getTime()) ? end : null;
}

function startsInMonth(date: Date, month: Date): boolean {
  return date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
}

export function filterUpcomingCalendarEvents<T extends CalendarEventLike>(
  events: readonly T[],
  month: Date,
  now: Date = new Date(),
): T[] {
  return events.filter((event) => {
    const start = getCalendarEventStart(event);
    if (!start || !startsInMonth(start, month)) return false;
    const end = getCalendarEventEnd(event, start);
    return end ? end.getTime() > now.getTime() : start.getTime() >= now.getTime();
  });
}

export function filterUpcomingScheduledSessions<T extends ScheduledSessionLike>(
  sessions: readonly T[],
  month: Date,
  now: Date = new Date(),
): T[] {
  return sessions.filter((session) => {
    if (session.status !== 'scheduled' || !session.scheduled_at) return false;
    const start = new Date(session.scheduled_at);
    return Number.isFinite(start.getTime())
      && startsInMonth(start, month)
      && start.getTime() >= now.getTime();
  });
}

export function filterCalendarSessions<T extends ScheduledSessionLike>(
  sessions: readonly T[],
  date: Date,
  mode: CalendarView,
): T[] {
  const { start, endExclusive } = getDisplayedCalendarRange(date, mode);
  const calendarStatuses = new Set(['scheduled', 'completed', 'missed', 'skipped', 'moved']);

  return sessions
    .filter((session) => {
      if (!calendarStatuses.has(session.status) || !session.scheduled_at) return false;
      const scheduledAt = new Date(session.scheduled_at);
      return Number.isFinite(scheduledAt.getTime())
        && scheduledAt >= start
        && scheduledAt < endExclusive;
    })
    .sort((a, b) => new Date(a.scheduled_at || '').getTime() - new Date(b.scheduled_at || '').getTime());
}
