export function retryAfterSeconds(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = Number((payload as { retry_after_seconds?: unknown }).retry_after_seconds);
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.ceil(value)) : null;
}

export function remainingCooldownSeconds(until: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}
