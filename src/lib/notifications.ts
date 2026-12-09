import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type PermissionStatus } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { VOW_BUILD_TIER } from '@/lib/buildTier';
import { supabase } from '@/lib/supabase';
import type { Session, SessionAction } from '@/types/database';

export type NotificationPermission = PermissionStatus['display'];
export type NotificationPreferences = {
  enabled: boolean;
  sound: boolean;
  vibration: boolean;
  sessions: boolean;
  weeklyReviews: boolean;
  deadlines: boolean;
  streaks: boolean;
};

const CHANNEL_PREFIX = 'vow-reminders';
const PREF_KEY_PREFIX = 'vow:notification-preferences:';
let activeNotificationUserId: string | null = null;

export function setNotificationUser(userId: string | null): void {
  activeNotificationUserId = userId;
}

function preferenceKey(userId: string | null): string {
  return `${PREF_KEY_PREFIX}${userId || 'signed-out'}`;
}
const DEFAULT_PREFERENCES: NotificationPreferences = {
  enabled: false, sound: true, vibration: true,
  sessions: true, weeklyReviews: true, deadlines: true, streaks: true,
};
const PUSH_TOKEN_KEY = 'vow:fcm-token';
let pushListenersReady = false;
let pushRegistrationWaiter: { resolve: () => void; reject: (error: Error) => void; timeoutId: number } | null = null;
let cloudPushSetupPromise: Promise<void> | null = null;

export function isRemotePushConfigured(): boolean {
  return import.meta.env.VITE_ANDROID_REMOTE_NOTIFICATIONS === 'true';
}

function finishPushRegistration(error?: Error): void {
  if (!pushRegistrationWaiter) return;
  window.clearTimeout(pushRegistrationWaiter.timeoutId);
  const waiter = pushRegistrationWaiter;
  pushRegistrationWaiter = null;
  if (error) waiter.reject(error);
  else waiter.resolve();
}

function channelId(preferences: NotificationPreferences): string {
  const sound = preferences.sound ? 'sound' : 'silent';
  const vibration = preferences.vibration ? 'vibrate' : 'quiet';
  return `${CHANNEL_PREFIX}-${sound}-${vibration}-v1`;
}

function isVowNotification(notification: { title: string; extra?: unknown }): boolean {
  if (notification.extra && typeof notification.extra === 'object' && 'vow' in notification.extra) {
    return (notification.extra as { vow?: unknown }).vow === true;
  }
  // Legacy VOW reminders did not persist channelId in pending notification
  // records, so retain a title-based fallback for reminders created by older builds.
  return notification.title.startsWith('VOW ·');
}

export function getNotificationPreferences(userId: string | null = activeNotificationUserId): NotificationPreferences {
  try {
    const stored = localStorage.getItem(preferenceKey(userId));
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<NotificationPreferences>;
      return {
        enabled: parsed.enabled === true,
        sound: parsed.sound !== false,
        vibration: parsed.vibration !== false,
        sessions: parsed.sessions !== false,
        weeklyReviews: parsed.weeklyReviews !== false,
        deadlines: parsed.deadlines !== false,
        streaks: parsed.streaks !== false,
      };
    }
  } catch {
    // Notification delivery should not depend on localStorage being available.
  }
  return DEFAULT_PREFERENCES;
}

