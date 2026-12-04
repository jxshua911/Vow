import { useState } from 'react';
import { ArrowRight, Lock } from '@/lib/ui-icons';
import { supabase } from '@/lib/supabase';
import { isPasswordCompromised } from '@/lib/leakedPasswordProtection';
import { getPasswordRecoveryErrorMessage, PASSWORD_RECOVERY_STORAGE_KEY, validatePasswordReset } from '@/lib/passwordRecovery';
import { userFacingError } from '@/lib/userFacingError';
import { BrandLogo } from './BrandLogo';

type PasswordRecoveryProps = { onContinue: () => void };

export function PasswordRecoveryPage({ onContinue }: PasswordRecoveryProps) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const validationError = validatePasswordReset(password, confirmation);
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    try {
      if (await isPasswordCompromised(password)) {
        throw new Error('That password has appeared in a known data breach. Please choose a different password.');
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      try {
        window.sessionStorage.removeItem(PASSWORD_RECOVERY_STORAGE_KEY);
      } catch {
        // The recovery flag remains active in memory until the user continues.
      }
      setUpdated(true);
    } catch (requestError) {
      setError(getPasswordRecoveryErrorMessage(requestError)
        || userFacingError(requestError, 'Could not update your password. Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  return <div className="min-h-screen bg-vow-bg flex flex-col items-center justify-center px-6 py-12">
    <div className="w-full max-w-sm">
      <div className="text-center mb-10">
        <BrandLogo className="mx-auto w-28 h-auto mb-6" />
        <p className="text-vow-muted text-sm tracking-wide">Choose a new password for your VOW account.</p>
      </div>
      {updated ? <div className="space-y-5 text-center">
        <p className="text-sm text-vow-muted" role="status">Your password has been updated.</p>
        <button type="button" onClick={onContinue} className="w-full flex items-center justify-center gap-2 bg-vow-ink text-vow-bg text-sm font-medium py-3 hover:opacity-85 transition-opacity">
          Continue to VOW <ArrowRight className="w-4 h-4" />
        </button>
      </div> : <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="vow-label block mb-2" htmlFor="vow-new-password">New password</label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-vow-muted" />
            <input id="vow-new-password" type="password" required minLength={12} maxLength={128} value={password}
              onChange={(event) => setPassword(event.target.value)} className="vow-input pl-10"
              autoComplete="new-password" disabled={loading} />
          </div>
        </div>
        <div>
          <label className="vow-label block mb-2" htmlFor="vow-confirm-password">Confirm new password</label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-vow-muted" />
            <input id="vow-confirm-password" type="password" required minLength={12} maxLength={128} value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)} className="vow-input pl-10"
              autoComplete="new-password" disabled={loading} />
          </div>
        </div>
        {error && <div className="vow-error" role="alert"><span>{error}</span><button type="button" className="vow-error-dismiss" onClick={() => setError(null)} aria-label="Dismiss error">×</button></div>}
        <button type="submit" disabled={loading} className="w-full flex items-center justify-center gap-2 bg-vow-ink text-vow-bg text-sm font-medium py-3 hover:opacity-85 transition-opacity disabled:opacity-40">
          {loading ? 'Please wait…' : 'Update password'} <ArrowRight className="w-4 h-4" />
        </button>
      </form>}
    </div>
  </div>;
}
