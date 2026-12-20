import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { checkContentSafety } from '@/lib/contentSafety';
import { getEntitlementSnapshot, type EntitlementResult } from '@/lib/entitlements';
import { UpgradePrompt } from './UpgradePrompt';
import type { Goal, Session } from '@/types/database';

function readAIText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const value = data as Record<string, unknown>;
  if (typeof value.text === 'string') return value.text.trim();
  if (typeof value.output_text === 'string') return value.output_text.trim();
  if (typeof value.response === 'string') return value.response.trim();
  return '';
}

const quickPrompts = [
  'What should I do next?',
  'I missed a session. What should I change next?',
  'Make this week more realistic.',
];

export function GoalAI({ goal, onApplied }: { goal?: Goal | null; onApplied?: () => void }) {
  const { session } = useAuth();
  const [message, setMessage] = useState('');
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [upgrade, setUpgrade] = useState<EntitlementResult | null>(null);
  const [replanConfirmation, setReplanConfirmation] = useState(false);

  async function ask(prompt = message) {
    const question = prompt.trim();
    if (!question || loading) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('VOW AI needs an internet connection to consult on your plan. Your saved goals remain available offline.');
      return;
    }
    setMessage(question);
    setLoading(true);
    setError('');
    setAnswer('');
    setUpgrade(null);
    try {
      if (!session) throw new Error('Please sign in to use VOW AI.');
      const safety = await checkContentSafety(question);
      if (safety.status !== 'safe') {
        setError(safety.message || 'Please reword that so the intended activity is clear.');
        if ((safety.status === 'suspended' || safety.status === 'banned') && session) {
          const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
          if (signOutError) console.warn('[VOW] Could not clear the local session after a moderation suspension:', signOutError);
        }
        return;
      }
      let upcoming: Session[] = [];
      const start = new Date();
      const end = new Date(Date.now() + 42 * 24 * 60 * 60 * 1000);
      const { data: sessionData } = await supabase.from('sessions').select('*').eq('user_id', session.user.id).gte('scheduled_at', start.toISOString()).lte('scheduled_at', end.toISOString()).order('scheduled_at', { ascending: true });
      upcoming = (sessionData || []) as Session[];
      const context = goal
        ? { title: goal.title, outcome: goal.outcome, status: goal.status, deadline: goal.deadline, weekly_commitment_target: goal.weekly_commitment_target, why_it_matters: goal.why_it_matters, saved_plan: goal.plan_json, plan_version: goal.plan_version }
        : { title: 'General planning', outcome: 'No single goal selected' };
      let references: Array<{ url: string; title: string | null; resource_type: string }> = [];
      if (goal) {
        const { data } = await supabase.from('goal_resources').select('url,title,resource_type').eq('goal_id', goal.id).order('created_at', { ascending: true });
        references = (data || []) as Array<{ url: string; title: string | null; resource_type: string }>;
      }
      const calendar = upcoming.map((item) => ({ title: item.title, scheduled_at: item.scheduled_at, duration_minutes: item.duration_minutes, status: item.status }));
      const { data, error: invokeError } = await supabase.functions.invoke('vow-goal-ai', {
        body: {
          goal: context,
          message: question,
          scope: 'general-life-planning',
          calendar,
          references,
          instruction: 'You are VOW AI, a rigorous planning and accountability assistant. VOW\'s core promise is: Most apps help you track what you\'re doing. VOW helps you figure out what to do next. Always prioritise the user\'s next concrete action and explain why it is the right next step. Give useful, goal-specific reasoning, not motivational filler. Do not say “define what better looks like”, “stay consistent”, “break it into smaller steps”, or similar generic coaching phrases unless you immediately replace them with concrete actions, numbers, checkpoints, or decision rules tied to this exact goal. If the goal is measurable, identify the metric and a credible baseline/target. If it is skill-based, specify practice structure and progression. If it is a project, specify deliverables, dependencies and milestones. If it is a study goal, specify topics, workload and assessment. If it is a fitness goal, specify training variables and recovery considerations without pretending certainty. Use the supplied VOW calendar to find conflicts and realistic weekly capacity. Use attached goal references as evidence of the user\'s intended outcome; inspect public links when relevant. Use web research when current, specialised, empirical, or time-sensitive information would materially improve the answer, and cite or name the important sources/findings rather than pretending research was done. When circumstances change, recommend concrete plan changes. Do not claim that anything has been saved or applied unless the user confirms an explicit replan. If critical information is missing, ask only the minimum necessary question; otherwise make a reasonable assumption and state it. Challenge unrealistic or contradictory goals instead of blindly encouraging them. Return a practical plan with: target, success metric, assumptions/baseline, milestone sequence, weekly workload, concrete actions/sessions, progression, checkpoints, risks and fallback rules. Be concise, specific and age-appropriate.',
        },
      });
      const responseError =
        data && typeof data === 'object' && 'error' in data
          ? (data as Record<string, unknown>)
          : null;
      const responseEntitlement =
        responseError?.entitlement && typeof responseError.entitlement === 'object'
          ? (responseError.entitlement as EntitlementResult)
          : null;
      if (responseEntitlement && responseEntitlement.allowed === false) {
        setUpgrade(responseEntitlement);
        return;
      }
      if (invokeError) throw new Error('VOW AI could not complete that request.');
      if (responseError && typeof responseError.error === 'string')
        throw new Error('VOW AI is temporarily unavailable.');
      const text = readAIText(data);
      if (!text) throw new Error('VOW AI did not return a usable response.');
      setAnswer(text);
    } catch (err) {
      setAnswer('');
      setError(err instanceof Error ? err.message : 'VOW AI is temporarily unavailable. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function runReplan() {
    if (!goal || !session || loading) return;
    setLoading(true);
    setError('');
    setUpgrade(null);
    try {
      const snapshot = await getEntitlementSnapshot();
      if (snapshot && snapshot.plan !== 'premium' && snapshot.planning_used + (snapshot.planning_reserved ?? 0) >= (snapshot.planning_limit ?? 3)) {
        setUpgrade({ allowed: false, reason: 'usage_limit', feature: 'planning_action', used: snapshot.planning_used + (snapshot.planning_reserved ?? 0), limit: snapshot.planning_limit ?? 3 });
        return;
      }
      const { data, error: invokeError } = await supabase.functions.invoke('vow-goal-ai', {
        body: {
          mode: 'goal-replan',
          goal_id: goal.id,
          goal: { title: goal.title, outcome: goal.outcome },
          message: 'Replan the remaining sessions around my current progress. Preserve completed and skipped work, and make the next steps specific and achievable.',
        },
      });
      const responseError = data && typeof data === 'object' && 'error' in data
        ? data as Record<string, unknown>
        : null;
      const responseEntitlement = responseError?.entitlement && typeof responseError.entitlement === 'object'
        ? responseError.entitlement as EntitlementResult
        : null;
      if (responseEntitlement && responseEntitlement.allowed === false) {
        setUpgrade(responseEntitlement);
        return;
      }
      if (invokeError) {
        const context = (invokeError as { context?: unknown }).context;
        if (context instanceof Response) {
          const payload = await context.clone().json().catch(() => null);
          const entitlement = payload?.entitlement && typeof payload.entitlement === 'object'
            ? payload.entitlement as EntitlementResult
            : null;
          if (entitlement?.allowed === false) { setUpgrade(entitlement); return; }
          throw new Error(typeof payload?.error === 'string' ? payload.error : 'VOW could not apply the revised plan.');
        }
        throw new Error(typeof responseError?.error === 'string' ? responseError.error : 'VOW could not apply the revised plan.');
      }
      if (responseError && typeof responseError.error === 'string') throw new Error(responseError.error);
      if (!data || typeof data !== 'object' || !('replanned' in data) || data.replanned !== true) {
        throw new Error('VOW did not confirm that the revised plan was saved. Your existing plan has been kept.');
      }
      const result = data as { summary?: string; updated_sessions?: number };
      let calendarWarning = '';
      const { data: linkedSessions, error: linkedSessionsError } = await supabase
        .from('sessions')
        .select('id,title,notes,scheduled_at,duration_minutes,external_event_id,status')
        .eq('goal_id', goal.id)
        .eq('user_id', session.user.id)
        .in('status', ['scheduled', 'moved'])
        .not('external_event_id', 'is', null)
        .order('scheduled_at', { ascending: true });
      if (linkedSessionsError) {
        calendarWarning = ' Your VOW plan was saved, but linked calendar events could not be checked. Refresh your calendar to verify them.';
      } else {
        for (const item of linkedSessions || []) {
          if (!item.external_event_id || !item.scheduled_at) continue;
          const lines = String(item.notes || '').split('\n');
          const task = lines.find((line) => line.startsWith('Task: '))?.slice(6) || item.title;
          const purpose = lines.find((line) => line.startsWith('Purpose: '))?.slice(9);
          const target = lines.find((line) => line.startsWith('Target: '))?.slice(8);
          const steps = lines.filter((line) => /^Step \d+: /.test(line)).map((line) => line.replace(/^Step \d+: /, ''));
          const start = new Date(item.scheduled_at);
          const end = new Date(start.getTime() + Math.max(5, item.duration_minutes || 60) * 60_000);
          const description = [
            `Goal: ${goal.title}`,
            `Session: ${task}`,
            purpose ? `Purpose: ${purpose}` : null,
            target ? `Finish condition: ${target}` : null,
            steps.length ? `\nWhat to do:\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : null,
          ].filter(Boolean).join('\n');
          const { error: calendarError } = await supabase.functions.invoke('google-calendar-events', {
            body: {
              action: 'update',
              eventId: item.external_event_id,
              event: {
                summary: `VOW · ${task}`,
                description,
                start: { dateTime: start.toISOString() },
                end: { dateTime: end.toISOString() },
              },
            },
          });
          if (calendarError) calendarWarning = ' Your VOW plan was saved, but at least one Google Calendar event could not be refreshed. Reconnect or sync Google Calendar again.';
        }
      }
      window.dispatchEvent(new Event('vow:refresh'));
      setAnswer(`${result.summary || 'Your remaining sessions have been revised.'}\n\nUpdated ${Number(result.updated_sessions || 0)} remaining sessions. Completed and skipped sessions were preserved.${calendarWarning}`);
      setReplanConfirmation(false);
      onApplied?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'VOW could not safely replan the remaining sessions. Your existing plan was kept.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mt-4 min-w-0">
      <div className="mb-4">
        <p className="text-xs uppercase tracking-wide text-vow-muted">VOW AI</p>
        <h2 className="vow-heading text-lg text-vow-ink mt-1">Most apps help you track what you’re doing. VOW helps you figure out what to do next.</h2>
        <p className="text-xs text-vow-muted mt-2">Your goal, your calendar and relevant evidence — turned into the next concrete move. If your circumstances change, VOW can rethink the plan with you.</p>
      </div>
      {upgrade && <div className="mb-4"><UpgradePrompt result={upgrade} title="You’ve reached the free planning limit" /></div>}
      {goal && (goal.status === 'active' || goal.status === 'locked') && <div className="mb-4 border border-vow-border p-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><p className="text-sm text-vow-ink">Replan the remaining work</p><p className="mt-1 text-xs text-vow-muted">VOW can revise upcoming session steps while keeping completed and skipped work intact.</p></div>
          <button type="button" onClick={() => setReplanConfirmation(true)} disabled={loading} className="vow-btn-soft shrink-0">Replan remaining sessions</button>
        </div>
      </div>}
      <div className="flex flex-wrap gap-2 mb-4">
        {quickPrompts.map((prompt) => (
          <button key={prompt} type="button" onClick={() => ask(prompt)} disabled={loading} className="text-xs px-3 py-1.5 border border-vow-border text-vow-muted hover:text-vow-ink hover:border-vow-ink transition-colors disabled:opacity-50">
            {prompt}
          </button>
        ))}
      </div>
      {answer && <div className="border-l-2 border-vow-ink pl-4 mb-4 text-sm leading-relaxed whitespace-pre-wrap text-vow-ink">{answer}</div>}
      {error && <p className="text-xs text-vow-muted mb-3">{error}</p>}
      {replanConfirmation && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"><section className="w-full max-w-md border border-vow-border bg-vow-bg p-6" role="dialog" aria-modal="true" aria-labelledby="replan-confirm-title"><h3 id="replan-confirm-title" className="vow-heading mb-2 text-lg text-vow-ink">Replan the remaining sessions?</h3><p className="mb-5 text-sm leading-relaxed text-vow-muted">VOW will revise only sessions that are still scheduled or moved. Completed and skipped sessions will stay untouched. Existing dates, days and durations will remain the same; you can reschedule timing separately.</p><div className="flex gap-3"><button type="button" onClick={() => setReplanConfirmation(false)} disabled={loading} className="vow-btn-ghost">Cancel</button><button type="button" onClick={() => void runReplan()} disabled={loading} className="vow-btn-primary flex-1">{loading ? 'Replanning…' : 'Confirm and replan'}</button></div></section></div>}
      <div className="flex flex-col sm:flex-row gap-2">
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') ask(); }} rows={2} placeholder="e.g. I have football on Saturday — what should I do next?" className="flex-1 border border-vow-border bg-transparent px-3 py-2 text-sm text-vow-ink outline-none resize-none" />
        <button onClick={() => ask()} disabled={loading || !message.trim()} className="min-h-11 border border-vow-ink px-4 text-xs text-vow-ink disabled:opacity-50">{loading ? 'Thinking…' : 'Ask VOW'}</button>
      </div>
    </section>
  );
}
