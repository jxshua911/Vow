const ACCOUNT_DELETION_GRACE_MS = 14 * 24 * 60 * 60 * 1000;

type ExistingAccountSettings = {
  account_status?: string | null;
  deleted_at?: string | null;
  deletion_expires_at?: string | null;
} | null;

export function getAccountDeletionSchedule(
  existingSettings: ExistingAccountSettings,
  nowTimestamp = Date.now(),
): { deletedAt: string; deletionExpiresAt: string; preservesExistingDeadline: boolean } {
  const priorDeletedAt = Date.parse(String(existingSettings?.deleted_at || ''));
  const priorDeletionExpiresAt = Date.parse(String(existingSettings?.deletion_expires_at || ''));
  const preservesExistingDeadline = existingSettings?.account_status === 'deleted'
    && Number.isFinite(priorDeletedAt)
    && Number.isFinite(priorDeletionExpiresAt);

  if (preservesExistingDeadline) {
    return {
      deletedAt: new Date(priorDeletedAt).toISOString(),
      deletionExpiresAt: new Date(priorDeletionExpiresAt).toISOString(),
      preservesExistingDeadline: true,
    };
  }

  return {
    deletedAt: new Date(nowTimestamp).toISOString(),
    deletionExpiresAt: new Date(nowTimestamp + ACCOUNT_DELETION_GRACE_MS).toISOString(),
    preservesExistingDeadline: false,
  };
}