async function persistRemoteReminderPreference(preferences: NotificationPreferences, userId: string | null): Promise<void> {
  if (!userId) return;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const { error } = await supabase.from('reminder_preferences').upsert({
    user_id: userId,
    enabled: preferences.enabled,
    sessions_enabled: preferences.sessions,
    weekly_reviews_enabled: preferences.weeklyReviews,
    deadlines_enabled: preferences.deadlines,
    streaks_enabled: preferences.streaks,
    timezone,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
}

export async function loadRemoteNotificationPreferences(userId: string | null): Promise<NotificationPreferences> {
  const local = getNotificationPreferences(userId);
  if (!userId) return local;
  const { data, error } = await supabase.from('reminder_preferences')
    .select('enabled,sessions_enabled,weekly_reviews_enabled,deadlines_enabled,streaks_enabled')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return local;
  const next: NotificationPreferences = {
    ...local,
    enabled: data.enabled === true,
    sessions: data.sessions_enabled !== false,
    weeklyReviews: data.weekly_reviews_enabled !== false,
    deadlines: data.deadlines_enabled !== false,
    streaks: data.streaks_enabled !== false,
  };
  try { localStorage.setItem(preferenceKey(userId), JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export async function setNotificationPreferences(preferences: Partial<NotificationPreferences>, userId: string | null = activeNotificationUserId): Promise<NotificationPreferences> {
  const next = { ...getNotificationPreferences(userId), ...preferences };

  if (!Capacitor.isNativePlatform()) {
    await persistRemoteReminderPreference(next, userId);
    try { localStorage.setItem(preferenceKey(userId), JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  }

  if (!next.enabled) {
    // Turn off server delivery first. Even if device-token cleanup later fails,
    // the server will no longer send routine reminders to this account.
    await persistRemoteReminderPreference(next, userId);
    try { localStorage.setItem(preferenceKey(userId), JSON.stringify(next)); } catch { /* ignore */ }
    await clearCloudPushRegistration();
    await cancelAllVowNotifications();
    return next;
  }

  if (await getNotificationPermission() !== 'granted') {
    const denied = { ...next, enabled: false };
    await persistRemoteReminderPreference(denied, userId);
    try { localStorage.setItem(preferenceKey(userId), JSON.stringify(denied)); } catch { /* ignore */ }
    return denied;
  }

  await persistRemoteReminderPreference(next, userId);
  try { localStorage.setItem(preferenceKey(userId), JSON.stringify(next)); } catch { /* ignore */ }

  const token = await getStoredPushToken();
  if (token && isRemotePushConfigured()) {
    const { error } = await supabase.rpc('vow_touch_push_device', { p_token: token, p_build_tier: VOW_BUILD_TIER, p_channel_id: channelId(next) });
    if (error) throw error;
  }
  await syncCurrentUserUpcomingSessionNotifications();
  return next;
}

export async function setupNotifications(preferences = getNotificationPreferences()): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  await LocalNotifications.createChannel({
    id: channelId(preferences),
    name: 'VOW reminders',
    description: 'Scheduled VOW commitment reminders.',
    importance: 4,
    visibility: 1,
    vibration: preferences.vibration,
    sound: preferences.sound ? 'default' : undefined,
  });
}

export async function getNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!Capacitor.isNativePlatform()) return 'unsupported';
  const result = await LocalNotifications.checkPermissions();
  return result.display;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!Capacitor.isNativePlatform()) return 'unsupported';

  let permission = await LocalNotifications.checkPermissions();
  if (permission.display !== 'granted') {
    permission = await LocalNotifications.requestPermissions();
  }
  if (permission.display !== 'granted') return permission.display;

  await setupNotifications();

  return permission.display;
}

/**
 * Request precise Android reminder timing only after the user explicitly
 * enables session reminders. If access is declined, VOW can still schedule
 * inexact local notifications instead of disabling reminders altogether.
 */
export async function requestExactAlarmPermission(): Promise<boolean | null> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return null;

  try {
    let setting = await LocalNotifications.checkExactNotificationSetting();
    if (setting.exact_alarm === 'granted') return true;

    setting = await LocalNotifications.changeExactNotificationSetting();
    return setting.exact_alarm === 'granted';
  } catch (error) {
    console.warn('[VOW] Exact-alarm access is unavailable; reminders will use the OS fallback:', error);
    return false;
  }
}

export async function scheduleReminder(id: number, title: string, body: string, at: Date, sessionId?: string, kind: 'session' | 'action' = 'session'): Promise<void> {
  if (!Capacitor.isNativePlatform() || at.getTime() <= Date.now()) return;

  const preferences = getNotificationPreferences();
  if (!preferences.enabled || !preferences.sessions || await getNotificationPermission() !== 'granted') return;

  await setupNotifications(preferences);

  // Always replace an existing reminder with the same stable ID. This is
  // essential when a session is moved or its notification settings change.
  await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => undefined);

  let exactAlarmGranted: boolean | undefined;
  if (Capacitor.getPlatform() === 'android') {
    try {
      exactAlarmGranted = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
    } catch (error) {
      console.warn('[VOW] Exact-alarm state could not be checked; scheduling an inexact reminder:', error);
      exactAlarmGranted = false;
    }
  }

  const result = await LocalNotifications.schedule({
    notifications: [{
      id,
      title,
      body,
      channelId: channelId(preferences),
      sound: preferences.sound ? 'default' : undefined,
      extra: { vow: true, kind, ...(sessionId ? { sessionId } : {}) },
      ...(exactAlarmGranted === undefined ? {} : { isExactNotification: exactAlarmGranted }),
      schedule: { at, allowWhileIdle: true },
    }],
  });
  if (result.warning) {
    console.warn('[VOW] A reminder was scheduled without exact-alarm access:', result.warning);
  }
}

export async function cancelReminder(id: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => undefined);
}

