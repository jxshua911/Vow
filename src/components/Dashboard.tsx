import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Goal, Session } from '@/types/database';
import { FREE_PLANNING_ACTION_LIMIT, getEntitlementSnapshot, type EntitlementSnapshot } from '@/lib/entitlements';
import { formatTime, formatRelative, dayName } from '@/lib/dates';
import { getIntlLocale } from '@/lib/i18n';
import { isFlexibleUpcomingSession, isSessionInCurrentPlanWeek } from '@/lib/dashboardSessions';
import { PageHeader } from './AppShell';
import { calculateRavenSnapshot, type RavenSnapshot } from '@/lib/raven';
import { startOfWeek, toDateString } from '@/lib/dates';
import type { View } from './AppShell';


interface DashboardProps { onNavigate: (view: View) => void; }

export function Dashboard({ onNavigate }: DashboardProps) {
  const { session, displayName } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [entitlement, setEntitlement] = useState<EntitlementSnapshot | null>(null);
  const [progressSnapshot, setProgressSnapshot] = useState<RavenSnapshot | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    const currentWeekStart = toDateString(startOfWeek());
    const [goalsRes, sessionsRes, previousSnapshotRes] = await Promise.all([
      supabase.from('goals').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }),
      supabase.from('sessions').select('*').eq('user_id', session.user.id).order('scheduled_at', { ascending: true }),
      supabase.from('raven_weekly_snapshots').select('snapshot').eq('user_id', session.user.id).lt('week_start', currentWeekStart).order('week_start', { ascending: false }).limit(1).maybeSingle(),
    ]);
    const allGoals = (goalsRes.data || []) as Goal[];
    const allSessions = (sessionsRes.data || []) as Session[];
    setGoals(allGoals);
    setSessions(allSessions);
    setProgressSnapshot(calculateRavenSnapshot(allSessions, previousSnapshotRes.data?.snapshot as RavenSnapshot | null));
    setLoading(false);
  }, [session]);

  useEffect(() => {
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('vow:refresh', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('vow:refresh', refresh);
    };
  }, [load]);
  useEffect(() => {
    let active = true;
    const refresh = () => { void getEntitlementSnapshot().then((snapshot) => { if (active) setEntitlement(snapshot); }); };
    refresh();
    const onEntitlementChange = (event: Event) => {
      const detail = (event as CustomEvent<EntitlementSnapshot | null>).detail;
      if (detail) setEntitlement(detail); else refresh();
    };
    window.addEventListener('vow:entitlement-changed', onEntitlementChange);
    window.addEventListener('focus', refresh);
    window.addEventListener('vow:refresh', refresh);
    return () => { active = false; window.removeEventListener('vow:entitlement-changed', onEntitlementChange); window.removeEventListener('focus', refresh); window.removeEventListener('vow:refresh', refresh); };
  }, []);
  const activeGoals = goals.filter((g) => g.status === 'active' || g.status === 'locked' || g.status === 'paused');
  // Date-less sessions are supported by VOW's flexible scheduling modes. Count
  // them against the active goal's current plan week instead of silently
  // displaying 0/0 for a valid weekly commitment.
  const thisWeekSessions = sessions.filter((s) => isSessionInCurrentPlanWeek(s, goals));
  const completedThisWeek = thisWeekSessions.filter((s) => s.status === 'completed');
  const completionPct = thisWeekSessions.length > 0 ? Math.round((completedThisWeek.length / thisWeekSessions.length) * 100) : 0;
  const completedSessions = sessions.filter((s) => s.status === 'completed').length;
  const now = new Date();
  const planningLimit = entitlement?.planning_limit ?? FREE_PLANNING_ACTION_LIMIT;
  const timedUpcoming = sessions.filter((s) => Boolean(s.scheduled_at) && new Date(s.scheduled_at as string) >= now && s.status === 'scheduled');
  const flexibleUpcoming = sessions.filter((s) => isFlexibleUpcomingSession(s as Session & { day_of_week?: string | null }, goals));
  const allUpcoming = [...timedUpcoming, ...flexibleUpcoming];
  const upcoming = allUpcoming.slice(0, 5);
  if (loading) return <div><PageHeader title={`Welcome back, ${displayName}`} /><div className="text-vow-muted text-sm">Loading...</div></div>;

  return <div data-vow-tour="dashboard" className={`min-w-0 max-w-full overflow-x-clip ${activeGoals.length || upcoming.length ? 'vow-dashboard-populated' : 'vow-dashboard-empty'}`}>

    <PageHeader title={`Welcome back, ${displayName}`} subtitle={`${dayName(new Date().toISOString())} — ${new Date().toLocaleDateString(getIntlLocale(), { month: 'long', day: 'numeric' })}`} />
    <div className="grid min-w-0 grid-cols-2 md:grid-cols-4 gap-px bg-vow-border mb-4 md:mb-5 border border-vow-border [&>*]:min-w-0"><StatCell label="Active goals" value={activeGoals.length} /><StatCell label="Sessions this week" value={`${completedThisWeek.length}/${thisWeekSessions.length}`} subtitle={`${completionPct}% completed`} /><StatCell label="Sessions completed" value={completedSessions} subtitle="All time" /><StatCell label="Upcoming sessions" value={allUpcoming.length} subtitle="Scheduled" /></div>
    {progressSnapshot && progressSnapshot.total_sessions > 0 && <section className="border border-vow-border p-4 md:p-5 mb-5" aria-label="Raven progress snapshot">
      <div className="flex items-start justify-between gap-4">
        <div><p className="vow-label mb-1">Raven progress</p><p className="vow-heading text-3xl text-vow-ink">{progressSnapshot.score}<span className="text-sm text-vow-muted font-normal"> / 100</span></p><p className="text-xs text-vow-muted mt-1">{progressSnapshot.trend === 'new' ? 'Building your baseline' : progressSnapshot.trend === 'up' ? 'Consistency improving' : progressSnapshot.trend === 'down' ? 'Consistency needs a closer look' : 'Consistency holding steady'}</p></div>
        <div className="text-right"><p className="vow-label mb-1">Current streak</p><p className="vow-heading text-2xl text-vow-ink">{progressSnapshot.current_streak}<span className="text-xs text-vow-muted font-normal"> days</span></p><p className="text-xs text-vow-muted mt-1">Best {progressSnapshot.best_streak} days</p></div>
      </div>
      <div className="h-1 bg-vow-border mt-4"><div className="h-full bg-vow-ink" style={{ width: `${progressSnapshot.score}%` }} /></div>
      {progressSnapshot.signals.slice(0, 2).map((signal) => <p key={signal} className="text-xs text-vow-muted mt-3">{signal}</p>)}
      <button type="button" onClick={() => onNavigate('progress')} className="text-xs text-vow-ink font-medium border-b border-vow-ink pb-0.5 mt-4">View progress</button>
    </section>}
    {entitlement?.plan !== 'premium' && <div className="grid grid-cols-2 gap-2.5 mb-4"><div className="border border-vow-border rounded-xl p-3"><p className="text-xs text-vow-muted mb-1">Planning actions</p><p className="text-lg font-medium text-vow-ink">{entitlement?.planning_used ?? 0}/{planningLimit}</p>{(entitlement?.planning_reserved ?? 0) > 0 && <p className="text-[11px] text-vow-muted mt-1">{entitlement?.planning_reserved} plan{entitlement?.planning_reserved === 1 ? '' : 's'} pending</p>}{entitlement?.momentum_reward_granted && <p className="text-[11px] text-vow-muted mt-1">Momentum Reward · +1 action this month</p>}<div className="h-1 bg-vow-surface mt-2 overflow-hidden"><div className="h-full bg-vow-ink" style={{ width: `${Math.min(100, Math.round(((entitlement?.planning_used ?? 0) / planningLimit) * 100))}%` }} /></div></div><div className="border border-vow-border rounded-xl p-3"><p className="text-xs text-vow-muted mb-1">Weekly review</p><p className="text-lg font-medium text-vow-ink">{entitlement?.advanced_reviews_used ?? 0}/{entitlement?.advanced_reviews_limit ?? 1}</p></div></div>}
    <div data-vow-tour="dashboard-progress" className="grid min-w-0 md:grid-cols-2 gap-4 md:gap-8">
      <div>
        <h2 className="vow-label mb-2.5">Upcoming sessions</h2>
        {upcoming.length === 0 ? <div className="border border-vow-border p-5 md:p-7 text-center"><div className="w-7 h-7 mx-auto mb-3 border border-vow-border rounded-full" /><p className="text-vow-muted text-sm mb-3">No sessions scheduled.</p><button onClick={() => onNavigate('goals')} className="text-vow-ink text-sm font-medium border-b border-vow-ink pb-0.5 hover:opacity-70 transition-opacity">Schedule sessions</button></div> : <div className="space-y-px border border-vow-border">{upcoming.map((s) => { const goal = goals.find((g) => g.id === s.goal_id); const day = (s as Session & { day_of_week?: string | null }).day_of_week; return <div key={s.id} className="bg-vow-bg px-3.5 py-2.5 flex items-center gap-2.5"><div className="w-2 h-2 rounded-full border border-vow-muted flex-shrink-0" /><div className="flex-1 min-w-0"><div className="text-sm text-vow-ink whitespace-normal break-words [overflow-wrap:anywhere] leading-snug" data-i18n-ignore>{s.title}</div><div className="text-xs text-vow-muted mt-1 break-words" data-i18n-ignore>{goal?.title || ''}</div></div><div className="text-right flex-shrink-0 max-w-[7.5rem]"><div className="text-xs text-vow-ink font-medium whitespace-normal break-words">{s.scheduled_at ? formatRelative(s.scheduled_at) : `${day || 'Flexible schedule'} · No fixed time`}</div>{s.scheduled_at && <div className="text-xs text-vow-muted whitespace-normal break-words">{formatTime(s.scheduled_at)}</div>}</div></div>; })}</div>}
      </div>
      <div>
        <h2 className="vow-label mb-4">Active goals</h2>
        {activeGoals.length === 0 ? <div className="border border-vow-border p-8 text-center"><p className="text-vow-muted text-sm">No active goals yet.</p></div> : <div className="space-y-px border border-vow-border">{activeGoals.map((g) => { const goalSessions = sessions.filter((s) => s.goal_id === g.id); const completed = goalSessions.filter((s) => s.status === 'completed').length; const total = goalSessions.length; const pct = total > 0 ? Math.round((completed / total) * 100) : 0; return <button key={g.id} onClick={() => onNavigate('goals')} className="w-full text-left bg-vow-bg px-3.5 py-2.5 hover:opacity-70 transition-opacity"><div className="flex min-w-0 items-start justify-between gap-2 mb-2"><div className="text-sm text-vow-ink min-w-0 flex-1 [overflow-wrap:anywhere]" data-i18n-ignore>{g.outcome}</div><div className="text-xs text-vow-muted flex-shrink-0">{pct}%</div></div><div className="h-px bg-vow-border relative"><div className="absolute inset-y-0 left-0 bg-vow-ink transition-all duration-500" style={{ width: `${pct}%`, height: '1px' }} /></div><div className="text-xs text-vow-muted mt-1.5 [overflow-wrap:anywhere]">{g.weekly_commitment_target} sessions/week — {completed}/{total} all-time</div></button>; })}</div>}
      </div>
    </div>
  </div>;
}

function StatCell({ label, value, subtitle }: { label: string; value: string | number; subtitle?: string }) { return <div className="bg-vow-bg min-w-0 px-3 sm:px-4 py-4 sm:py-5 overflow-hidden"><div className="text-3xl vow-heading text-vow-ink break-words">{value}</div><div className="vow-label mt-1.5 break-words">{label}</div>{subtitle && <div className="text-xs text-vow-muted mt-0.5">{subtitle}</div>}</div>; }
