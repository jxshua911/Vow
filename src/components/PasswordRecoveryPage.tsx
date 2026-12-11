import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { isPasswordCompromised } from '@/lib/leakedPasswordProtection';
import { userFacingError } from '@/lib/userFacingError';
import { BrandLogo } from './BrandLogo';

export function PasswordRecoveryPage({ onComplete }: { onComplete: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || completed) return;
    setError('');
    if (password.length < 12) {
      setError('Use a password with at least 12 characters.');
      return;
    }
    if (password.length > 128) {
      setError('Use a password with 128 characters or fewer.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      if (await isPasswordCompromised(password)) {
        throw new Error('That password has appeared in a known data breach. Please choose a different password.');
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setCompleted(true);
      setPassword('');
      setConfirmation('');
    } catch (err) {
      setError(userFacingError(err, 'VOW could not update your password. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-vow-bg flex items-center justify-center px-6 py-12">
      <section className="w-full max-w-sm">
        <div className="text-center mb-10">
          <BrandLogo className="mx-auto w-28 h-auto mb-6" />
          <h1 className="vow-heading text-2xl text-vow-ink mb-2">Reset your password</h1>
          <p className="text-sm text-vow-muted leading-relaxed">
            {completed
              ? 'Your password has been updated. You can safely return to VOW.'
              : 'Choose a new password for your VOW account.'}
          </p>
        </div>
        {completed ? (
          <button type="button" onClick={onComplete} className="vow-btn-primary w-full">
            Continue to VOW
          </button>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="vow-label block mb-2" htmlFor="vow-new-password">New password</label>
              <input
                id="vow-new-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                disabled={saving}
                className="vow-input"
                placeholder="At least 12 characters"
              />
            </div>
            <div>
              <label className="vow-label block mb-2" htmlFor="vow-confirm-password">Confirm new password</label>
              <input
                id="vow-confirm-password"
                type="password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                disabled={saving}
                className="vow-input"
                placeholder="Enter the same password again"
              />
            </div>
            {error && <p className="vow-error" role="alert">{error}</p>}
            <button type="submit" disabled={saving || !password || !confirmation} className="vow-btn-primary w-full disabled:opacity-50">
              {saving ? 'Updating password…' : 'Update password'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
