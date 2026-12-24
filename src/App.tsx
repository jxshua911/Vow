import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ThemeProvider, useTheme } from '@/lib/theme';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/telemetry';
import { getEntitlementSnapshot, subscribeToEntitlementChanges } from '@/lib/entitlements';
import { AuthPage } from '@/components/AuthPage';
import { AccountDeletionPendingPage } from '@/components/AccountDeletionPending';
import { PasswordRecoveryPage } from '@/components/PasswordRecoveryPage';
import { Onboarding } from '@/components/Onboarding';
import { TermsAcceptance, VOW_TERMS_VERSION } from '@/components/TermsAcceptance';
import { AppShell, type View } from '@/components/AppShell';
import { Dashboard } from '@/components/Dashboard';
import { GoalHistoryActions } from '@/components/GoalHistoryActions';
import { GoalsJournalWorkspace } from '@/components/GoalsJournalWorkspace';
import { ReviewPage } from '@/components/WeeklyReview';
import { ProgressPage } from '@/components/Raven';
import { ReviewEntitlementBanner } from '@/components/ReviewEntitlementBanner';
import { ProfilePage } from '@/components/Profile';
import { ConnectPage } from '@/components/Connect';
import { CalendarPage } from '@/components/Calendar';
import { LegalPage } from '@/components/Legal';
import { SupportPage } from '@/components/Support';
import { UpgradePage } from '@/components/Upgrade';
import { NativeCalendarSync } from '@/components/NativeCalendarSync';
import { cancelAllVowNotifications, clearCloudPushRegistration, getNotificationPermission, requestNotificationPermission, setNotificationPreferences, isRemotePushConfigured, setupCloudPushActionListener, setupCloudPushNotifications, syncUserUpcomingSessionNotifications } from '@/lib/notifications';
import type { UserSettings } from '@/types/database';
import { BrandLogo } from '@/components/BrandLogo';
import { getLanguageDirection, getStoredLanguage, installUiLocalization, isSupportedLanguage, LanguageContext, setActiveLanguage, type SupportedLanguage } from '@/lib/i18n';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { ProductTour } from '@/components/ProductTour';
import { VOW_BUILD_TIER } from '@/lib/buildTier';
import { SplashScreen } from '@capacitor/splash-screen';

const SPLASH_MIN_MS = 900;
const SPLASH_FAILSAFE_MS = 8000;
const SPLASH_FADE_OUT_MS = 420;

function SplashOverlay({ fadingOut }: { fadingOut: boolean }) { const { theme } = useTheme(); return <div className={`vow-splash-overlay${fadingOut ? ' vow-splash-fading' : ''}`} data-theme={theme} aria-hidden={fadingOut}><img className="vow-splash-logo" src={theme === 'dark' ? '/vow-splash-dark.webp' : '/vow-splash-light.webp'} alt="VOW" /></div>; }

