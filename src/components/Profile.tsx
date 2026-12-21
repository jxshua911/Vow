import { useCallback, useEffect, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { userFacingError } from '@/lib/userFacingError';
import { getEntitlementSnapshot, type EntitlementSnapshot } from '@/lib/entitlements';
import { PageHeader } from './AppShell';
import { VOW_LANGUAGES } from '@/lib/i18n';
import {
  cancelAllVowNotifications,
  clearCloudPushRegistration,
  isRemotePushConfigured,
  requestNotificationPermission,
  getNotificationPermission,
  getNotificationPreferences,
  setupCloudPushNotifications,
  setNotificationPreferences,
} from '@/lib/notifications';

export function ProfilePage({ onLegal, preferredLanguage = 'en', onLanguageChange }: { onLegal?: () => void; preferredLanguage?: string; onLanguageChange: (language: string) => Promise<void> }) {
  const { session, displayName, updateDisplayName } = useAuth();
  const { themePreference, setThemePreference } = useTheme();
  const [name, setName] = useState(displayName);
  const [language, setLanguage] = useState(preferredLanguage || 'en');
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [languageMessage, setLanguageMessage] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [nameMessage, setNameMessage] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => getNotificationPreferences().enabled);
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(() => getNotificationPreferences().quietHoursEnabled);
  const [quietHoursStart, setQuietHoursStart] = useState(() => getNotificationPreferences().quietHoursStart);
  const [quietHoursEnd, setQuietHoursEnd] = useState(() => getNotificationPreferences().quietHoursEnd);
  const [savingQuietHours, setSavingQuietHours] = useState(false);
  const [quietHoursMessage, setQuietHoursMessage] = useState('');
  const [entitlement, setEntitlement] = useState<EntitlementSnapshot | null>(null);
  const [notificationError, setNotificationError] = useState('');
  const [updatingNotifications, setUpdatingNotifications] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [signOutError, setSignOutError] = useState('');

  useEffect(() => { setName(displayName); }, [displayName]);
  useEffect(() => { setLanguage(preferredLanguage || 'en'); }, [preferredLanguage]);

  async function handleSaveLanguage() {
    if (language === (preferredLanguage || 'en')) {
      setLanguageMessage('English is already selected.');
      return;
    }
    setSavingLanguage(true);
    setLanguageMessage('');
    try {
      await onLanguageChange(language);
      setLanguageMessage('Language preference saved.');
    } catch (error) {
      console.error('[VOW] Language preference could not be saved:', error);
      setLanguageMessage('Could not save your language preference. Please try again.');
    } finally {
      setSavingLanguage(false);
    }
  }

  const refreshNotificationState = useCallback(async () => {
    const preferences = getNotificationPreferences();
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
  }, []);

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
      const preferences = await setNotificationPreferences({ enabled: true });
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
      setNotificationError(getNotificationPreferences().enabled
        ? 'Notifications are enabled, but reminders could not be fully synced. Try again in a moment.'
        : 'Could not enable session reminders. Please try again.');
    } finally {
      setUpdatingNotifications(false);
    }
  }

  async function handleSaveQuietHours() {
    if (quietHoursEnabled) {
      const validTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
      if (!validTime(quietHoursStart) || !validTime(quietHoursEnd)) {
        setQuietHoursMessage('Choose a valid start and end time.');
        return;
      }
      if (quietHoursStart === quietHoursEnd) {
        setQuietHoursMessage('Choose different start and end times.');
        return;
      }
    }
    setSavingQuietHours(true);
    setQuietHoursMessage('');
    try {
      await setNotificationPreferences({ quietHoursEnabled, quietHoursStart, quietHoursEnd });
      setQuietHoursMessage(quietHoursEnabled ? 'Quiet hours are on. Your settings have been saved.' : 'Quiet hours are off. Reminders may arrive at any time.');
    } catch (error) {
      console.error('[VOW] Quiet hours could not be saved:', error);
      setQuietHoursMessage('Could not save quiet hours. Please try again.');
    } finally {
      setSavingQuietHours(false);
    }
  }

  async function handleDisableNotifications() {
    setUpdatingNotifications(true);
    setNotificationError('');
    try {
      const preferences = await setNotificationPreferences({ enabled: false });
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
      // Remove this account's FCM token while its authenticated session still
      // satisfies the vow_push_devices row-level security policy.
      await clearCloudPushRegistration(session?.user.id);
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      void cancelAllVowNotifications()
        .catch((error) => console.warn('[VOW] Post-sign-out local reminder cleanup failed:', error));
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
      await clearCloudPushRegistration(session?.user.id);
      const { data, error } = await supabase.functions.invoke('vow-account-delete', { body: { confirm: true } });
      if (error) throw error;
      if (!data?.deleted) throw new Error(data?.error || 'Account deletion was not completed.');
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) {
        console.error('[VOW] Account was marked for deletion but sign-out failed:', signOutError);
        setDeleteError('Your account is marked for deletion, but VOW could not finish signing you out. Please close and reopen the app.');
        setDeleting(false);
        return;
      }
      void cancelAllVowNotifications()
        .catch((cleanupError) => console.warn('[VOW] Post-deletion local reminder cleanup failed:', cleanupError));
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
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-vow-ink">Language</p>
                  <p className="text-xs text-vow-muted mt-1">English is the only fully supported app language right now. More languages will appear when every part of VOW is translated.</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <select aria-label="App language" value={language} onChange={(event) => { setLanguage(event.target.value); setLanguageMessage(''); }} className="vow-input min-w-28 max-w-36">
                    {VOW_LANGUAGES.filter((item) => item.code === 'en').map((item) => <option key={item.code} value={item.code}>{item.nativeName}</option>)}
                  </select>
                  <button type="button" onClick={() => void handleSaveLanguage()} disabled={savingLanguage || language === (preferredLanguage || 'en')} className="text-xs text-vow-ink underline underline-offset-4 disabled:opacity-50">{savingLanguage ? 'Saving…' : 'Save'}</button>
                </div>
              </div>
              {languageMessage && <p role="status" className="mt-2 text-xs text-vow-muted">{languageMessage}</p>}
            </div>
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
              <div><p className="text-sm text-vow-ink">Appearance</p><p className="text-xs text-vow-muted mt-1">Follow your device or choose a mode.</p></div>
              <select aria-label="Appearance preference" value={themePreference} onChange={(event) => setThemePreference(event.target.value as 'system' | 'light' | 'dark')} className="vow-input w-auto min-w-32 shrink-0">
                <option value="system">System default</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>

            <div className="py-5">
              <div className="flex items-center justify-between gap-4">
                <div><p className="text-sm text-vow-ink">Enable notifications</p><p className="text-xs text-vow-muted mt-1">Session reminders</p></div>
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
              {updatingNotifications && <p className="text-xs text-vow-muted mt-2" role="status">Updating session reminders…</p>}
              {notificationError && <p className="text-xs text-vow-muted mt-2" role="alert">{notificationError}</p>}
            </div>

            <div className="py-5">
              <label className="flex items-center justify-between gap-4 text-sm text-vow-ink"><span><span className="block">Quiet hours</span><span className="block text-xs text-vow-muted mt-1">Reminders are deferred until quiet hours end.</span></span><input type="checkbox" checked={quietHoursEnabled} onChange={(event) => setQuietHoursEnabled(event.target.checked)} aria-label="Enable quiet hours" /></label>
              {quietHoursEnabled
                ? <div className="grid grid-cols-2 gap-3 mt-4"><label className="text-xs text-vow-muted">Start<input type="time" value={quietHoursStart} onChange={(event) => setQuietHoursStart(event.target.value)} className="vow-input mt-1" /></label><label className="text-xs text-vow-muted">End<input type="time" value={quietHoursEnd} onChange={(event) => setQuietHoursEnd(event.target.value)} className="vow-input mt-1" /></label></div>
                : <p className="text-xs text-vow-muted mt-3">Quiet hours are off. Session reminders can arrive at any time.</p>}
              <button type="button" onClick={() => void handleSaveQuietHours()} disabled={savingQuietHours} className="text-xs text-vow-ink underline underline-offset-4 mt-3 disabled:opacity-50">{savingQuietHours ? 'Saving…' : 'Save settings'}</button>
              {quietHoursMessage && <p role="status" className="text-xs text-vow-muted mt-2">{quietHoursMessage}</p>}
            </div>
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
          {entitlement?.plan === 'premium' && <div className="border border-vow-border rounded-xl p-4 mb-4 flex items-center justify-between gap-3"><div><p className="text-sm text-vow-ink">Premium active</p></div><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('vow:navigate', { detail: 'upgrade' }))} className="text-xs text-vow-ink underline underline-offset-4 shrink-0">Manage</button></div>}
          <div className="py-5 border-y border-vow-border mb-5"><p className="text-sm text-vow-ink mb-1">Need a refresher?</p><p className="text-xs text-vow-muted mb-3">Take the short tour of your dashboard, goals, progress and reviews.</p><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('vow:replay-tour'))} className="text-sm text-vow-ink underline underline-offset-4">Replay the VOW guide</button></div>
          <h2 className="vow-label mb-2">Account settings</h2>
          <div className="divide-y divide-vow-border">
            <div className="py-5">
              {!confirmDelete
                ? <button type="button" onClick={() => { setDeleteError(''); setConfirmDelete(true); }} className="text-sm text-vow-muted hover:text-vow-ink">Delete Account</button>
                : <div>
                  <p className="text-sm text-vow-ink mb-1">Delete your account?</p>
                  <p className="text-xs text-vow-muted mb-3">Your account will be marked for deletion. You can restore it by signing back in within 14 days; after that, deletion may become permanent.</p>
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
