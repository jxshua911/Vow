import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Session } from '@/types/database';
import { formatTime, toDateString } from '@/lib/dates';
import { getIntlLocale } from '@/lib/i18n';
import { PageHeader } from './AppShell';
import { NATIVE_CALENDAR_REDIRECT, getWebCalendarRedirectUri } from '@/lib/nativeAuth';
import { listNativeCalendarEvents, type NativeCalendarEvent } from '@/lib/nativeCalendar';

type CalendarEvent = { id: string; summary?: string; description?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } };
type CalendarMode = 'month' | 'week';
const CACHE_KEY_PREFIX = 'vow:calendar-events:';
function getMonthStart(date: Date) { return new Date(date.getFullYear(), date.getMonth(), 1); }
function getMonthEnd(date: Date) { return new Date(date.getFullYear(), date.getMonth() + 1, 0); }
function getWeekStart(date: Date) { const day = date.getDay(); const diff = day === 0 ? -6 : 1 - day; const result = new Date(date); result.setDate(date.getDate() + diff); result.setHours(0,0,0,0); return result; }
function getDaysBetween(start: Date, end: Date) { const days: Date[] = []; const current = new Date(start); while (current <= end) { days.push(new Date(current)); current.setDate(current.getDate() + 1); } return days; }
function eventDate(event: CalendarEvent) { return event.start?.dateTime ? new Date(event.start.dateTime) : event.start?.date ? new Date(`${event.start.date}T00:00:00`) : null; }
function sameDay(a: Date, b: Date) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function formatMonth(date: Date) { return date.toLocaleDateString(getIntlLocale(), { month: 'long', year: 'numeric' }); }
function formatDay(date: Date) { return date.toLocaleDateString(getIntlLocale(), { weekday: 'short', day: 'numeric' }); }
function formatListDate(date: Date) { return date.toLocaleDateString(getIntlLocale(), { weekday: 'short', day: 'numeric', month: 'short' }); }
function isToday(date: Date) { return sameDay(date, new Date()); }