export async function cancelActionRemindersForSession(sessionId: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const pending = await LocalNotifications.getPending();
  const ids = pending.notifications.filter((notification) => {
    if (!isActionReminder(notification) || !notification.extra || typeof notification.extra !== 'object') return false;
    return (notification.extra as { sessionId?: unknown }).sessionId === sessionId;
  }).map((notification) => notification.id);
  if (ids.length) await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
}

export async function syncSessionActionReminders(sessionId: string, sessionTitle: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const preferences = getNotificationPreferences();
  if (!preferences.enabled || !preferences.sessions) return;
  if (await getNotificationPermission() !== 'granted') return;
  const { data, error } = await supabase.from('session_actions').select('*').eq('session_id', sessionId).eq('status', 'pending').not('scheduled_at', 'is', null);
  if (error) throw error;
  const actions = (data || []) as SessionAction[];
  const desired = new Set(actions.filter((action) => new Date(action.scheduled_at || '').getTime() > Date.now()).map((action) => notificationId(action.id)));
  const pending = await LocalNotifications.getPending();
  const stale = pending.notifications.filter((notification) => {
    if (!isActionReminder(notification) || !notification.extra || typeof notification.extra !== 'object') return false;
    return (notification.extra as { sessionId?: unknown }).sessionId === sessionId && !desired.has(notification.id);
  }).map((notification) => notification.id);
  if (stale.length) await LocalNotifications.cancel({ notifications: stale.map((id) => ({ id })) });
  for (const action of actions) {
    if (!action.scheduled_at || new Date(action.scheduled_at).getTime() <= Date.now()) continue;
    await scheduleReminder(notificationId(action.id), `VOW · ${action.title.slice(0, 48)}`, `Action for ${sessionTitle}`, new Date(action.scheduled_at), sessionId, 'action');
  }
}

export async function cancelAllVowNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const pending = await LocalNotifications.getPending();
  const ids = pending.notifications
    .filter((notification) => isVowNotification(notification))
    .map((notification) => notification.id);

  if (ids.length > 0) {
    await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
  }
}

export function notificationId(sessionId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < sessionId.length; i += 1) {
    hash ^= sessionId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // Android notification IDs are signed 32-bit integers; keep the value
  // positive and never use zero.
  const id = (hash >>> 0) & 0x7fffffff;
  return id || 1;
}

function isActionReminder(notification: { extra?: unknown }): boolean {
  return Boolean(notification.extra && typeof notification.extra === 'object' && 'kind' in notification.extra
    && (notification.extra as { kind?: unknown }).kind === 'action');
}

export async function syncUpcomingSessionNotifications(sessions: Session[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const preferences = getNotificationPreferences();
  if (!preferences.enabled || !preferences.sessions) {
    await cancelAllVowNotifications();
    return;
  }

  if (await getNotificationPermission() !== 'granted') return;

  await setupNotifications(preferences);

  const now = Date.now();
  const upcoming = sessions.filter((session) => {
    if (!session.scheduled_at) return false;
    const at = new Date(session.scheduled_at).getTime();
    return session.status === 'scheduled' && Number.isFinite(at) && at > now;
  });

  const desiredIds = new Set(upcoming.map((session) => notificationId(session.id)));

  // Reconcile every VOW channel, including the previous v4 channel. This
  // cleans up reminders created by older app builds and catches deleted,
  // completed, skipped and moved sessions.
  const pending = await LocalNotifications.getPending();
  const staleIds = pending.notifications
    .filter((notification) => isVowNotification(notification) && !desiredIds.has(notification.id) && !isActionReminder(notification))
    .map((notification) => notification.id);

  if (staleIds.length > 0) {
    await LocalNotifications.cancel({ notifications: staleIds.map((id) => ({ id })) });
  }

  // Cancel + recreate desired IDs as well. This makes a sync authoritative:
  // changed session times, text, sound and vibration are actually applied.
  const desiredPendingIds = upcoming.map((session) => notificationId(session.id));
  if (desiredPendingIds.length > 0) {
    await LocalNotifications.cancel({ notifications: desiredPendingIds.map((id) => ({ id })) }).catch(() => undefined);
  }

  for (const session of upcoming) {
    await scheduleReminder(
      notificationId(session.id),
      `VOW · ${session.title}`,
      `${session.duration_minutes} min commitment. This is the time you set aside for it.`,
      new Date(session.scheduled_at || ''),
      session.id,
    );
  }
}

async function syncCurrentUserUpcomingSessionNotifications(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await syncUserUpcomingSessionNotifications(user.id);
}

export async function syncUserUpcomingSessionNotifications(userId: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  // Server preferences are authoritative. Load them before syncing so an
  // early app-start sync cannot overwrite a user's saved category choices
  // with local defaults from a fresh install.
  const preferences = await loadRemoteNotificationPreferences(userId);
  await persistRemoteReminderPreference(preferences, userId);
  if (!preferences.enabled) {
    await cancelAllVowNotifications();
    return;
  }

  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'scheduled')
    .gte('scheduled_at', new Date().toISOString())
    .order('scheduled_at', { ascending: true });

  if (error) throw error;
  await syncUpcomingSessionNotifications((data || []) as Session[]);
}


