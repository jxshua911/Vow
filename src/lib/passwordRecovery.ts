export const PASSWORD_RECOVERY_STORAGE_KEY = 'vow:password-recovery';

export function getPasswordRecoveryRedirect(
  isNative: boolean,
  origin: string,
  nativeRedirect: string,
): string {
  return isNative ? nativeRedirect : origin;
}

export function validatePasswordReset(password: string, confirmation: string): string | null {
  if (password.length < 12) return 'Use a password with at least 12 characters.';
  if (password.length > 128) return 'Use a password with 128 characters or fewer.';
  if (password !== confirmation) return 'The passwords do not match.';
  return null;
}

export function getPasswordRecoveryErrorMessage(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/password has appeared in a known data breach/i.test(message)) {
    return 'That password has appeared in a known data breach. Please choose a different password.';
  }
  if (/password safety check/i.test(message)) {
    return 'VOW could not verify this password against known breaches. Check your connection and try again.';
  }
  return null;
}