export function CalendarPage() {
  const { session: authSession } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [googleEvents, setGoogleEvents] = useState<CalendarEvent[]>([]);
  const [nativeEvents, setNativeEvents] = useState<NativeCalendarEvent[]>([]);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [phoneCalendarSyncEnabled, setPhoneCalendarSyncEnabled] = useState(false);

  useEffect(() => {
    const userId = authSession?.user.id;
    if (!userId) {
      setPhoneCalendarSyncEnabled(false);
      return;
    }
    try {
      setPhoneCalendarSyncEnabled(localStorage.getItem(`vow:native-calendar-sync:${userId}`) === 'true');
    } catch {
      setPhoneCalendarSyncEnabled(false);
    }
  }, [authSession?.user.id]);

  useEffect(() => {
    const syncStateChanged = (event: Event) => {
      const enabled = (event as CustomEvent<boolean>).detail === true;
      setPhoneCalendarSyncEnabled(enabled);
    };
    window.addEventListener('vow:native-calendar-sync-state', syncStateChanged);
    return () => window.removeEventListener('vow:native-calendar-sync-state', syncStateChanged);
  }, []);
  const [googleNeedsReauth, setGoogleNeedsReauth] = useState(false);
  const [googleStatusMessage, setGoogleStatusMessage] = useState<string | null>(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [mode, setMode] = useState<CalendarMode>('month');
  const [showAllMonthlyItems, setShowAllMonthlyItems] = useState(false);
  const [loading, setLoading] = useState(true);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [syncingGoals, setSyncingGoals] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [calendarSyncMessage, setCalendarSyncMessage] = useState('');
  const [creatingEvent, setCreatingEvent] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() => toDateString(new Date()));
  const [newTime, setNewTime] = useState('09:00');
  const [newDuration, setNewDuration] = useState('60');
  const [routineChange, setRoutineChange] = useState('');
  const [error, setError] = useState<string | null>(null);
  const createPanelRef = useRef<HTMLDivElement | null>(null);
  const routineInputRef = useRef<HTMLTextAreaElement | null>(null);

  const loadSessions = useCallback(async () => {
    if (!authSession) { setLoading(false); return; }
    if (!navigator.onLine) { setError('You’re offline. Reconnect to refresh your schedule.'); setLoading(false); return; }
    // Load the user's full session history so past completed, missed, skipped
    // and previously scheduled sessions remain visible when navigating back.
    const { data, error: sessionsError } = await supabase
      .from('sessions')
      .select('*')
      .eq('user_id', authSession.user.id)
      .order('scheduled_at', { ascending: true, nullsFirst: false });
    if (sessionsError) setError(navigator.onLine ? 'Could not refresh your schedule. Your saved calendar remains available.' : 'You’re offline. Reconnect to refresh your schedule.');
    else { setSessions(data || []); setError(null); }
    setLoading(false);
  }, [authSession]);
  const checkGoogleConnection = useCallback(async () => {
    if (!authSession || !navigator.onLine) return false;
    try {
      const { data, error: statusError } = await supabase.functions.invoke('google-calendar-auth', {
        headers: { Authorization: `Bearer ${authSession.access_token}` },
        body: { action: 'status' },
      });
      if (statusError) throw statusError;
      const needsReauth = Boolean(data?.needsReauth);
      const connected = Boolean(data?.connected) && !needsReauth;
      setGoogleConnected(connected);
      setGoogleNeedsReauth(needsReauth);
      if (needsReauth) {
        // Keep Google OAuth state inside the optional Google integration panel.
        // Phone-calendar sync is a separate native capability and must not look failed.
        setGoogleStatusMessage('Google Calendar authorization needs refreshing. Reconnect here only if you want Google Calendar account sync; phone-calendar sync works independently.');
      } else if (!data?.available && !connected) {
        setGoogleStatusMessage('Google Calendar account sync is not configured in this VOW environment.');
      } else {
        setGoogleStatusMessage(null);
        if (connected) setError(null);
      }
      return connected;
    } catch (err) {
      console.warn('[VOW] Google Calendar connection status check failed:', err);
      setGoogleStatusMessage('Could not verify Google Calendar account sync. Phone-calendar sync is separate.');
      return false;
    }
  }, [authSession]);
  const loadNativeEvents = useCallback(async () => { if (!authSession || !Capacitor.isNativePlatform()) { setNativeEvents([]); return; } try { const start = getMonthStart(currentDate); start.setHours(0, 0, 0, 0); const end = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0, 23, 59, 59, 999); setNativeEvents(await listNativeCalendarEvents(start, end)); } catch (err) { console.warn('[VOW] Device calendar read failed:', err); setNativeEvents([]); } }, [authSession, currentDate]);
  const loadGoogleEvents = useCallback(async () => { if (!authSession || !googleConnected || !navigator.onLine) return; setGoogleLoading(true); try {
    const start = mode === 'week' ? getWeekStart(currentDate) : getMonthStart(currentDate);
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    const end = mode === 'week' ? new Date(start.getTime() + 21 * 24 * 60 * 60 * 1000) : new Date(currentDate.getFullYear(), currentDate.getMonth() + 2, 7, 23, 59, 59, 999); const { data, error: functionError } = await supabase.functions.invoke('google-calendar-events', { headers: { Authorization: `Bearer ${authSession.access_token}` }, body: { action: 'list', timeMin: start.toISOString(), timeMax: end.toISOString() } }); if (functionError) throw functionError; const events = data?.events || []; setGoogleEvents(events); localStorage.setItem(`${CACHE_KEY_PREFIX}${authSession.user.id}`, JSON.stringify(events)); } catch (err) {
      console.warn('[VOW] Google Calendar refresh failed:', err);
      const context = (err as { context?: unknown })?.context;
      if (context instanceof Response) {
        const payload = await context.clone().json().catch(() => null) as { error?: unknown; code?: unknown; needsReauth?: unknown } | null;
        if (payload?.needsReauth === true || payload?.code === 'REAUTH_REQUIRED') {
          setGoogleConnected(false);
          setError(typeof payload.error === 'string' ? payload.error : 'Google Calendar needs updated permissions. Reconnect it to sync your calendars.');
          return;
        }
      }
      const connected = await checkGoogleConnection();
      if (!connected) return;
      setError(navigator.onLine ? 'Could not sync Google Calendar right now. Your saved calendar events remain available.' : 'You’re offline. Saved calendar events remain available; reconnect to sync.');
    } finally { setGoogleLoading(false); } }, [authSession, googleConnected, checkGoogleConnection, currentDate, mode]);
  useEffect(() => {
    if (!authSession) { setGoogleEvents([]); return; }
    try { setGoogleEvents(JSON.parse(localStorage.getItem(`${CACHE_KEY_PREFIX}${authSession.user.id}`) || '[]')); } catch { setGoogleEvents([]); }
  }, [authSession]);
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem('vow:google-calendar-oauth-result');
      if (raw) localStorage.removeItem('vow:google-calendar-oauth-result');
    } catch { /* Local storage may be unavailable; server state remains authoritative. */ }
    if (!raw) return;
    try {
      const result = JSON.parse(raw) as { success?: boolean; error?: string | null; receivedAt?: number };
      if (typeof result.receivedAt === 'number' && Date.now() - result.receivedAt > 15 * 60 * 1000) return;
      if (!result.success) {
        setConnectingGoogle(false);
        setError(result.error || 'Google Calendar authorization was not completed.');
        return;
      }
      setConnectingGoogle(false);
      void checkGoogleConnection().then((active) => {
        // checkGoogleConnection owns the specific failure state (including
        // missing scopes); do not replace it with a generic callback message.
        if (active) setError(null);
      });
    } catch {
      setConnectingGoogle(false);
      setError('Could not read the Google Calendar callback. Please connect again.');
    }
  }, [checkGoogleConnection]);
  useEffect(() => { loadSessions(); checkGoogleConnection(); loadNativeEvents(); }, [loadSessions, checkGoogleConnection, loadNativeEvents]);
  useEffect(() => {
    const refresh = () => {
      void (async () => {
        await Promise.all([loadSessions(), checkGoogleConnection(), loadNativeEvents()]);
        if (googleConnected) await loadGoogleEvents();
      })();
    };
    window.addEventListener('vow:refresh', refresh);
    return () => window.removeEventListener('vow:refresh', refresh);
  }, [loadSessions, checkGoogleConnection, loadNativeEvents, loadGoogleEvents, googleConnected]);
  useEffect(() => {
    const reconnect = () => { setError(null); void loadSessions(); void checkGoogleConnection(); if (googleConnected) void loadGoogleEvents(); };
    const offline = () => setError('You’re offline. Saved calendar events remain available; reconnect to sync changes.');
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', reconnect); window.removeEventListener('offline', offline); };
  }, [loadSessions, checkGoogleConnection, loadGoogleEvents, googleConnected]);
  useEffect(() => { if (googleConnected) loadGoogleEvents(); }, [googleConnected, loadGoogleEvents]);
  useEffect(() => {
    const connected = () => {
      setConnectingGoogle(false);
      void checkGoogleConnection().then((active) => {
        // checkGoogleConnection owns the specific failure state (including
        // missing scopes); do not replace it with a generic callback message.
        if (active) setError(null);
      });
    };
    const failed = (event: Event) => { setConnectingGoogle(false); setError((event as CustomEvent<string>).detail || 'Google Calendar connection failed.'); };
    window.addEventListener('vow:google-calendar-connected', connected);
    window.addEventListener('vow:google-calendar-error', failed);
    return () => { window.removeEventListener('vow:google-calendar-connected', connected); window.removeEventListener('vow:google-calendar-error', failed); };
  }, [checkGoogleConnection]);
  useEffect(() => {
    let disposed = false;
    let resumeHandle: { remove: () => Promise<void> } | null = null;
    const refreshConnection = () => { if (!document.hidden) { void checkGoogleConnection(); void loadSessions(); void loadNativeEvents(); } };
    window.addEventListener('focus', refreshConnection);
    document.addEventListener('visibilitychange', refreshConnection);
    if (Capacitor.isNativePlatform()) {
      void App.addListener('resume', refreshConnection).then((handle) => { if (disposed) void handle.remove(); else resumeHandle = handle; }).catch((error) => console.warn('[VOW] Calendar resume listener could not be attached:', error));
    }
    return () => { disposed = true; window.removeEventListener('focus', refreshConnection); document.removeEventListener('visibilitychange', refreshConnection); if (resumeHandle) void resumeHandle.remove(); };
  }, [checkGoogleConnection, loadSessions, loadNativeEvents]);
  async function connectGoogleCalendar() { if (!authSession) return; setConnectingGoogle(true); setError(null); setGoogleStatusMessage(null); try { const redirectUri = Capacitor.isNativePlatform() ? NATIVE_CALENDAR_REDIRECT : getWebCalendarRedirectUri(); const { data, error: functionError } = await supabase.functions.invoke('google-calendar-auth', { body: { action: 'start', redirectUri } }); if (functionError) throw functionError; if (!data?.authorizationUrl) throw new Error('Google Calendar authorization URL was not returned.'); if (Capacitor.isNativePlatform()) await Browser.open({ url: data.authorizationUrl }); else window.location.assign(data.authorizationUrl); } catch (err) { setConnectingGoogle(false); setError(err instanceof Error ? err.message : 'Could not start Google Calendar connection.'); } }
  async function syncVowGoalsToGoogle() {
    if (!authSession || !googleConnected || syncingGoals) return;
    setSyncingGoals(true);
    setCalendarSyncMessage('');
    try {
      const { data: goals, error: goalsError } = await supabase.from('goals').select('id').eq('user_id', authSession.user.id).eq('status', 'active');
      if (goalsError) throw goalsError;
      if (!goals?.length) { setCalendarSyncMessage('You do not have any active goals to sync yet.'); return; }
      let created = 0, updated = 0, deleted = 0;
      for (const goal of goals) {
        const { data, error: syncError } = await supabase.functions.invoke('google-calendar-sync-goal', {
          headers: { Authorization: `Bearer ${authSession.access_token}` }, body: { goalId: goal.id },
        });
        if (syncError) throw syncError;
        if (data?.needsReauth) throw new Error('Google Calendar permissions need refreshing. Reconnect Google Calendar and try again.');
        if (data?.connected === false) throw new Error(data?.error || 'Google Calendar is not connected.');
        created += Number(data?.created_count || 0);
        updated += Number(data?.updated_count || 0);
        deleted += Number(data?.deleted_count || 0);
      }
      setCalendarSyncMessage(`Google Calendar is up to date. ${created} event(s) created, ${updated} refreshed and ${deleted} obsolete event(s) removed.`);
      await loadGoogleEvents();
    } catch (syncError) {
      console.error('[VOW] Google Calendar goal sync failed:', syncError);
      setCalendarSyncMessage(syncError instanceof Error ? syncError.message : 'VOW could not sync your goals to Google Calendar.');
    } finally { setSyncingGoals(false); }
  }
  async function disconnectGoogleCalendar() {
    if (!authSession || disconnectingGoogle) return;
    setDisconnectingGoogle(true);
    setCalendarSyncMessage('');
    try {
      const { data, error: disconnectError } = await supabase.functions.invoke('google-calendar-auth', {
        headers: { Authorization: `Bearer ${authSession.access_token}` }, body: { action: 'disconnect' },
      });
      if (disconnectError || data?.disconnected !== true) throw disconnectError || new Error('Google Calendar could not be disconnected.');
      setGoogleConnected(false);
      setGoogleNeedsReauth(false);
      setGoogleEvents([]);
      localStorage.removeItem(`${CACHE_KEY_PREFIX}${authSession.user.id}`);
      setGoogleStatusMessage('Google Calendar is disconnected. Existing events in your Google account have been left untouched.');
    } catch (disconnectError) {
      setCalendarSyncMessage(disconnectError instanceof Error ? disconnectError.message : 'Could not disconnect Google Calendar.');
    } finally { setDisconnectingGoogle(false); }
  }
  function selectDate(day: Date) { const date = toDateString(day); setSelectedDate(date); setNewDate(date); setRoutineChange(''); setNewTitle(''); setShowCreate(true); requestAnimationFrame(() => { createPanelRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' }); }); }
  function openCreateForCurrentDate() { setSelectedDate(newDate); setShowCreate(true); requestAnimationFrame(() => createPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }
  async function createGoogleEvent() { if (!authSession || !googleConnected || (!newTitle.trim() && !routineChange.trim())) return; setCreatingEvent(true); setError(null); try { const title = newTitle.trim() || 'Routine change'; const description = routineChange.trim() || undefined; const start = new Date(`${newDate}T${newTime}`); const end = new Date(start.getTime() + Math.max(15, Number(newDuration) || 60) * 60000); const { data, error: functionError } = await supabase.functions.invoke('google-calendar-events', { headers: { Authorization: `Bearer ${authSession.access_token}` }, body: { action: 'create', event: { summary: title, description, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() }, reminders: { useDefault: true } } } }); if (functionError) throw functionError; if (!data?.event) throw new Error('Google Calendar did not return the created event.'); const next = [...googleEvents, data.event]; setGoogleEvents(next); localStorage.setItem(`${CACHE_KEY_PREFIX}${authSession.user.id}`, JSON.stringify(next)); setShowCreate(false); setSelectedDate(null); setNewTitle(''); setRoutineChange(''); } catch (err) { setError(err instanceof Error ? err.message : 'Could not create Google Calendar event.'); } finally { setCreatingEvent(false); } }
  const calendarDays = useMemo(() => { if (mode === 'week') { const start = getWeekStart(currentDate); const end = new Date(start); end.setDate(start.getDate() + 6); return getDaysBetween(start, end); } const monthStart = getMonthStart(currentDate); const monthEnd = getMonthEnd(currentDate); const gridStart = getWeekStart(monthStart); const gridEnd = new Date(getWeekStart(monthEnd)); gridEnd.setDate(gridEnd.getDate() + 6); return getDaysBetween(gridStart, gridEnd); }, [currentDate, mode]);
  const sessionsForDay = (day: Date) => sessions.filter((item) => Boolean(item.scheduled_at) && sameDay(new Date(item.scheduled_at as string), day));
  const allCalendarEvents = useMemo<CalendarEvent[]>(() => {
    // Android commonly mirrors a Google account into the device calendar.
    // VOW sessions are also written to the device calendar, so merge both
    // sources and suppress their mirrored copies in the calendar-event layer.
    const normalizeTitle = (value: string) => value.trim().toLocaleLowerCase()
      .replace(/^vow\s*[·:-]\s*/i, '')
      .replace(/\s+/g, ' ');
    const nativeExternalEvents = nativeEvents.filter((event) => {
      const isVowPrefixed = /^vow\\s*[·:-]\\s*/i.test(String(event.summary || ''));
      if (!isVowPrefixed) return true;
      const eventStart = eventDate(event)?.getTime();
      const mirrorsVowSession = sessions.some((item) => {
        if (!item.scheduled_at || eventStart == null) return false;
        const sessionStart = new Date(item.scheduled_at).getTime();
        return Number.isFinite(sessionStart) && Math.abs(eventStart - sessionStart) <= 5 * 60 * 1000;
      });
      const hasVowDescription = /commitment created from VOW\\./i.test(String(event.description || ''));
      return !mirrorsVowSession && !hasVowDescription;
    });
    const combined: CalendarEvent[] = [...googleEvents, ...nativeExternalEvents];
    const seen: CalendarEvent[] = [];
    for (const event of combined) {
      const title = normalizeTitle(String(event.summary || ''));
      const start = eventDate(event)?.getTime();
      if (!title || start == null) continue;
      const mirrorsVowSession = sessions.some((sessionItem) => {
        if (!sessionItem.scheduled_at || normalizeTitle(sessionItem.title) !== title) return false;
        const sessionStart = new Date(sessionItem.scheduled_at).getTime();
        return Number.isFinite(sessionStart) && Math.abs(start - sessionStart) <= 5 * 60 * 1000;
      });
      if (mirrorsVowSession) continue;
      const duplicate = seen.some((candidate) => {
        const candidateTitle = normalizeTitle(String(candidate.summary || ''));
        const candidateStart = eventDate(candidate)?.getTime();
        if (title !== candidateTitle || candidateStart == null) return false;
        // Ignore source differences and small timestamp rounding, but retain
        // recurring events with different start times.
        return Math.abs(start - candidateStart) <= 5 * 60 * 1000;
      });
      if (!duplicate) seen.push(event);
    }
    return seen;
  }, [googleEvents, nativeEvents, sessions]);
  const flexibleSessions = sessions.filter((item) => item.status === 'scheduled' && !item.scheduled_at && Boolean(item.day_of_week));
  const unscheduledSessions = sessions.filter((item) => item.status === 'scheduled' && !item.scheduled_at && !item.day_of_week);
  const eventsForDay = (day: Date) => allCalendarEvents.filter((event) => { const date = eventDate(event); return date ? sameDay(date, day) : false; });
  const monthlyItems = useMemo(() => { const start = getMonthStart(currentDate); const end = getMonthEnd(currentDate); const sessionItems = sessions.filter((item) => { if (!item.scheduled_at) return false; const date = new Date(item.scheduled_at); return date >= start && date <= end; }).map((item) => ({ id: `session-${item.id}`, date: new Date(item.scheduled_at || ''), title: item.title, kind: 'Goal session' })); const googleItems = allCalendarEvents.map((event) => ({ event, date: eventDate(event) })).filter((item): item is { event: CalendarEvent; date: Date } => item.date !== null && item.date >= start && item.date <= end).map(({ event, date }) => ({ id: `google-${event.id}`, date, title: event.summary || 'Google event', kind: 'Calendar event' })); return [...sessionItems, ...googleItems].sort((a, b) => a.date.getTime() - b.date.getTime()); }, [currentDate, sessions, allCalendarEvents]);
  function movePeriod(direction: number) { const next = new Date(currentDate); if (mode === 'month') next.setMonth(next.getMonth() + direction); else next.setDate(next.getDate() + direction * 7); setCurrentDate(next); setShowAllMonthlyItems(false); }

  return <div data-vow-tour="calendar" data-phone-calendar-sync={phoneCalendarSyncEnabled ? 'enabled' : 'disabled'} className="min-w-0 max-w-full overflow-x-clip">
    <PageHeader title="Calendar" subtitle="See your commitments alongside the rest of your life." />
    <div className="mb-8 flex flex-col gap-4"><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><button onClick={() => movePeriod(-1)} className="w-11 h-11 min-h-11 border border-vow-border text-vow-muted" aria-label="Previous">←</button><button onClick={() => setCurrentDate(new Date())} className="px-3 h-11 border border-vow-border text-xs text-vow-muted">Today</button><button onClick={() => movePeriod(1)} className="w-11 h-11 min-h-11 border border-vow-border text-vow-muted" aria-label="Next">→</button></div><div className="flex border border-vow-border"><button onClick={() => setMode('month')} className={`px-3 py-2 text-xs ${mode === 'month' ? 'bg-vow-ink text-vow-bg' : 'text-vow-muted'}`}>Month</button><button onClick={() => setMode('week')} className={`px-3 py-2 text-xs ${mode === 'week' ? 'bg-vow-ink text-vow-bg' : 'text-vow-muted'}`}>Week</button></div></div><div className="flex items-center justify-between"><h2 className="vow-heading text-xl text-vow-ink">{mode === 'month' ? formatMonth(currentDate) : `${formatDay(calendarDays[0])} – ${formatDay(calendarDays[calendarDays.length - 1])}`}</h2><div className="flex items-center gap-4"><button onClick={loadGoogleEvents} disabled={!googleConnected || googleLoading} className="text-xs text-vow-muted disabled:opacity-40">{googleLoading ? 'Syncing...' : 'Refresh'}</button>{googleConnected && <button onClick={openCreateForCurrentDate} className="vow-btn-primary">+ Add event</button>}</div></div></div>
    {!googleConnected && <div className="border border-vow-border p-5 mb-8"><div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between"><div><p className="text-sm text-vow-ink font-medium">Google account calendar (optional)</p><p className="text-xs text-vow-muted mt-1">Connect Google to view and manage Google Calendar events here. To add VOW sessions to your device calendar, use Phone calendar sync instead.</p>{googleStatusMessage && <p role="status" className="text-xs text-vow-muted mt-2">{googleStatusMessage}</p>}</div><button onClick={connectGoogleCalendar} disabled={connectingGoogle} className="vow-btn-primary disabled:opacity-50">{connectingGoogle ? 'Connecting...' : googleNeedsReauth ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}</button></div></div>}
    {googleConnected && <div className="border border-vow-border p-5 mb-8"><div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><div><p className="text-sm text-vow-ink font-medium">Google Calendar connected</p><p className="text-xs text-vow-muted mt-1">Sync your active VOW goals to Google Calendar. Disconnecting will not delete events already in your Google account.</p>{calendarSyncMessage && <p role="status" className="text-xs text-vow-muted mt-2">{calendarSyncMessage}</p>}</div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void syncVowGoalsToGoogle()} disabled={syncingGoals || googleLoading} className="vow-btn-primary disabled:opacity-50">{syncingGoals ? 'Syncing goals…' : 'Sync VOW goals'}</button><button type="button" onClick={() => void disconnectGoogleCalendar()} disabled={disconnectingGoogle || syncingGoals} className="vow-btn-ghost disabled:opacity-50">{disconnectingGoogle ? 'Disconnecting…' : 'Disconnect'}</button></div></div></div>}
    {showCreate && <div ref={createPanelRef} className="border border-vow-ink p-5 mb-8 bg-vow-bg"><div className="flex items-center justify-between mb-4"><div><p className="vow-label mb-1">Selected date</p><p className="vow-heading text-xl text-vow-ink">{new Date(`${newDate}T00:00:00`).toLocaleDateString(getIntlLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p><p className="text-xs text-vow-muted mt-1">This is the date you tapped. Enter the change you want to make below.</p></div><button onClick={() => { setShowCreate(false); setSelectedDate(null); }} className="text-xs text-vow-muted">Close</button></div><div className="grid gap-3 md:grid-cols-4"><textarea ref={routineInputRef} value={routineChange} onChange={(e) => setRoutineChange(e.target.value)} placeholder="Type the change to your routine for this day..." rows={3} className="md:col-span-4 border border-vow-border bg-transparent px-3 py-2 text-sm text-vow-ink outline-none resize-none" /><input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Calendar title (optional)" className="md:col-span-2 border border-vow-border bg-transparent px-3 py-2 text-sm text-vow-ink outline-none" /><input type="date" value={newDate} onChange={(e) => { setNewDate(e.target.value); setSelectedDate(e.target.value); }} className="border border-vow-border bg-transparent px-3 py-2 text-sm text-vow-ink outline-none" /><input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} className="border border-vow-border bg-transparent px-3 py-2 text-sm text-vow-ink outline-none" /><input type="number" min="15" step="15" value={newDuration} onChange={(e) => setNewDuration(e.target.value)} className="border border-vow-border bg-transparent px-3 py-2 text-sm text-vow-ink outline-none" /><button onClick={createGoogleEvent} disabled={creatingEvent || !googleConnected || (!newTitle.trim() && !routineChange.trim())} className="vow-btn-primary md:col-span-3 disabled:opacity-50">{creatingEvent ? 'Saving...' : googleConnected ? 'Save routine change' : 'Connect Calendar to save'}</button></div></div>}
    {error && <div className="border-l-2 border-vow-ink pl-3 mb-6"><p className="text-xs text-vow-muted">{error}</p></div>}
    {loading ? <div className="text-sm text-vow-muted">Loading calendar...</div> : <><div className="grid min-w-0 grid-cols-7 border-t border-l border-vow-border">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day) => <div key={day} className="border-r border-b border-vow-border py-2 text-center text-[10px] uppercase tracking-wider text-vow-muted">{day}</div>)}{calendarDays.map((day) => { const daySessions = sessionsForDay(day); const dayEvents = eventsForDay(day); const outsideMonth = mode === 'month' && day.getMonth() !== currentDate.getMonth(); const dayKey = toDateString(day); const isSelected = selectedDate === dayKey; return <button key={dayKey} onClick={() => selectDate(day)} className={`h-[104px] sm:h-[120px] min-w-0 overflow-hidden text-left border-r border-b border-vow-border p-1.5 sm:p-2 ${outsideMonth ? 'opacity-35' : ''} ${isSelected ? 'bg-vow-border/20 ring-1 ring-inset ring-vow-ink' : 'hover:bg-vow-border/10'} transition-colors`} aria-pressed={isSelected}><div className={`text-xs mb-2 ${isSelected ? 'font-semibold text-vow-ink underline underline-offset-4' : isToday(day) ? 'font-semibold text-vow-ink' : 'text-vow-muted'}`}>{day.getDate()}</div><div className="space-y-1.5">{daySessions.slice(0, 2).map((item) => <div key={item.id} className="min-w-0 border-l-2 border-vow-ink pl-1.5 py-0.5"><p title={item.title} className="text-[10px] text-vow-ink leading-tight line-clamp-2 break-words">{item.title}</p><p className="text-[9px] text-vow-muted mt-0.5">{formatTime(item.scheduled_at)}</p></div>)}{dayEvents.slice(0, Math.max(0, 2 - Math.min(daySessions.length, 2))).map((event) => { const date = eventDate(event); return <div key={event.id} className="min-w-0 border-l-2 border-vow-border pl-1.5 py-0.5"><p title={event.summary || 'Google event'} className="text-[10px] text-vow-ink leading-tight line-clamp-2 break-words">{event.summary || 'Google event'}</p>{date && <p className="text-[9px] text-vow-muted mt-0.5">{date.toLocaleTimeString(getIntlLocale(), { hour: '2-digit', minute: '2-digit' })}</p>}</div>; })}{daySessions.length + dayEvents.length > 2 && <p className="pl-1.5 text-[9px] font-medium text-vow-muted">+{daySessions.length + dayEvents.length - 2} more</p>}</div></button>; })}</div>{mode === 'month' && <section className="mt-10"><div className="flex items-baseline justify-between mb-4"><div><h3 className="vow-label">Planned this month</h3><p className="text-xs text-vow-muted mt-1">Goals and calendar events scheduled for {formatMonth(currentDate)}.</p></div><span className="text-xs text-vow-muted">{monthlyItems.length}</span></div>{monthlyItems.length === 0 ? <div className="border border-vow-border p-6 text-center"><p className="text-sm text-vow-muted">No events planned for this month.</p></div> : <div className="border-t border-vow-border">{monthlyItems.slice(0, showAllMonthlyItems ? undefined : 5).map((item) => <div key={item.id} className="border-b border-vow-border py-3 flex items-center gap-4"><div className="w-24 shrink-0"><p className="text-xs text-vow-ink">{formatListDate(item.date)}</p><p className="text-[10px] text-vow-muted mt-0.5">{item.date.toLocaleTimeString(getIntlLocale(), { hour: '2-digit', minute: '2-digit' })}</p></div><div className="min-w-0 flex-1"><p title={item.title} className="text-sm text-vow-ink line-clamp-2 break-words">{item.title}</p><p className="text-[10px] text-vow-muted mt-0.5">{item.kind}</p></div></div>)}{monthlyItems.length > 5 && <button type="button" onClick={() => setShowAllMonthlyItems((value) => !value)} className="w-full py-3 text-xs font-medium text-vow-muted hover:text-vow-ink">{showAllMonthlyItems ? 'Show less' : ('See all ' + monthlyItems.length + ' events')}</button>}</div>}</section>}{(flexibleSessions.length > 0 || unscheduledSessions.length > 0) && <section className="mt-10 space-y-8">
      {flexibleSessions.length > 0 && <div><div className="flex items-baseline justify-between mb-3"><div><h3 className="vow-label">Flexible sessions</h3><p className="text-xs text-vow-muted mt-1">A weekday is chosen, but no clock time is set.</p></div><span className="text-xs text-vow-muted">{flexibleSessions.length}</span></div><div className="border-t border-vow-border">{['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(day => { const dayItems = flexibleSessions.filter(item => item.day_of_week === day); return dayItems.length ? <div key={day} className="border-b border-vow-border py-3"><p className="text-xs font-medium text-vow-ink mb-2">{day}</p>{dayItems.map(item => <div key={item.id} className="py-2 flex items-center gap-3"><div className="min-w-0 flex-1"><p className="text-sm text-vow-ink">{item.title}</p><p className="text-xs text-vow-muted">Flexible · {item.duration_minutes} min</p></div></div>)}</div> : null; })}</div></div>}
      {unscheduledSessions.length > 0 && <div><div className="flex items-baseline justify-between mb-3"><div><h3 className="vow-label">Unscheduled queue</h3><p className="text-xs text-vow-muted mt-1">Ready when you are. No weekday or clock time is assigned.</p></div><span className="text-xs text-vow-muted">{unscheduledSessions.length}</span></div><div className="border-t border-vow-border">{unscheduledSessions.map(item => <div key={item.id} className="border-b border-vow-border py-3 flex items-center gap-3"><div className="min-w-0 flex-1"><p className="text-sm text-vow-ink">{item.title}</p><p className="text-xs text-vow-muted mt-1">{item.duration_minutes} min · Unscheduled</p></div></div>)}</div></div>}
    </section>}<div className="mt-6 text-xs text-vow-muted">Tap any date to select it. VOW will move you to the routine editor and show the exact date you selected.</div></>}
  </div>;
}
