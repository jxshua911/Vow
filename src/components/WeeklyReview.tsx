import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Session, Goal, UserSettings, Review, ProposedCommitment } from '@/types/database';
import { weekRange, toDateString, formatDate, startOfWeek, endOfWeek, addDays } from '@/lib/dates';
import { detectPatterns } from '@/lib/patterns';
import { buildCoachingText, biggestWin, biggestSetback } from '@/lib/coaching';
import { PageHeader } from './AppShell';
import { ArrowRight } from '@/lib/ui-icons';
import { syncUpcomingSessionNotifications } from '@/lib/notifications';
import { getEntitlementSnapshot, refreshEntitlementSnapshot, type EntitlementResult } from '@/lib/entitlements';
import { UpgradePrompt } from './UpgradePrompt';
import { calculateRavenSnapshot, getRavenAwards, type RavenAward, type RavenSnapshot } from '@/lib/raven';

export function ReviewPage() {
  const { session } = useAuth();
  const [review, setReview] = useState<Review | null>(null);
  const [existingReview, setExistingReview] = useState<Review | null>(null);
  const [pastReviews, setPastReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewEntitlement, setReviewEntitlement] = useState<EntitlementResult | null>(null);
  const generationInProgress = useRef(false);

  const { start, end } = useMemo(() => weekRange(), []);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {

      const weekStart = toDateString(start);
      const { data: existing, error: existingError } = await supabase
        .from('reviews')
        .select('*')
        .eq('user_id', session.user.id)
        .eq('week_start', weekStart)
        .maybeSingle();
      if (existingError) throw existingError;

      const { data: past, error: pastError } = await supabase
        .from('reviews')
        .select('*')
        .eq('user_id', session.user.id)
        .order('week_start', { ascending: false })
        .limit(10);
      if (pastError) throw pastError;

      setExistingReview(existing as Review | null);
      setReview(existing as Review | null);
      setPastReviews((past || []) as Review[]);
      setActionError(null);
    } catch (error) {
      console.error('Review loading failed:', error);
      setActionError("We couldn't load your review. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [session, start]);

  useEffect(() => {
    void load();
    const refresh = () => { void load(); void refreshEntitlementSnapshot(); };
    window.addEventListener('vow:refresh', refresh);
    return () => window.removeEventListener('vow:refresh', refresh);
  }, [load]);

  async function generateReview() {
    if (!session || generationInProgress.current) return;
    generationInProgress.current = true;
    setGenerating(true);
    setActionError(null);
    setReviewEntitlement(null);
    let planningReservationId: string | null = null;

    try {
      {
        const entitlement = await getEntitlementSnapshot();
        if (
          !existingReview &&
          entitlement &&
          entitlement.plan !== 'premium' &&
          entitlement.advanced_reviews_used >= (entitlement.advanced_reviews_limit ?? 1)
        ) {
          setReviewEntitlement({
            allowed: false,
            reason: 'usage_limit',
            feature: 'advanced_review',
            used: entitlement.advanced_reviews_used,
            limit: entitlement.advanced_reviews_limit ?? 1,
          });
          return;
        }
      }

      const weekStart = toDateString(start);
      const weekEnd = toDateString(end);

      const [sessionsRes, goalsRes, settingsRes, previousRavenRes, ravenAwardsRes] = await Promise.all([
        supabase.from('sessions').select('*').eq('user_id', session.user.id).order('scheduled_at', { ascending: true }),
        supabase.from('goals').select('*').eq('user_id', session.user.id).in('status', ['active', 'locked', 'completed', 'abandoned']),
        supabase.from('user_settings').select('*').eq('user_id', session.user.id).maybeSingle(),
        supabase.from('raven_weekly_snapshots').select('snapshot').eq('user_id', session.user.id).lt('week_start', weekStart).order('week_start', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('raven_awards').select('*').eq('user_id', session.user.id),
      ]);
      const moveHistoryRes = await supabase
        .from('vow_session_moves')
        .select('moved_at')
        .eq('user_id', session.user.id)
        .gte('moved_at', start.toISOString())
        .lte('moved_at', end.toISOString());

      const queryError = sessionsRes.error || goalsRes.error || settingsRes.error || previousRavenRes.error || ravenAwardsRes.error;
      if (queryError) throw queryError;
      if (moveHistoryRes.error) throw moveHistoryRes.error;

      const allSessions = (sessionsRes.data || []) as Session[];
      const goals = (goalsRes.data || []) as Goal[];
      const settings = (settingsRes.data || null) as UserSettings | null;

      const weekSessions = allSessions.filter((s) => {
        if (!s.scheduled_at) return false;
        const d = new Date(s.scheduled_at);
        return d >= start && d <= end;
      });

      const committed = weekSessions.length;
      const completed = weekSessions.filter((s) => s.status === 'completed').length;
      const missed = weekSessions.filter((s) => s.status === 'skipped').length;
      const moved = (moveHistoryRes.data || []).length;
      const completionPct = committed > 0 ? Math.round((completed / committed) * 100) : 0;

      const patterns = detectPatterns(allSessions);
      const win = biggestWin(weekSessions);
      const setback = biggestSetback(weekSessions);

      const primaryGoal = goals.find((g) => g.status === 'active') || goals[0];
      const whyItMatters = primaryGoal?.why_it_matters || null;
      const previousRavenSnapshot = previousRavenRes.data?.snapshot as RavenSnapshot | null;
      const ravenSnapshot = calculateRavenSnapshot(allSessions, previousRavenSnapshot);
      const storedRavenAwards = ((ravenAwardsRes.data || []) as Array<RavenAward & { award_key?: string }>)
        .map((award) => ({ ...award, key: award.award_key || award.key }));
      const earnedRavenAwards = getRavenAwards(ravenSnapshot, storedRavenAwards);
      const ravenWeek = ravenSnapshot.recent_weeks.find((week) => week.week_start === weekStart);
      const ravenSummary = ravenWeek ? [
        `VOW progress signal: ${ravenSnapshot.score}/100 (${ravenSnapshot.trend === 'new' ? 'new baseline' : ravenSnapshot.trend === 'up' ? 'improving' : ravenSnapshot.trend === 'down' ? 'needs attention' : 'holding steady'}).`,
        `Consistency: ${ravenWeek.completed} of ${ravenWeek.committed} observed sessions completed; current streak ${ravenSnapshot.current_streak} days.`,
        ...ravenSnapshot.signals.slice(0, 3),
      ].join('\n') : 'Raven progress signal: no completed or due sessions have been recorded for this week yet.';
      const baseCoachingText = weekSessions.length === 0 ? "" : buildCoachingText(weekSessions, patterns, settings, whyItMatters);
      const coachingText = weekSessions.length === 0 ? "" : [baseCoachingText, ravenSummary].filter(Boolean).join('\n\n');

      const recommendations = patterns.map((p) => ({
        title: p.description,
        description: p.proposed_adjustment,
        category: p.type === 'overload' ? 'load' as const : p.type === 'milestone_calibration' ? 'milestone' as const : 'schedule' as const,
      }));

      const activeGoals = goals.filter((g) => g.status === 'active' || g.status === 'locked');
      const proposedCommitments: ProposedCommitment[] = activeGoals.map((g) => {
        const goalSessions = allSessions.filter((s) => s.goal_id === g.id);
        const goalCompleted = goalSessions.filter((s) => s.status === 'completed').length;
        const goalTotal = goalSessions.length;
        const goalPct = goalTotal > 0 ? goalCompleted / goalTotal : 1;
        let proposed = g.weekly_commitment_target;
        let notes = '';
        if (goalPct < 0.5 && goalTotal >= 3) {
          proposed = Math.max(1, Math.floor(g.weekly_commitment_target * 0.7));
          notes = `Reduced from ${g.weekly_commitment_target} based on recent completion rate. The plan may be too ambitious right now.`;
        } else if (goalPct >= 0.8) {
          notes = `You are hitting this consistently. Consider maintaining or slightly increasing.`;
        }
        return { goal_id: g.id, goal_title: g.outcome, sessions_per_week: proposed, notes };
      });

      const reviewData = {
        user_id: session.user.id,
        week_start: weekStart,
        week_end: weekEnd,
        completion_pct: completionPct,
        committed_count: committed,
        completed_count: completed,
        missed_count: missed,
        moved_count: moved,
        biggest_win: win,
        biggest_setback: setback,
        patterns: patterns as unknown as Record<string, unknown>[],
        recommendations: recommendations as unknown as Record<string, unknown>[],
        coaching_text: coachingText,
        // Regenerating coaching for a confirmed review must not silently alter the
        // commitments already recorded and scheduled for the coming week.
        proposed_commitments: (existingReview?.status === 'confirmed'
          ? existingReview.proposed_commitments
          : proposedCommitments) as unknown as Record<string, unknown>[],
        status: existingReview?.status || 'draft',
        confirmed_at: existingReview?.confirmed_at ?? null,
      };

      let savedReview;
      if (existingReview) {
        const { data, error } = await supabase.from('reviews').update(reviewData).eq('id', existingReview.id).select().maybeSingle();
        if (error) throw error;
        savedReview = data;
      } else {
        const { data, error } = await supabase.from('reviews').insert(reviewData).select().maybeSingle();
        if (error) throw error;
        savedReview = data;
      }
      if (!savedReview) throw new Error('Review save returned no row.');
      if (ravenWeek && ravenWeek.committed > 0) {
        const { error: ravenSnapshotError } = await supabase.from('raven_weekly_snapshots').upsert({
          user_id: session.user.id,
          week_start: ravenWeek.week_start,
          week_end: ravenWeek.week_end,
          score: ravenSnapshot.score,
          completion_pct: ravenWeek.completion_pct,
          snapshot: ravenSnapshot,
        }, { onConflict: 'user_id,week_start' });
        if (ravenSnapshotError) {
          console.warn('[VOW] Raven weekly snapshot could not be saved from Weekly Review:', ravenSnapshotError.message);
          setActionError('Your weekly review was saved, but VOW could not refresh the progress summary. Try refreshing this review.');
        }
      }
      if (earnedRavenAwards.length > 0) {
        const { error: ravenAwardError } = await supabase.from('raven_awards').upsert(
          earnedRavenAwards.map((award) => ({
            user_id: session.user.id,
            award_key: award.key,
            title: award.title,
            description: award.description,
            earned_at: award.earned_at,
          })),
          { onConflict: 'user_id,award_key', ignoreDuplicates: true },
        );
        if (ravenAwardError) {
          console.warn('[VOW] Raven awards could not be saved from Weekly Review:', ravenAwardError.message);
          setActionError('Your weekly review was saved, but VOW could not refresh the progress awards. Try refreshing this review.');
        }
      }
      if (planningReservationId) {
        const { error: finalizeError } = await supabase.rpc('vow_finalize_entitlement_reservation', {
          p_reservation_id: planningReservationId,
        });
        if (finalizeError) throw finalizeError;
        planningReservationId = null;
      }
      if (!existingReview) {
        const { error: usageError } = await supabase.rpc('vow_record_ai_usage', {
          p_mode: 'review',
          p_outcome: 'success',
          p_latency_ms: null,
          p_error_code: null,
        });
        if (usageError) console.warn('[VOW] Review usage could not be recorded:', usageError.message);
      }
      await refreshEntitlementSnapshot();
      setReview(savedReview as Review);
      setExistingReview(savedReview as Review);
    } catch (err) {
      if (planningReservationId) {
        try {
          await supabase.rpc('vow_release_entitlement_reservation', { p_reservation_id: planningReservationId });
        } catch (releaseError) {
          console.warn('[VOW] Review planning reservation could not be released:', releaseError);
        }
      }
      console.error('Review generation failed:', err);
      const failure = err && typeof err === 'object' ? err as { message?: unknown; code?: unknown } : null;
      const message = typeof failure?.message === 'string' ? failure.message : '';
      if (message.includes('VOW_PREMIUM_ADVANCED_REVIEW_REQUIRED')) {
        const entitlement = await getEntitlementSnapshot();
        setReviewEntitlement({
          allowed: false,
          reason: 'usage_limit',
          feature: 'advanced_review',
          used: entitlement?.advanced_reviews_used ?? 1,
          limit: entitlement?.advanced_reviews_limit ?? 1,
        });
      } else if (/network|fetch|connection/i.test(message)) {
        setActionError("VOW couldn't connect while saving your review. Check your connection and try again.");
      } else {
        const code = typeof failure?.code === 'string' ? ` (${failure.code})` : '';
        setActionError(message
          ? `VOW couldn't save your review${code}: ${message}`
          : "VOW couldn't save your review. Please try again.");
      }
    } finally {
      generationInProgress.current = false;
      setGenerating(false);
    }
  }

  async function confirmReview() {
    if (!review || !session) return;
    setConfirming(true);
    setActionError(null);

    try {
      const nextWeekStart = toDateString(addDays(startOfWeek(), 7));
      const nextWeekEnd = toDateString(addDays(endOfWeek(), 7));

      const commitments = review.proposed_commitments as unknown as ProposedCommitment[];
      if (commitments.length > 0) {
        const { error } = await supabase.from('commitment_log').upsert(commitments.map((commitment) => ({
          user_id: session.user.id,
          week_start: nextWeekStart,
          week_end: nextWeekEnd,
          goal_id: commitment.goal_id,
          committed_sessions: commitment.sessions_per_week,
          completed_sessions: 0,
          skipped_sessions: 0,
          moved_sessions: 0,
          snapshot: { notes: commitment.notes, goal_title: commitment.goal_title },
        })), { onConflict: 'user_id,goal_id,week_start', ignoreDuplicates: true });
        if (error) throw error;
      }

      const scheduledSessions: Array<Pick<Session, 'goal_id' | 'user_id' | 'title' | 'scheduled_at' | 'duration_minutes' | 'status'>> = [];
      for (const commitment of commitments) {
        for (let i = 0; i < commitment.sessions_per_week; i++) {
          const sessionDate = addDays(new Date(`${nextWeekStart}T00:00:00`), i + 1);
          sessionDate.setHours(9, 0, 0, 0);
          scheduledSessions.push({
            goal_id: commitment.goal_id,
            user_id: session.user.id,
            title: commitment.goal_title,
            scheduled_at: sessionDate.toISOString(),
            duration_minutes: 45,
            status: 'scheduled',
          });
        }
      }
      if (scheduledSessions.length > 0) {
        const goalIds = [...new Set(scheduledSessions.map((item) => item.goal_id))];
        const scheduledAt = [...new Set(scheduledSessions.map((item) => item.scheduled_at))];
        const { data: existingSessions, error: existingSessionsError } = await supabase
          .from('sessions')
          .select('goal_id,title,scheduled_at')
          .eq('user_id', session.user.id)
          .in('goal_id', goalIds)
          .in('scheduled_at', scheduledAt);
        if (existingSessionsError) throw existingSessionsError;
        const existingKeys = new Set((existingSessions || []).map((item) => `${item.goal_id}|${item.title}|${item.scheduled_at}`));
        const missingSessions = scheduledSessions.filter((item) => !existingKeys.has(`${item.goal_id}|${item.title}|${item.scheduled_at}`));
        if (missingSessions.length > 0) {
          const { error } = await supabase.from('sessions').insert(missingSessions);
          if (error) throw error;
        }
      }

      const { error: confirmError } = await supabase
        .from('reviews')
        .update({ status: 'confirmed', confirmed_at: new Date().toISOString() })
        .eq('id', review.id)
        .select()
        .single();
      if (confirmError) throw confirmError;

      const { data: upcomingSessions, error: upcomingSessionError } = await supabase
        .from('sessions')
        .select('*')
        .eq('user_id', session.user.id)
        .eq('status', 'scheduled')
        .gte('scheduled_at', new Date().toISOString())
        .order('scheduled_at', { ascending: true });
      if (upcomingSessionError) throw upcomingSessionError;
      await syncUpcomingSessionNotifications((upcomingSessions || []) as Session[]);

      await load();
    } catch (err) {
      console.error('Confirm failed:', err);
      setActionError("We couldn't confirm next week's commitments. Please try again.");
    } finally {
      setConfirming(false);
    }
  }

  if (loading) return <div data-vow-tour="weekly-review"><PageHeader title="Weekly Review" /><div className="text-vow-muted text-sm">Loading...</div></div>;
  if (review && review.status === 'confirmed') return <ConfirmedReviewView review={review} pastReviews={pastReviews} onRegenerate={generateReview} generating={generating} actionError={actionError} />;

  if (!review && !existingReview) {
    return (
      <div data-vow-tour="weekly-review">
        <PageHeader title="Weekly Review" subtitle={`${formatDate(toDateString(start))} — ${formatDate(toDateString(end))}`} />
        <div className="border-t border-vow-border pt-12 text-center">
          <p className="vow-heading text-2xl text-vow-ink mb-3">No review generated yet</p>
          <p className="text-vow-muted text-sm mb-8 max-w-md mx-auto leading-relaxed">Generate your weekly accountability review. It uses your scheduled and completed sessions and goal progress to give you evidence-based feedback and suggest next week's commitments. Private journal entries are not included.</p>
          {reviewEntitlement && <div className="mb-6 text-left"><UpgradePrompt result={reviewEntitlement} title="Your free weekly review has been used" compact /></div>}
          <button onClick={generateReview} disabled={generating} className="vow-btn-primary">{generating ? 'Analyzing your week...' : 'Generate weekly review'}</button>
          {actionError && <p className="text-sm text-vow-ink leading-relaxed mt-6 border-l-2 border-vow-ink pl-3 max-w-md mx-auto">{actionError}</p>}
        </div>
        {pastReviews.length > 1 && <PastReviewsList reviews={pastReviews.slice(1)} />}
      </div>
    );
  }

  return (
    <div data-vow-tour="weekly-review">
      <PageHeader title="Weekly Review" subtitle={`${formatDate(toDateString(start))} — ${formatDate(toDateString(end))}`} />
      <ReviewContent review={review!} />
      <div className="border-t border-vow-border pt-8 mt-10">
        <h3 className="vow-label mb-4">Confirm next week's commitments</h3>
        {reviewEntitlement && <div className="mb-6"><UpgradePrompt result={reviewEntitlement} title="Your free weekly review has been used" compact /></div>}
        {actionError && <p className="text-sm text-vow-ink leading-relaxed border-l-2 border-vow-ink pl-3 mb-4">{actionError}</p>}
        <div className="space-y-px border border-vow-border mb-6">
          {(review!.proposed_commitments as unknown as ProposedCommitment[]).map((c, i) => (
            <div key={i} className="bg-vow-bg px-4 py-3 flex items-center justify-between">
              <div className="min-w-0 flex-1"><div className="text-sm text-vow-ink truncate" data-i18n-ignore>{c.goal_title}</div>{c.notes && <div className="text-xs text-vow-muted mt-0.5" data-i18n-ignore>{c.notes}</div>}</div>
              <div className="text-sm text-vow-ink font-medium flex-shrink-0 ml-3">{c.sessions_per_week}x/week</div>
            </div>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <button onClick={generateReview} disabled={generating} className="vow-btn-ghost">{generating ? 'Analyzing your week...' : 'Regenerate'}</button>
          <button onClick={confirmReview} disabled={confirming} className="vow-btn-primary flex-1">{confirming ? 'Finalizing review…' : 'Finalize Review'}</button>
        </div>
      </div>
    </div>
  );
}

function ReviewContent({ review }: { review: Review }) {
  const commitments = (review.proposed_commitments || []) as unknown as ProposedCommitment[];
  return (
    <div className="space-y-10">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-vow-border border border-vow-border"><MetricCell label="Sessions planned" value={review.committed_count} /><MetricCell label="Sessions completed" value={review.completed_count} /><MetricCell label="Sessions missed" value={review.missed_count} /><MetricCell label="Sessions rescheduled" value={review.moved_count} /></div><p className="text-xs text-vow-muted mt-2">These numbers count individual sessions during this week, not goals. “Rescheduled” means a session was moved to a different time.</p>
      {review.committed_count > 0 ? <div className="flex items-center gap-8"><div className="relative w-20 h-20 flex-shrink-0"><svg className="w-20 h-20 -rotate-90" viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="#E2E2DF" strokeWidth="2" /><circle cx="50" cy="50" r="44" fill="none" stroke="#111111" strokeWidth="2" strokeLinecap="square" strokeDasharray={`${(review.completion_pct / 100) * 276.46} 276.46`} className="transition-all duration-1000" /></svg><div className="absolute inset-0 flex items-center justify-center"><span className="text-lg vow-heading text-vow-ink">{Math.round(review.completion_pct)}%</span></div></div><div><p className="vow-label mb-1">Completion rate</p><p className="text-sm text-vow-ink">You completed {review.completed_count} of {review.committed_count} sessions.</p></div></div> : <div className="bg-vow-surface/45 border border-vow-border p-5"><p className="vow-label mb-2">First week</p><p className="text-sm text-vow-ink">No sessions were scheduled during this week. Once you add a plan and complete some sessions, VOW will use that activity to make future reviews more useful.</p></div>}
      <div className="grid md:grid-cols-2 gap-px bg-vow-border border border-vow-border">{review.biggest_win && <div className="bg-vow-bg p-5"><p className="vow-label mb-2">Biggest win</p><p className="text-sm text-vow-ink">{review.biggest_win}</p></div>}{review.biggest_setback && <div className="bg-vow-bg p-5"><p className="vow-label mb-2">Biggest setback</p><p className="text-sm text-vow-ink">{review.biggest_setback}</p></div>}</div>
      {review.coaching_text?.trim() && !review.coaching_text.startsWith("No sessions were completed this week.") && <div className="border-t border-vow-border pt-8"><p className="vow-label mb-4">Your coach</p><div className="text-sm text-vow-ink whitespace-pre-wrap leading-relaxed">{review.coaching_text}</div></div>}
      {commitments.length > 0 && <div className="border-t border-vow-border pt-8"><p className="vow-label mb-4">Proposed next week</p><div className="space-y-px border border-vow-border">{commitments.map((c, i) => <div key={i} className="bg-vow-bg px-4 py-3 flex items-center justify-between"><div className="min-w-0 flex-1"><div className="text-sm text-vow-ink truncate" data-i18n-ignore>{c.goal_title}</div>{c.notes && <div className="text-xs text-vow-muted mt-0.5" data-i18n-ignore>{c.notes}</div>}</div><div className="text-sm text-vow-ink font-medium flex-shrink-0 ml-3">{c.sessions_per_week}x/week</div></div>)}</div></div>}
    </div>
  );
}

function ConfirmedReviewView({ review, pastReviews, onRegenerate, generating, actionError }: { review: Review; pastReviews: Review[]; onRegenerate: () => void; generating: boolean; actionError: string | null }) {
  return <div data-vow-tour="weekly-review"><PageHeader title="Weekly Review" subtitle={`${formatDate(review.week_start)} — ${formatDate(review.week_end)}`} /><div className="border-l-2 border-vow-success pl-4 mb-10"><p className="text-sm text-vow-ink font-medium">Next week is planned</p><p className="text-xs text-vow-muted mt-0.5">Your intended sessions were saved and scheduled. You can still adjust your plan if circumstances change.</p></div><ReviewContent review={review} /><div className="border-t border-vow-border pt-6 mt-8"><p className="text-xs text-vow-muted mb-4">Want another look before changing anything else?</p>{actionError && <p className="text-sm text-vow-ink leading-relaxed border-l-2 border-vow-ink pl-3 mb-4" role="alert">{actionError}</p>}<button onClick={onRegenerate} disabled={generating} className="vow-btn-ghost">{generating ? 'Analyzing your week...' : 'Regenerate review'}</button></div>{pastReviews.length > 1 && <PastReviewsList reviews={pastReviews.slice(1)} />}</div>;
}

function PastReviewsList({ reviews }: { reviews: Review[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  if (reviews.length === 0) return null;
  return <div className="border-t border-vow-border pt-8 mt-10"><h3 className="vow-label mb-4">Past reviews</h3><div className="border-t border-vow-border">{reviews.map((r) => <div key={r.id} className="border-b border-vow-border"><button onClick={() => setExpanded(expanded === r.id ? null : r.id)} className="w-full flex items-center justify-between py-4 text-left hover:opacity-70 transition-opacity"><div><div className="text-sm text-vow-ink">{formatDate(r.week_start)} — {formatDate(r.week_end)}</div><div className="text-xs text-vow-muted mt-0.5">{r.completed_count}/{r.committed_count} sessions — {Math.round(r.completion_pct)}% — {r.status}</div></div><ArrowRight className={`w-4 h-4 text-vow-muted transition-transform ${expanded === r.id ? 'rotate-90' : ''}`} /></button>{expanded === r.id && <div className="pb-8"><ReviewContent review={r} /></div>}</div>)}</div></div>;
}

function MetricCell({ label, value }: { label: string; value: number }) {
  return <div className="bg-vow-bg px-4 py-5 text-center"><div className="text-2xl vow-heading text-vow-ink">{value}</div><div className="vow-label mt-1.5">{label}</div></div>;
}
