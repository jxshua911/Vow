export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}

/** Move a reminder out of the user's local quiet-hours window. */
export function deferDuringQuietHours(at: Date, quietHours: QuietHours): Date {
  if (!quietHours.enabled || !Number.isFinite(at.getTime())) return at;
  const parse = (value: string, fallback: number) => {
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match) return fallback;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : fallback;
  };
  const start = parse(quietHours.start, 22 * 60);
  const end = parse(quietHours.end, 7 * 60);
  if (start === end) return at;

  const minutes = at.getHours() * 60 + at.getMinutes();
  const crossesMidnight = start > end;
  const isQuiet = crossesMidnight
    ? minutes >= start || minutes < end
    : minutes >= start && minutes < end;
  if (!isQuiet) return at;

  const deferred = new Date(at);
  if (crossesMidnight && minutes >= start) deferred.setDate(deferred.getDate() + 1);
  deferred.setHours(Math.floor(end / 60), end % 60, 0, 0);
  return deferred;
}