async function getStoredPushToken(): Promise<string | null> {
  try { return localStorage.getItem(PUSH_TOKEN_KEY); } catch { return null; }
}

async function clearStoredPushToken(): Promise<void> {
  try { localStorage.removeItem(PUSH_TOKEN_KEY); } catch { /* ignore */ }
}

export function setupCloudPushNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return Promise.resolve();
  if (!getNotificationPreferences().enabled) return Promise.resolve();
  if (!isRemotePushConfigured()) return Promise.reject(new Error('REMOTE_PUSH_NOT_CONFIGURED'));
  if (cloudPushSetupPromise) return cloudPushSetupPromise;
  cloudPushSetupPromise = registerCloudPushNotifications();
  return cloudPushSetupPromise.finally(() => {
    cloudPushSetupPromise = null;
  });
}

async function registerCloudPushNotifications(): Promise<void> {
  const permission = await PushNotifications.checkPermissions();
  if (permission.receive !== 'granted') {
    const requested = await PushNotifications.requestPermissions();
    if (requested.receive !== 'granted') throw new Error('REMOTE_PUSH_PERMISSION_DENIED');
  }

  if (!pushListenersReady) {
    await PushNotifications.addListener('registration', async ({ value }) => {
      try {
        localStorage.setItem(PUSH_TOKEN_KEY, value);
        const { error } = await supabase.rpc('vow_touch_push_device', {
          p_token: value,
          p_build_tier: VOW_BUILD_TIER,
          p_channel_id: channelId(getNotificationPreferences()),
        });
        if (error) throw error;
        finishPushRegistration();
      } catch (error) {
        console.error('[VOW] Push registration sync failed:', error);
        finishPushRegistration(new Error('PUSH_REGISTRATION_SYNC_FAILED'));
      }
    });

    await PushNotifications.addListener('registrationError', (error) => {
      console.error('[VOW] Push registration failed:', error);
      finishPushRegistration(new Error('PUSH_REGISTRATION_FAILED'));
    });

    pushListenersReady = true;
  }

  await setupNotifications(getNotificationPreferences());
  const registration = new Promise<void>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      finishPushRegistration(new Error('PUSH_REGISTRATION_TIMEOUT'));
    }, 15_000);
    pushRegistrationWaiter = { resolve, reject, timeoutId };
  });
  try {
    await PushNotifications.register();
    await registration;
  } catch (error) {
    finishPushRegistration(error instanceof Error ? error : new Error('PUSH_REGISTRATION_FAILED'));
    throw error;
  }
}

export async function clearCloudPushRegistration(): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;

  const token = await getStoredPushToken();
  let remoteCleanupFailed = false;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (token && user) {
      const { error } = await supabase.from('vow_push_devices').delete().eq('token', token).eq('user_id', user.id);
      if (error) {
        remoteCleanupFailed = true;
        console.warn('[VOW] Remote push token cleanup failed; retaining the local token for a later retry:', error.message);
      }
    }
  } catch (error) {
    console.error('[VOW] Push registration cleanup failed; keeping the local token so cleanup can be retried:', error);
    remoteCleanupFailed = true;
  }

  try { await PushNotifications.unregister(); } catch (error) {
    console.warn('[VOW] Device push unregistration could not be confirmed:', error);
  }
  if (!remoteCleanupFailed) await clearStoredPushToken();
}

export async function setupCloudPushActionListener(onNavigate: (sessionId?: string) => void): Promise<() => void> {
  if (!isRemotePushConfigured() || !Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return () => undefined;

  const handle = await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const sessionId = typeof notification.data?.sessionId === 'string' ? notification.data.sessionId : undefined;
    onNavigate(sessionId);
  });
  return () => { void handle.remove(); };
}
