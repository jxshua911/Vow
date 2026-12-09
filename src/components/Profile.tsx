import { useCallback, useEffect, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { userFacingError } from '@/lib/userFacingError';
import { getEntitlementSnapshot, type EntitlementSnapshot } from '@/lib/entitlements';
import { PageHeader } from './AppShell';
import { getDemoModeEnabled, isDemoModeEligible, setDemoModeEnabled } from '@/lib/demoMode';
import {
  cancelAllVowNotifications,
  clearCloudPushRegistration,
  isRemotePushConfigured,
  requestNotificationPermission,
  getNotificationPermission,
  getNotificationPreferences,
  loadRemoteNotificationPreferences,
  setupCloudPushNotifications,
  setNotificationPreferences,
} from '@/lib/notifications';

export function ProfilePage({ onLegal }: { onLegal?: () => void }) {
  const { session, displayName, updateDisplayName } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [name, setName] = useState(displayName);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [nameMessage, setNameMessage] = useState('');
  const [notificationPreferences, setNotificationPreferencesState] = useState(() => getNotificationPreferences(session?.user.id ?? null));
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => getNotificationPreferences(session?.user.id ?? null).enabled);
  const [entitlement, setEntitlement] = useState<EntitlementSnapshot | null>(null);
  const [notificationError, setNotificationError] = useState('');
  const [updatingNotifications, setUpdatingNotifications] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [signOutError, setSignOutError] = useState('');
  const demoModeEligible = isDemoModeEligible(session?.user.email);
  const [demoModeEnabled, setDemoModeEnabledState] = useState(false);

  useEffect(() => {
    if (!session || !demoModeEligible) {
      setDemoModeEnabledState(false);
      return;
    }
    setDemoModeEnabledState(getDemoModeEnabled(session.user.id));
    const handleDemoModeChange = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; enabled?: boolean }>).detail;
      if (detail?.userId === session.user.id) setDemoModeEnabledState(Boolean(detail.enabled));
    };
    window.addEventListener('vow:demo-mode-changed', handleDemoModeChange);
    return () => window.removeEventListener('vow:demo-mode-changed', handleDemoModeChange);
  }, [session, demoModeEligible]);

  useEffect(() => { setName(displayName); }, [displayName]);

  const refreshNotificationState = useCallback(async () => {
    let preferences = getNotificationPreferences(session?.user.id ?? null);
    if (session?.user.id) {
      try {
        preferences = await loadRemoteNotificationPreferences(session.user.id);
      } catch (error) {
        console.warn('[VOW] Remote notification preferences could not be loaded:', error);
      }
    }
    setNotificationPreferencesState(preferences);
    if (!Capacitor.isNativePlatform()) {
      setNotificationsEnabled(preferences.enabled);
      return;
    }
    try {
      const permission = await getNotificationPermission();
      // The operating system is authoritative: if permission has been revoked
      // in Android settings, the in-app switch must not remain visually on.
      setNotificationsEnabled(preferences.enabled && permission === 'granted');
    } catch (error) {
      console.warn('[VOW] Could not refresh notification permission state:', error);
      setNotificationsEnabled(preferences.enabled);
    }
  }, [session?.user.id]);

  useEffect(() => {
    void refreshNotificationState();
    const onFocus = () => { void refreshNotificationState(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('vow:refresh', onFocus);
    const resumeListener = CapacitorApp.addListener('resume', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('vow:refresh', onFocus);
      resumeListener.then((handle) => handle.remove());
    };
  }, [refreshNotificationState]);

  useEffect(() => {
    let active = true;
    void getEntitlementSnapshot().then((snapshot) => {
      if (active) setEntitlement(snapshot);
    });
    const handleEntitlementChange = (event: Event) => {
      setEntitlement((event as CustomEvent<EntitlementSnapshot | null>).detail ?? null);
    };
    const refreshEntitlement = () => {
      void getEntitlementSnapshot().then((snapshot) => {
        if (active) setEntitlement(snapshot);
      });
    };
    window.addEventListener('vow:entitlement-changed', handleEntitlementChange);
    window.addEventListener('online', refreshEntitlement);
    window.addEventListener('focus', refreshEntitlement);
    window.addEventListener('vow:refresh', refreshEntitlement);
    return () => {
      active = false;
      window.removeEventListener('vow:entitlement-changed', handleEntitlementChange);
      window.removeEventListener('online', refreshEntitlement);
      window.removeEventListener('focus', refreshEntitlement);
      window.removeEventListener('vow:refresh', refreshEntitlement);
    };
  }, []);

  async function handleSaveName() {
    const nextName = name.trim();
    if (!nextName || !session || nextName.length > 80) return;
    setSavingName(true);
    setNameMessage('');
    try {
      const { error } = await updateDisplayName(nextName);
      if (error) throw error;
      setNameMessage('Name saved.');
      setEditingName(false);
    } catch (error) {
      console.error('[VOW] Display name could not be saved:', error);
      setNameMessage(userFacingError(error, 'Could not save your name. Please try again.'));
    } finally {
      setSavingName(false);
    }
  }

  async function handleEnableNotifications() {
    setUpdatingNotifications(true);
    setNotificationError('');
    try {
      const permission = await requestNotificationPermission();
      if (permission !== 'granted') {
        setNotificationError(permission === 'unsupported'
          ? 'Session reminders are not available on this device.'
          : 'Allow notifications in your device settings to receive session reminders.');
        return;
      }
      // Do not send users into Android's separate Alarms & reminders
      // settings page just to enable ordinary session notifications.
      const preferences = await setNotificationPreferences({ enabled: true }, session?.user.id ?? null);
      setNotificationPreferencesState(preferences);
      setNotificationsEnabled(preferences.enabled && permission === 'granted');
      await refreshNotificationState();
      if (Capacitor.getPlatform() === 'android' && isRemotePushConfigured()) {
        try {
          await setupCloudPushNotifications();
        } catch (error) {
          console.error('[VOW] Remote push registration failed; local reminders remain enabled:', error);
        }
      }
    } catch (error) {
      console.error('[VOW] Enabling session reminders failed:', error);
      void refreshNotificationState();
      setNotificationError(getNotificationPreferences(session?.user.id ?? null).enabled
        ? 'Notifications are enabled, but reminders could not be fully synced. Try again in a moment.'
        : 'Could not enable session reminders. Please try again.');
    } finally {
      setUpdatingNotifications(false);
    }
  }

  async function handleToggleNotificationCategory(category: 'sessions' | 'weeklyReviews' | 'deadlines' | 'streaks', enabled: boolean) {
    setUpdatingNotifications(true);
    setNotificationError('');
    try {
      const preferences = await setNotificationPreferences({ [category]: enabled }, session?.user.id ?? null);
      setNotificationPreferencesState(preferences);
      await refreshNotificationState();
    } catch (error) {
      console.error('[VOW] Notification category preference could not be saved:', error);
      setNotificationError('Could not update reminder settings. Please try again.');
    } finally {
      setUpdatingNotifications(false);
    }
  }

  async function handleDisableNotifications() {
    setUpdatingNotifications(true);
    setNotificationError('');
    try {
      const preferences = await setNotificationPreferences({ enabled: false }, session?.user.id ?? null);
      setNotificationPreferencesState(preferences);
      setNotificationsEnabled(preferences.enabled);
      await refreshNotificationState();
    } catch (error) {
      console.error('[VOW] Disabling session reminders failed:', error);
      setNotificationError('Could not update reminder settings. Please try again.');
    } finally {
      setUpdatingNotifications(false);
    }
  }

  async function handleSignOut() {
    setSignOutError('');
    try {
      await Promise.allSettled([cancelAllVowNotifications(), clearCloudPushRegistration()]);
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch (error) {
      console.error('[VOW] Sign out failed:', error);
      setSignOutError('Could not sign out. Please try again.');
    }
  }

  async function handleDeleteAccount() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const { data, error } = await supabase.functions.invoke('vow-account-delete', { body: { confirm: true } });
      if (error) throw error;
      if (!data?.deleted) throw new Error(data?.error || 'Account deletion was not completed.');
      await Promise.allSettled([cancelAllVowNotifications(), clearCloudPushRegistration()]);
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) throw signOutError;
    } catch (error) {
      console.error('[VOW] Account deletion failed:', error);
      setDeleteError(userFacingError(error, 'Could not complete account deletion. Please try again.'));
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader title="Profile" />
      <section className="divide-y divide-vow-border">
        <div className="py-6">
          <h2 className="vow-label mb-2">Personalization</h2>
          <div className="divide-y divide-vow-border">
            <div className="py-5">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm text-vow-ink">My Name</p>
                  {!editingName && <p className="text-xs text-vow-muted mt-1 truncate">{displayName || 'Add your name'}</p>}
                </div>
                {!editingName && <button type="button" onClick={() => { setEditingName(true); setNameMessage(''); }} className="text-xs text-vow-muted underline underline-offset-4 hover:text-vow-ink">Edit</button>}
              </div>
              {editingName && <div className="mt-3">
                <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoFocus className="vow-input" placeholder="Your name" aria-label="Your name" />
                <div className="flex gap-2 mt-2">
                  <button type="button" onClick={() => void handleSaveName()} disabled={savingName || !name.trim()} className="vow-btn-primary disabled:opacity-50">{savingName ? 'Saving…' : 'Save'}</button>
                  <button type="button" onClick={() => { setEditingName(false); setName(displayName); }} className="vow-btn-ghost">Cancel</button>
                </div>
              </div>}
              {nameMessage && <p className="text-xs text-vow-muted mt-2" role="status">{nameMessage}</p>}
            </div>

            <div className="py-5 flex items-center justify-between gap-4">
              <div><p className="text-sm text-vow-ink">Appearance</p><p className="text-xs text-vow-muted mt-1">Choose light or dark mode.</p></div>
              <button type="button" onClick={toggleTheme} className="vow-btn-soft shrink-0" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}>{theme === 'light' ? 'Dark mode' : 'Light mode'}</button>
            </div>

            <div className="py-5">
              <div className="flex items-center justify-between gap-4">
                <div><p className="text-sm text-vow-ink">Enable notifications</p><p className="text-xs text-vow-muted mt-1">Scheduled reminders for your commitments. VOW asks for device permission only after you switch this on.</p></div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notificationsEnabled}
                  aria-label={notificationsEnabled ? 'Disable notifications' : 'Enable notifications'}
                  disabled={updatingNotifications}
                  onClick={() => void (notificationsEnabled ? handleDisableNotifications() : handleEnableNotifications())}
                  className="relative h-11 w-12 shrink-0 p-0 disabled:opacity-50"
                >
                  <span className={`absolute inset-x-0 top-1/2 h-7 -translate-y-1/2 rounded-full border border-vow-border transition-colors ${notificationsEnabled ? 'bg-vow-ink' : 'bg-vow-surface'}`} />
                  <span className={`absolute left-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full shadow-sm transition-transform ${notificationsEnabled ? 'translate-x-5 bg-vow-bg' : 'translate-x-0 bg-vow-muted'}`} />
                </button>
              </div>
              {updatingNotifications && <p className="text-xs text-vow-muted mt-2" role="status">Updating notification settings…</p>}
              {notificationError && <p className="text-xs text-vow-muted mt-2" role="alert">{notificationError}</p>}
              <div className="mt-4 border-t border-vow-border pt-4 space-y-3">
                <p className="text-xs font-medium text-vow-ink">Routine reminders</p>
                {([
                  ['sessions', 'Sessions', 'Reminders before scheduled sessions and actions.'],
                  ['weeklyReviews', 'Weekly reviews', 'A prompt to review your progress each week.'],
                  ['deadlines', 'Goal deadlines', 'A reminder before an upcoming goal deadline.'],
                  ['streaks', 'Progress and streaks', 'A gentle prompt when your weekly momentum drops.'],
                ] as const).map(([key, label, description]) => (
                  <div key={key} className="flex items-center justify-between gap-4">
                    <div className="min-w-0"><p className="text-sm text-vow-ink">{label}</p><p className="text-xs text-vow-muted mt-1">{description}</p></div>
                    <button type="button" role="switch" aria-checked={notificationPreferences[key]} aria-label={`${notificationPreferences[key] ? 'Disable' : 'Enable'} ${label.toLowerCase()} reminders`} disabled={updatingNotifications} onClick={() => void handleToggleNotificationCategory(key, !notificationPreferences[key])} className="relative h-11 w-12 shrink-0 p-0 disabled:opacity-50">
                      <span className={`absolute inset-x-0 top-1/2 h-7 -translate-y-1/2 rounded-full border border-vow-border transition-colors ${notificationPreferences[key] ? 'bg-vow-ink' : 'bg-vow-surface'}`} />
                      <span className={`absolute left-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full shadow-sm transition-transform ${notificationPreferences[key] ? 'translate-x-5 bg-vow-bg' : 'translate-x-0 bg-vow-muted'}`} />
                    </button>
                  </div>
                ))}
                <p className="text-[11px] text-vow-muted">Important account, security and subscription notices remain enabled so you do not miss essential information.</p>
              </div>
            </div>

            {demoModeEligible && session && <div className="py-5">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm text-vow-ink">Demo dashboard</p>
                  <p className="text-xs text-vow-muted mt-1">Preview one illustrative goal with 1 of 3 planning actions used. Demo figures never change your real goals, usage or entitlements.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={demoModeEnabled}
                  aria-label={demoModeEnabled ? 'Turn off demo dashboard' : 'Turn on demo dashboard'}
                  onClick={() => {
                    const next = !demoModeEnabled;
                    setDemoModeEnabled(session.user.id, next);
                    setDemoModeEnabledState(next);
                  }}
                  className="relative h-11 w-12 shrink-0 p-0"
                >
                  <span className={`absolute inset-x-0 top-1/2 h-7 -translate-y-1/2 rounded-full border border-vow-border transition-colors ${demoModeEnabled ? 'bg-vow-ink' : 'bg-vow-surface'}`} />
                  <span className={`absolute left-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full shadow-sm transition-transform ${demoModeEnabled ? 'translate-x-5 bg-vow-bg' : 'translate-x-0 bg-vow-muted'}`} />
                </button>
              </div>
              <p className="text-[11px] text-vow-muted mt-2">{demoModeEnabled ? 'Demo dashboard is on for this account on this device.' : 'Off — your real dashboard is shown.'}</p>
            </div>}
          </div>
        </div>

        <div className="py-6">
          <h2 className="vow-label mb-2">Legal &amp; Support</h2>
          <div className="divide-y divide-vow-border">
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('vow:navigate', { detail: 'support' }))} className="w-full py-5 text-left">
              <p className="text-sm text-vow-ink">Support</p>
            </button>

            {onLegal && <button type="button" onClick={onLegal} className="w-full py-5 text-left">
              <p className="text-sm text-vow-ink">Terms and Policies</p>
            </button>}
          </div>
        </div>

        <div className="py-6">
          <h2 className="vow-label mb-2">My Account</h2>
          {entitlement?.plan === 'premium' && <div className="border border-vow-border rounded-xl p-4 mb-4 flex items-center justify-between gap-3"><div><p className="text-sm text-vow-ink">✦ Premium · Active</p><p className="text-xs text-vow-muted mt-1">Your Premium benefits are active.</p></div><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('vow:navigate', { detail: 'upgrade' }))} className="text-xs text-vow-ink underline underline-offset-4 shrink-0">Manage</button></div>}
          <h2 className="vow-label mb-2">Account settings</h2>
          <div className="divide-y divide-vow-border">
            <div className="py-5">
              {!confirmDelete
                ? <button type="button" onClick={() => { setDeleteError(''); setConfirmDelete(true); }} className="text-sm text-vow-muted hover:text-vow-ink">Delete Account</button>
                : <div>
                  <p className="text-sm text-vow-ink mb-1">Delete your account?</p>
                  <p className="text-xs text-vow-muted mb-3">Your account will be marked for deletion. You can sign back in within 14 days and explicitly choose Restore my account. After the grace period, deletion becomes permanent.</p>
                  {deleteError && <p className="text-xs text-vow-muted mb-3" role="alert">{deleteError}</p>}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting} className="vow-btn-ghost">Keep account</button>
                    <button type="button" onClick={() => void handleDeleteAccount()} disabled={deleting} className="text-sm text-vow-ink underline underline-offset-4 disabled:opacity-50">{deleting ? 'Deleting…' : 'Confirm deletion'}</button>
                  </div>
                </div>}
            </div>

            <div className="py-5">
              <button type="button" onClick={() => void handleSignOut()} className="text-sm text-vow-muted underline underline-offset-4 hover:text-vow-ink">Sign Out</button>
              {signOutError && <p role="alert" className="text-xs text-vow-muted mt-2">{signOutError}</p>}
            </div>
          </div>
        </div>

      </section>
    </div>
  );
}
