import { getActiveLanguage, getIntlLocale, translateUiText } from './i18n.ts';
/**
 * VOW date helpers deliberately use the device's local timezone for calendar
 * concepts. Absolute timestamps remain ISO/UTC when persisted or sent to APIs.
 */
export function getUserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getTimeZoneLabel(timeZone = getUserTimeZone()): string {
  try {
    const parts = new Intl.DateTimeFormat(getIntlLocale(), { timeZone, timeZoneName: 'longOffset', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date());
    const offset = parts.find((part) => part.type === 'timeZoneName')?.value || 'UTC';
    const city = timeZone.split('/').slice(-1)[0].replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
    return city && city !== 'UTC' ? `${city} (${offset})` : offset;
  } catch {
    return timeZone;
  }
}

export function startOfWeek(date: Date = new Date()): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfWeek(date: Date = new Date()): Date {
  const d = startOfWeek(date);
  d.setDate(d.getDate() + 6);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function weekRange(date: Date = new Date()): { start: Date; end: Date } {
  return { start: startOfWeek(date), end: endOfWeek(date) };
}

/** Return a calendar date in the user's local timezone. Never use UTC conversion here. */
export function toDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Parse a date-only value as a local calendar date, not as a UTC instant. */
export function fromDateString(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return new Date(value);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function formatTime(dt: string | null): string {
  if (!dt) return translateUiText(getActiveLanguage(), 'No time set');
  return new Date(dt).toLocaleTimeString(getIntlLocale(), { hour: 'numeric', minute: '2-digit' });
}

export function formatDate(dt: string | null): string {
  if (!dt) return translateUiText(getActiveLanguage(), 'No deadline');
  return new Date(dt).toLocaleDateString(getIntlLocale(), { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatDateLong(dt: string): string {
  return new Date(dt).toLocaleDateString(getIntlLocale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export function formatRelative(dt: string | null): string {
  if (!dt) return translateUiText(getActiveLanguage(), 'Unscheduled');
  const now = new Date();
  const target = new Date(dt);
  const diffMs = target.getTime() - now.getTime();
  const diffHrs = diffMs / (1000 * 60 * 60);
  const diffDays = Math.round(diffHrs / 24);

  if (Math.abs(diffDays) === 0) return translateUiText(getActiveLanguage(), 'Today');
  if (diffDays === 1) return translateUiText(getActiveLanguage(), 'Tomorrow');
  if (diffDays === -1) return translateUiText(getActiveLanguage(), 'Yesterday');
  if (diffDays > 0 && diffDays < 7) {
    const days = diffDays;
    switch (getActiveLanguage()) {
      case 'sw': return `Baada ya siku ${days}`;
      case 'fr': return `Dans ${days} jours`;
      case 'ar': return days === 2 ? 'خلال يومين' : `خلال ${days} أيام`;
      case 'es': return `En ${days} días`;
      default: return `In ${days} days`;
    }
  }
  if (diffDays < 0 && diffDays > -7) {
    const days = Math.abs(diffDays);
    switch (getActiveLanguage()) {
      case 'sw': return `Siku ${days} zilizopita`;
      case 'fr': return `Il y a ${days} jours`;
      case 'ar': return days === 2 ? 'منذ يومين' : `منذ ${days} أيام`;
      case 'es': return `Hace ${days} días`;
      default: return `${days} days ago`;
    }
  }
  return formatDate(dt);
}

export function isThisWeek(dt: string | null): boolean {
  if (!dt) return false;
  const { start, end } = weekRange();
  const target = new Date(dt);
  return target >= start && target <= end;
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function dayName(dt: string | null): string {
  if (!dt) return translateUiText(getActiveLanguage(), 'Unscheduled');
  return new Date(dt).toLocaleDateString(getIntlLocale(), { weekday: 'long' });
}

export function timeOfDay(dt: string | null): 'morning' | 'afternoon' | 'evening' | 'unscheduled' {
  if (!dt) return 'unscheduled';
  const h = new Date(dt).getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function nextSessionSlot(preferredTimes: string | null, baseDate: Date): Date {
  if (!preferredTimes) {
    const d = new Date(baseDate);
    d.setHours(9, 0, 0, 0);
    return d;
  }
  const match = preferredTimes.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (match) {
    let h = parseInt(match[1], 10);
    const m = match[2] ? parseInt(match[2], 10) : 0;
    const period = match[3].toLowerCase();
    if (period === 'pm' && h !== 12) h += 12;
    if (period === 'am' && h === 12) h = 0;
    const d = new Date(baseDate);
    d.setHours(h, m, 0, 0);
    return d;
  }
  const d = new Date(baseDate);
  d.setHours(9, 0, 0, 0);
  return d;
}