function AppContent() {
  const { session, loading, passwordRecovery, clearPasswordRecovery } = useAuth();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [appLanguage, setAppLanguage] = useState<SupportedLanguage>(() => getStoredLanguage());
  const [accountSuspended, setAccountSuspended] = useState(false);
  const [accountDeletionPending, setAccountDeletionPending] = useState(false);
  const [deletionExpiresAt, setDeletionExpiresAt] = useState<string | null>(null);
  const [accountStateVersion, setAccountStateVersion] = useState(0);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsLoadError, setSettingsLoadError] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsLoading, setTermsLoading] = useState(true);
  const accountStateReady = useRef(false);
  const [viewHistory, setViewHistory] = useState<View[]>(['dashboard']);
  const viewHistoryRef = useRef<View[]>(['dashboard']);
  const [splashMounted, setSplashMounted] = useState(() => !Capacitor.isNativePlatform());
  const [splashFadingOut, setSplashFadingOut] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);
  const [splashFailsafeElapsed, setSplashFailsafeElapsed] = useState(false);
  const nativeSplashHidden = useRef(false);
  const view = viewHistory[viewHistory.length - 1];

  const navigate = useCallback((next: View) => {
    setViewHistory((current) => {
      if (current[current.length - 1] === next) return current;
      const nextHistory = [...current, next];
      viewHistoryRef.current = nextHistory;
      void track('view_changed', { screen: next });
      return nextHistory;
    });
  }, []);

  const openLegalWebsite = useCallback(() => { navigate('legal'); }, [navigate]);

  const goBack = useCallback(() => {
    setViewHistory((current) => {
      if (current.length <= 1) { viewHistoryRef.current = current; return current; }
      const nextHistory = current.slice(0, -1);
      viewHistoryRef.current = nextHistory;
      void track('view_changed', { screen: nextHistory[nextHistory.length - 1] });
      return nextHistory;
    });
  }, []);

  useEffect(() => { viewHistoryRef.current = viewHistory; }, [viewHistory]);
  useEffect(() => {
    if (loading || settingsLoading || termsLoading || !session || !termsAccepted) return;
    try {
      if (localStorage.getItem('vow:open-connect-after-oauth') !== 'true') return;
      localStorage.removeItem('vow:open-connect-after-oauth');
      navigate('connect');
    } catch {
      /* OAuth callback navigation is best-effort when browser storage is unavailable. */
    }
  }, [session, loading, settingsLoading, termsLoading, termsAccepted, navigate]);
  useEffect(() => {
    const listener = CapacitorApp.addListener('backButton', () => {
      // Give nested planner/detail screens first chance to consume Android back.
      const backEvent = new CustomEvent('vow:hardware-back', { cancelable: true });
      if (!window.dispatchEvent(backEvent)) return;
      if (viewHistoryRef.current.length > 1) goBack();
      else CapacitorApp.exitApp();
    });
    return () => { listener.then((handle) => handle.remove()); };
  }, [goBack]);
  useEffect(() => {
    const minimumTimer = window.setTimeout(() => setSplashMinElapsed(true), SPLASH_MIN_MS);
    const failsafeTimer = window.setTimeout(() => setSplashFailsafeElapsed(true), SPLASH_FAILSAFE_MS);
    return () => { window.clearTimeout(minimumTimer); window.clearTimeout(failsafeTimer); };
  }, []);
  useEffect(() => {
    const listener = (event: Event) => {
      const next = (event as CustomEvent<View>).detail;
      if (next) navigate(next);
    };
    window.addEventListener('vow:navigate', listener);
    return () => window.removeEventListener('vow:navigate', listener);
  }, [navigate]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const extra = event.notification.extra;
      const sessionId = extra && typeof extra === 'object' && 'sessionId' in extra
        ? (extra as { sessionId?: unknown }).sessionId
        : undefined;
      if (typeof sessionId === 'string' && sessionId) {
        window.dispatchEvent(new CustomEvent('vow:navigate', { detail: 'goals' }));
      }
    });
    return () => { listener.then((handle) => handle.remove()); };
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void getEntitlementSnapshot().then((snapshot) => {
      if (active && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vow:entitlement-changed', { detail: snapshot }));
      }
    });
    const unsubscribe = subscribeToEntitlementChanges(session.user.id, (snapshot) => {
      if (!active) return;
      window.dispatchEvent(new CustomEvent('vow:entitlement-changed', { detail: snapshot }));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [session, accountStateVersion]);

  useEffect(() => {
    let cancelled = false;
    if (!session) {
      accountStateReady.current = false;
      setSettingsLoadError(null);
      setSettings(null);
      setAccountDeletionPending(false);
      setDeletionExpiresAt(null);
      setSettingsLoading(false);
      setTermsAccepted(false);
      setTermsLoading(false);
      return;
    }
    setSettingsLoading(true);
    setSettingsLoadError(null);
    setTermsLoading(true);
    void (async () => {
      try {
        const withStartupTimeout = <T,>(promise: PromiseLike<T>, label: string, ms = 10000): Promise<T> =>
          new Promise<T>((resolve, reject) => {
            const timer = window.setTimeout(() => reject(new Error(`${label} timed out`)), ms);
            Promise.resolve(promise).then(
              (value) => { window.clearTimeout(timer); resolve(value); },
              (error) => { window.clearTimeout(timer); reject(error); },
            );
          });
        const { data: accountState, error: accountStateError } = await withStartupTimeout(
          supabase.rpc('vow_restore_or_purge_account'),
          'Account-state check',
        ).catch((error) => ({ data: null, error: error instanceof Error ? error : new Error(String(error)) }));
        if (accountStateError) {
          console.warn('[VOW] Account-state verification is unavailable:', accountStateError.message);

          // navigator.onLine only reports network-interface status; it does not
          // prove that Supabase rejected the user's session. Validate the token
          // independently and sign out only for an explicit authentication failure.
          const { error: authValidationError } = await supabase.auth.getUser();
          const authStatus = Number((authValidationError as { status?: number } | null)?.status);
          const authCode = String((authValidationError as { code?: string } | null)?.code || '').toLowerCase();
          const authMessage = String(authValidationError?.message || '').toLowerCase();
          const sessionRejected = Boolean(authValidationError) && (
            authStatus === 401 ||
            ['invalid_jwt', 'jwt_expired', 'session_not_found', 'user_not_found'].includes(authCode) ||
            /invalid (jwt|token)|jwt (is )?expired|session (was )?not found/.test(authMessage)
          );

          if (sessionRejected) {
            console.warn('[VOW] Supabase explicitly rejected the persisted session; signing out locally.');
            await supabase.auth.signOut({ scope: 'local' });
            return;
          }
          // Transient RPC/auth-validation failures leave the local session intact.
          // Continue loading cached/account data and allow the app to recover.
        } else if (accountState?.status === 'deletion_pending') {
          if (cancelled) return;
          setAccountDeletionPending(true);
          setDeletionExpiresAt(typeof accountState.deletion_expires_at === 'string' ? accountState.deletion_expires_at : null);
          setSettingsLoading(false);
          setTermsLoading(false);
          accountStateReady.current = false;
          await cancelAllVowNotifications();
          await clearCloudPushRegistration(session.user.id);
          return;
        } else if (accountState?.status === 'purge_pending' || accountState?.status === 'purge_required' || accountState?.status === 'purged') {
          await clearCloudPushRegistration(session.user.id);
          await supabase.auth.signOut({ scope: 'local' });
          return;
        }
        setAccountDeletionPending(false);
        setDeletionExpiresAt(null);
        accountStateReady.current = true;

        const [settingsResult, termsResult] = await withStartupTimeout(
          Promise.all([
            supabase.from('user_settings').select('*').eq('user_id', session.user.id).maybeSingle(),
            supabase.from('vow_terms_acceptances').select('id').eq('user_id', session.user.id).eq('terms_version', VOW_TERMS_VERSION).maybeSingle(),
          ]),
          'Account settings load',
        );
        if (cancelled) return;
        const settingsCacheKey = `vow:offline-settings:${session.user.id}`;
        const termsCacheKey = `vow:terms-accepted:${session.user.id}:${VOW_TERMS_VERSION}`;
        let cachedSettings: UserSettings | null = null;
        let cachedTerms = false;
        try {
          const rawSettings = localStorage.getItem(settingsCacheKey);
          if (rawSettings) cachedSettings = JSON.parse(rawSettings) as UserSettings;
          cachedTerms = localStorage.getItem(termsCacheKey) === 'true';
        } catch { /* Storage may be unavailable or contain an invalid cache. */ }

        if (settingsResult.error) console.warn('[VOW] Failed to load user settings:', settingsResult.error.message);
        if (termsResult.error) console.warn('[VOW] Failed to load terms acceptance:', termsResult.error.message);
        const resolvedSettings = settingsResult.data as UserSettings | null;
        if (settingsResult.error && !cachedSettings) {
          // A failed settings read is not proof that this is a new account.
          // Do not send returning users through onboarding until the read succeeds.
          setSettingsLoadError('VOW could not verify your account settings. Your existing account has not been changed.');
        } else {
          setSettingsLoadError(null);
        }
        if (resolvedSettings) {
          setSettings(resolvedSettings);
          try { localStorage.setItem(settingsCacheKey, JSON.stringify(resolvedSettings)); } catch { /* Offline cache is best-effort. */ }
        } else {
          setSettings(cachedSettings);
        }
        if (termsResult.data) {
          setTermsAccepted(true);
          try { localStorage.setItem(termsCacheKey, 'true'); } catch { /* Offline cache is best-effort. */ }
        } else if (termsResult.error && typeof navigator !== 'undefined' && !navigator.onLine) {
          // Offline launch: don't turn a transient read failure into a new legal gate.
          // If this is a returning account, allow offline access and reconcile on reconnect.
          setTermsAccepted(true);
        } else {
          setTermsAccepted(cachedTerms);
        }
      } catch (err) {
        console.error('[VOW] Failed to load account state:', err);
        if (cancelled) return;
        setSettings(null);
        setSettingsLoadError('VOW could not load your account settings. Please retry before continuing.');
        setTermsAccepted(false);
      } finally {
        if (!cancelled) {
          setSettingsLoading(false);
          setTermsLoading(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [session, accountStateVersion]);

  useEffect(() => {
    if (!session) return;
    const reconcileOfflineState = async () => {
      const [settingsResult, termsResult] = await Promise.all([
        supabase.from('user_settings').select('*').eq('user_id', session.user.id).maybeSingle(),
        supabase.from('vow_terms_acceptances').select('id').eq('user_id', session.user.id).eq('terms_version', VOW_TERMS_VERSION).maybeSingle(),
      ]);
      if (settingsResult.data) {
        setSettings(settingsResult.data as UserSettings);
        try { localStorage.setItem(`vow:offline-settings:${session.user.id}`, JSON.stringify(settingsResult.data)); } catch { /* best-effort cache */ }
      }
      if (!termsResult.error) {
        const accepted = Boolean(termsResult.data);
        setTermsAccepted(accepted);
        try {
          const key = `vow:terms-accepted:${session.user.id}:${VOW_TERMS_VERSION}`;
          if (accepted) localStorage.setItem(key, 'true');
          else localStorage.removeItem(key);
        } catch { /* best-effort cache */ }
      }
    };
    window.addEventListener('online', reconcileOfflineState);
    return () => window.removeEventListener('online', reconcileOfflineState);
  }, [session]);

  useEffect(() => {
    if (!session) return;
    void supabase.rpc('vow_sync_personal_build_entitlement', { p_build_tier: VOW_BUILD_TIER }).then(({ error }) => {
      if (error) console.warn('[VOW] Personal build entitlement sync skipped:', error.message);
    });
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    const validateAccount = async () => {
      if (!accountStateReady.current) return;
      const { data, error } = await supabase.rpc('vow_account_is_active');
      if (!active) return;
      if (error) {
        console.warn('[VOW] Account status check failed:', error.message);
        return;
      }
      if (data === false) {
        setAccountSuspended(true);
        await cancelAllVowNotifications();
        await clearCloudPushRegistration(session.user.id);
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
        if (signOutError) console.warn('[VOW] Suspended account sign-out failed:', signOutError);
      }
    };
    void validateAccount();
    const listener = CapacitorApp.addListener('resume', () => { void validateAccount(); });
    const interval = window.setInterval(() => { void validateAccount(); }, 5 * 60 * 1000);
    return () => {
      active = false;
      listener.then((handle) => handle.remove());
      window.clearInterval(interval);
    };
  }, [session]);

  useEffect(() => {
    if (!session || !termsAccepted || !Capacitor.isNativePlatform()) return;
    const promptKey = `vow:notification-permission-prompted:${session.user.id}`;
    try {
      if (localStorage.getItem(promptKey) === 'true') return;
    } catch {
      // Continue; the OS permission state remains authoritative.
    }

    void requestNotificationPermission()
      .then(async (permission) => {
        // The first-run OS prompt is also the user's choice to enable VOW
        // reminders. Keep the in-app preference aligned on that first grant;
        // later manual opt-outs are respected because this prompt runs once.
        if (permission === 'granted') {
          try {
            // setNotificationPreferences performs the single remote-push
            // registration after saving the enabled preference. Do not register
            // again here; duplicate calls can trigger redundant FCM token refreshes.
            await setNotificationPreferences({ enabled: true });
          } catch (preferenceError) {
            console.warn('[VOW] Notification permission was granted, but the reminder preference could not be enabled:', preferenceError);
          }
        }
        try { localStorage.setItem(promptKey, 'true'); } catch { /* ignore */ }
      })
      .catch((err) => {
        console.warn('[VOW] Notification permission request failed:', err);
        try { localStorage.setItem(promptKey, 'true'); } catch { /* ignore */ }
      });
  }, [session, termsAccepted]);

  useEffect(() => {
    if (!session || !termsAccepted) return;

    let active = true;
    let cleanupPushAction: (() => void) | null = null;

    // Only setup push if permission already granted
    void getNotificationPermission()
      .then((permission) => {
        if (permission === 'granted' && isRemotePushConfigured()) {
          return setupCloudPushNotifications();
        }
        // Remove stale remote registrations when this build is local-only or
        // Android notification permission has been revoked. Local reminders
        // remain the fallback when the OS permits them.
        return clearCloudPushRegistration();
      })
      .catch((err) => {
        console.warn('[VOW] Cloud push setup failed:', err);
      });

    void setupCloudPushActionListener(() => {
      window.dispatchEvent(new CustomEvent('vow:navigate', { detail: 'goals' }));
    }).then((cleanup) => {
      if (active) cleanupPushAction = cleanup;
      else cleanup();
    }).catch((err) => {
      console.warn('[VOW] Push action listener setup failed:', err);
    });

    return () => {
      active = false;
      cleanupPushAction?.();
    };
  }, [session, termsAccepted]);

  useEffect(() => {
    if (!session || !termsAccepted) return;
    const sync = () => { void syncUserUpcomingSessionNotifications(session.user.id).catch((err) => console.warn('[VOW] Notification sync failed:', err)); };
    sync();
    const listener = CapacitorApp.addListener('resume', sync);
    return () => { listener.then((handle) => handle.remove()); };
  }, [session, termsAccepted]);

  function handleLanguagePreview(nextLanguage: string) {
    if (isSupportedLanguage(nextLanguage)) setAppLanguage(nextLanguage);
  }

  async function handleLanguageChange(nextLanguage: string) {
    if (!session) throw new Error('Sign in to change your language preference.');
    if (!isSupportedLanguage(nextLanguage)) throw new Error('Choose one of VOW’s supported languages.');
    const language = nextLanguage;
    if ((settings?.preferred_language || 'en') === language) {
      try { localStorage.setItem('vow:language', language); } catch { /* best-effort preference cache */ }
      return;
    }
    const { error } = await supabase.from('user_settings').upsert({
      user_id: session.user.id,
      preferred_language: language,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw error;
    try { localStorage.setItem('vow:language', language); } catch { /* best-effort preference cache */ }
    setAppLanguage(language);
    setSettings((current) => current ? { ...current, preferred_language: language } : current);
  }

  async function handleOnboardingComplete() {
    if (!session) return;
    setSettingsLoading(true);
    const { data, error } = await supabase.from('user_settings').select('*').eq('user_id', session.user.id).maybeSingle();
    if (error) {
      console.error('[VOW] Failed to refresh settings:', error);
      setSettingsLoadError('VOW could not verify your saved settings. Please retry.');
      setSettingsLoading(false);
      return;
    }
    setSettingsLoadError(null);
    setSettings(data as UserSettings | null);
    setSettingsLoading(false);
  }

  useEffect(() => {
    if (!session) {
      setAppLanguage(getStoredLanguage());
      return;
    }
    if (!settingsLoading) {
      const savedLanguage = settings?.preferred_language;
      setAppLanguage(isSupportedLanguage(savedLanguage) ? savedLanguage : 'en');
      if (isSupportedLanguage(savedLanguage)) {
        try { localStorage.setItem('vow:language', savedLanguage); } catch { /* best-effort preference cache */ }
      }
    }
  }, [session, settings?.preferred_language, settingsLoading]);

  useEffect(() => {
    document.documentElement.lang = appLanguage;
    document.documentElement.dir = getLanguageDirection(appLanguage);
    setActiveLanguage(appLanguage);
    const root = document.getElementById('root');
    if (!root) return;
    return installUiLocalization(root, appLanguage);
  }, [appLanguage]);

  const contentReady = !loading && !settingsLoading && !termsLoading;
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      if (!splashMinElapsed || (!contentReady && !splashFailsafeElapsed) || nativeSplashHidden.current) return;
      nativeSplashHidden.current = true;
      void SplashScreen.hide().catch((error) => {
        nativeSplashHidden.current = false;
        console.warn('[VOW] Native splash could not be dismissed:', error);
      });
      return;
    }
    if (splashMounted && splashMinElapsed && contentReady && !splashFadingOut) {
      setSplashFadingOut(true);
      const timer = window.setTimeout(() => setSplashMounted(false), SPLASH_FADE_OUT_MS);
      return () => window.clearTimeout(timer);
    }
  }, [splashMounted, splashMinElapsed, splashFailsafeElapsed, contentReady, splashFadingOut]);

  let content: React.ReactNode;
  if (loading) content = <AppLoading />;
  else if (passwordRecovery && session) content = <PasswordRecoveryPage onComplete={clearPasswordRecovery} />;
  else if (session && (settingsLoading || termsLoading)) content = <AppLoading />;
  else if (!session) content = <AuthPage suspended={accountSuspended} onSuspensionDismiss={() => setAccountSuspended(false)} />;
  else if (accountDeletionPending) content = (
    <AccountDeletionPendingPage
      expiresAt={deletionExpiresAt}
      onRestore={async () => {
        const { data, error } = await supabase.rpc('vow_restore_account');
        if (error) throw error;
        if (data?.status === 'expired') {
          await clearCloudPushRegistration(session.user.id);
          await supabase.auth.signOut({ scope: 'local' });
          return;
        }
        setAccountDeletionPending(false);
        setDeletionExpiresAt(null);
        setAccountStateVersion((v) => v + 1);
      }}
      onSignOut={async () => {
        await clearCloudPushRegistration(session.user.id);
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
      }}
    />
  );
  else if (settingsLoadError) content = (
    <main className="min-h-screen flex items-center justify-center p-6">
      <section className="max-w-md text-center">
        <BrandLogo className="w-16 h-16 mx-auto mb-6" />
        <h1 className="vow-heading text-xl text-vow-ink mb-3">Your account is safe</h1>
        <p className="text-sm text-vow-muted mb-6">{settingsLoadError}</p>
        <button type="button" className="vow-btn-primary" onClick={() => window.location.reload()}>Retry</button>
      </section>
    </main>
  );
  else content = (
    <ProtectedRoute fallback={<AuthPage suspended={accountSuspended} onSuspensionDismiss={() => setAccountSuspended(false)} />}>
      {!termsAccepted ? (
        <TermsAcceptance userId={session.user.id} onAccepted={() => setTermsAccepted(true)} />
      ) : !settings || !settings.onboarding_complete ? (
        <Onboarding userId={session.user.id} initialLanguage={appLanguage} onLanguagePreview={handleLanguagePreview} onComplete={handleOnboardingComplete} />
      ) : view === 'legal' ? (
        <LegalPage onBack={goBack} />
      ) : view === 'support' ? (
        <SupportPage onBack={goBack} onLegal={openLegalWebsite} />
      ) : (
        <AppShell currentView={view} onNavigate={navigate}>
          {view === 'dashboard' && <Dashboard onNavigate={navigate} />}
          {view === 'calendar' && <><NativeCalendarSync /><CalendarPage /></>}
          {view === 'goals' && <GoalsJournalWorkspace><GoalHistoryActions /></GoalsJournalWorkspace>}
          {view === 'review' && <><ReviewEntitlementBanner /><ReviewPage /></>}
          {view === 'progress' && <ProgressPage />}
          {view === 'profile' && <ProfilePage onLegal={() => void openLegalWebsite()} preferredLanguage={settings?.preferred_language || 'en'} onLanguageChange={handleLanguageChange} />}
          {view === 'connect' && <ConnectPage onBack={goBack} />}
          {view === 'upgrade' && <UpgradePage />}
        </AppShell>
      )}
    </ProtectedRoute>
  );
  return <LanguageContext.Provider value={appLanguage}>{content}{session && termsAccepted && !settingsLoading && !termsLoading && settings?.onboarding_complete && <ProductTour userId={session.user.id} onNavigate={navigate} />}{splashMounted && <SplashOverlay fadingOut={splashFadingOut} />}</LanguageContext.Provider>;
}

function AppLoading() { return <div className="min-h-screen bg-vow-bg flex items-center justify-center" aria-label="Loading"><div className="vow-loading-dots"><span /><span /><span /></div></div>; }
export default function App() { return <ThemeProvider><AuthProvider><AppContent /></AuthProvider></ThemeProvider>; }
