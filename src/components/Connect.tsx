import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from './AppShell';
import { INTEGRATIONS, type IntegrationCategory } from '@/lib/integrations/catalog';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { NATIVE_CALENDAR_REDIRECT, getWebCalendarRedirectUri } from '@/lib/nativeAuth';
import { ArrowLeft } from '@/lib/ui-icons';

type ConnectState = Record<string, 'connected' | 'setup'>;

const categories: { id: IntegrationCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'fitness', label: 'Fitness' }, { id: 'health', label: 'Health' },
  { id: 'education', label: 'Education' }, { id: 'productivity', label: 'Productivity' }, { id: 'reading', label: 'Reading' },
  { id: 'mindfulness', label: 'Mindfulness' }, { id: 'faith', label: 'Faith' },
];
const FIRST_VIEW_LIMIT = 6;
const FIRST_VIEW_KEY = 'vow:connect-first-view-complete';
const CONNECTIONS_KEY_PREFIX = 'vow:connections:';
const LEGACY_CONNECTIONS_KEY = 'vow:connections';

export function ConnectPage({ onBack }: { onBack?: () => void }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [category, setCategory] = useState<IntegrationCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const [connected, setConnected] = useState<ConnectState>({});
  const [connecting, setConnecting] = useState<string | null>(null);
  const [googleCalendarConnected, setGoogleCalendarConnected] = useState(false);
  const [googleCalendarNeedsReauth, setGoogleCalendarNeedsReauth] = useState(false);
  const [googleCalendarAvailable, setGoogleCalendarAvailable] = useState(false);
  const [googleCalendarError, setGoogleCalendarError] = useState('');
  const [showAll, setShowAll] = useState(() => localStorage.getItem(FIRST_VIEW_KEY) === 'true');

  useEffect(() => {
    if (!userId) {
      setConnected({});
      setGoogleCalendarConnected(false);
      setGoogleCalendarNeedsReauth(false);
      setGoogleCalendarAvailable(false);
      return;
    }
    try {
      localStorage.removeItem(LEGACY_CONNECTIONS_KEY);
      const stored = localStorage.getItem(CONNECTIONS_KEY_PREFIX + userId);
      setConnected(stored ? (JSON.parse(stored) as ConnectState) : {});
    } catch {
      setConnected({});
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    try {
      localStorage.setItem(CONNECTIONS_KEY_PREFIX + userId, JSON.stringify(connected));
    } catch {
      /* Connection cache is best-effort; server status remains authoritative. */
    }
  }, [userId, connected]);

  const refreshGoogleCalendarStatus = useCallback(async (): Promise<boolean> => {
    if (!session) return false;
    try {
      const { data, error } = await supabase.functions.invoke('google-calendar-auth', { body: { action: 'status' } });
      const available = !error && data?.available === true && data?.configured === true;
      const isConnected = available && Boolean(data?.connected);
      const needsReauth = available && Boolean(data?.needsReauth);
      setGoogleCalendarAvailable(available);
      setGoogleCalendarConnected(isConnected);
      setGoogleCalendarNeedsReauth(needsReauth);
      setConnected((current) => {
        if (isConnected) {
          return current['google-calendar'] === 'connected' ? current : { ...current, 'google-calendar': 'connected' };
        }
        if (!('google-calendar' in current)) return current;
        const next = { ...current };
        delete next['google-calendar'];
        return next;
      });
      if (needsReauth) {
        setGoogleCalendarError('Google Calendar access needs to be reconnected to keep syncing.');
      }
      return isConnected;
    } catch {
      setGoogleCalendarAvailable(false);
      setGoogleCalendarConnected(false);
      setGoogleCalendarNeedsReauth(false);
      return false;
    }
  }, [session]);

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem('vow:google-calendar-oauth-result');
      if (raw) localStorage.removeItem('vow:google-calendar-oauth-result');
    } catch {
      /* Storage may be unavailable; server status remains authoritative. */
    }
    if (!raw) return;
    try {
      const result = JSON.parse(raw) as { success?: boolean; error?: string | null; receivedAt?: number };
      if (typeof result.receivedAt === 'number' && Date.now() - result.receivedAt > 15 * 60 * 1000) return;
      if (!result.success) {
        setConnecting(null);
        setGoogleCalendarError(result.error || 'Google Calendar authorization was not completed.');
        return;
      }
      setConnecting(null);
      void refreshGoogleCalendarStatus().then((active) => {
        if (active) setGoogleCalendarError('');
      });
    } catch {
      setConnecting(null);
      setGoogleCalendarError('Could not read the Google Calendar callback. Please connect again.');
    }
  }, [refreshGoogleCalendarStatus]);

  useEffect(() => {
    if (!session) return;
    void refreshGoogleCalendarStatus();
  }, [session, refreshGoogleCalendarStatus]);

  useEffect(() => {
    const onConnected = () => {
      setConnecting(null);
      void refreshGoogleCalendarStatus().then((active) => {
        if (active) setGoogleCalendarError('');
      });
    };
    const onFailed = (event: Event) => {
      setConnecting(null);
      setGoogleCalendarError((event as CustomEvent<string>).detail || 'Google Calendar connection failed.');
    };
    window.addEventListener('vow:google-calendar-connected', onConnected);
    window.addEventListener('vow:google-calendar-error', onFailed);
    return () => {
      window.removeEventListener('vow:google-calendar-connected', onConnected);
      window.removeEventListener('vow:google-calendar-error', onFailed);
    };
  }, [refreshGoogleCalendarStatus]);

  useEffect(() => {
    if (!session) return;
    let disposed = false;
    let resumeHandle: { remove: () => Promise<void> } | null = null;
    const onResume = () => {
      if (!document.hidden) void refreshGoogleCalendarStatus();
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    if (Capacitor.isNativePlatform()) {
      void App.addListener('resume', onResume)
        .then((handle) => {
          if (disposed) void handle.remove();
          else resumeHandle = handle;
        })
        .catch((error) => console.warn('[VOW] Connect resume listener could not be attached:', error));
    }
    return () => {
      disposed = true;
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
      if (resumeHandle) void resumeHandle.remove();
    };
  }, [session, refreshGoogleCalendarStatus]);

  const integrations = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = INTEGRATIONS.filter((integration) => {
      const categoryMatch = category === 'all' || integration.category === category;
      const queryMatch = !q || `${integration.name} ${integration.description} ${integration.category}`.toLowerCase().includes(q);
      return categoryMatch && queryMatch;
    });
    if (showAll || q || category !== 'all') return filtered;
    const connectedFirst = filtered.filter((item) => item.id === 'google-calendar' ? googleCalendarConnected : connected[item.id] === 'connected');
    const unconnected = filtered.filter((item) => !connectedFirst.includes(item));
    return [...connectedFirst, ...unconnected].slice(0, FIRST_VIEW_LIMIT);
  }, [category, query, showAll, connected, googleCalendarConnected]);

  async function connectIntegration(id: string) {
    if (!session || connecting) return;
    if (id === 'google-calendar') {
      if (!googleCalendarAvailable) return;
      setConnecting(id);
      setGoogleCalendarError('');
      try {
        const redirectUri = Capacitor.isNativePlatform() ? NATIVE_CALENDAR_REDIRECT : getWebCalendarRedirectUri();
        const { data, error: invokeError } = await supabase.functions.invoke('google-calendar-auth', { body: { action: 'start', redirectUri } });
        if (invokeError || !data?.authorizationUrl) throw invokeError || new Error('Google Calendar is not configured yet.');
        if (Capacitor.isNativePlatform()) await Browser.open({ url: data.authorizationUrl }); else window.location.assign(data.authorizationUrl);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Google Calendar connection could not be started.';
        setGoogleCalendarError(message);
      } finally { setConnecting(null); }
      return;
    }
  }

  function revealAll() {
    localStorage.setItem(FIRST_VIEW_KEY, 'true');
    setShowAll(true);
  }

  const isLimited = !showAll && !query.trim() && category === 'all' && integrations.length < INTEGRATIONS.length;

  return <div>
    {onBack && <button onClick={onBack} className="text-sm text-vow-muted hover:text-vow-ink mb-6 flex items-center gap-1 transition-colors"><ArrowLeft className="w-4 h-4" />Back to profile</button>}
    <PageHeader title="Connect" subtitle="Connect the services that can give VOW reliable evidence for your routines and commitments." />
    {googleCalendarError && <p role="alert" className="mb-4 border-l-2 border-vow-ink pl-3 text-xs text-vow-muted">{googleCalendarError}</p>}
    <section className="mb-8 border border-vow-border p-5 md:p-6"><h2 className="text-sm font-medium text-vow-ink mb-1">One place for your evidence</h2><p className="text-sm text-vow-muted leading-relaxed">VOW starts with a small set of immediately useful connections instead of overwhelming you with a catalogue. Connected and first-hand sources are prioritised; broader discovery is available when you want it.</p></section>
    <div className="mb-5"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search connections" aria-label="Search connections" className="w-full border border-vow-border bg-transparent px-4 py-3 text-sm text-vow-ink outline-none focus:border-vow-ink" /></div>
    <div className="flex gap-2 overflow-x-auto pb-2 mb-6 scrollbar-hide">{categories.map((item) => <button key={item.id} onClick={() => setCategory(item.id)} className={`whitespace-nowrap px-3 py-2 text-xs border transition-colors ${category === item.id ? 'border-vow-ink text-vow-ink' : 'border-vow-border text-vow-muted hover:text-vow-ink'}`}>{item.label}</button>)}</div>
    <div className="space-y-2">{integrations.map((integration) => {
      const isConnected = integration.id === 'google-calendar' ? googleCalendarConnected : connected[integration.id] === 'connected';
      const needsReauth = integration.id === 'google-calendar' && !isConnected && googleCalendarNeedsReauth;
      const unavailable = integration.status === 'setup-required' || (integration.id === 'google-calendar' && !googleCalendarAvailable);
      return <div key={integration.id} className="border border-vow-border p-4 md:p-5 flex items-center gap-4">
        <div className="w-11 h-11 border border-vow-border flex items-center justify-center shrink-0 bg-white p-2"><img src={integration.iconUrl} alt="" className="w-full h-full object-contain" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none'; }} /></div>
        <div className="min-w-0 flex-1"><div className="flex items-center gap-2 flex-wrap"><h3 className="text-sm font-medium text-vow-ink">{integration.name}</h3>{isConnected && <span className="text-[10px] text-vow-ink">Connected</span>}{needsReauth && <span className="text-[10px] text-vow-muted">Needs reconnection</span>}{unavailable && !isConnected && <span className="text-[10px] text-vow-muted">Unavailable</span>}</div><p className="text-xs text-vow-muted mt-1 leading-relaxed">{integration.description}</p><p className="text-[10px] text-vow-muted mt-2">Evidence: {integration.evidence.join(' · ')}</p></div>
        <button disabled={isConnected || unavailable || connecting === integration.id} onClick={() => connectIntegration(integration.id)} className={`shrink-0 px-3 py-2 text-xs border transition-colors ${isConnected ? 'border-vow-border text-vow-muted' : unavailable ? 'border-vow-border text-vow-muted opacity-50 cursor-not-allowed' : 'border-vow-ink text-vow-ink hover:bg-vow-border/40 disabled:opacity-50'}`}>{isConnected ? 'Connected' : unavailable ? 'Unavailable' : connecting === integration.id ? 'Connecting…' : needsReauth ? 'Reconnect' : 'Connect'}</button>
      </div>;
    })}</div>
    {isLimited && <div className="mt-6 flex flex-col items-center gap-2 border-t border-vow-border pt-6"><p className="text-xs text-vow-muted">Showing the connections most relevant to a first VOW setup.</p><button onClick={revealAll} className="border border-vow-ink px-4 py-2 text-xs text-vow-ink">Explore all connections</button></div>}
  </div>;
}
