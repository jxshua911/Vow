import { supabase } from './supabase';

export type VerificationSource =
  | 'self_report'
  | 'google_calendar'
  | 'strava'
  | 'health_connect'
  | 'focus_session'
  | 'journal';

export interface GoalEvidence {
  id: string;
  user_id: string;
  goal_id: string;
  milestone_id: string | null;
  source: VerificationSource;
  evidence_type: string;
  evidence: Record<string, unknown>;
  confidence: number;
  observed_at: string;
  created_at: string;
}

export interface SelfReportedProgress {
  title: string;
  details: string;
}

function requireProgressText(value: string, field: string, max: number) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${field} is required.`);
  if (trimmed.length > max) throw new Error(`${field} must be ${max} characters or fewer.`);
  return trimmed;
}

export async function recordGoalEvidence(input: {
  goalId: string;
  milestoneId?: string | null;
  evidenceType: 'activity' | 'reflection';
  title: string;
  details: string;
  observedAt?: string;
}) {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error('Not authenticated');
  const title = requireProgressText(input.title, 'Title', 120);
  const details = requireProgressText(input.details, 'Details', 2000);
  const observedAt = input.observedAt ? new Date(input.observedAt) : new Date();
  if (!Number.isFinite(observedAt.getTime())) throw new Error('Choose a valid date and time.');
  if (observedAt.getTime() > Date.now() + 5 * 60_000) throw new Error('Progress entries cannot be dated in the future.');

  const { data, error } = await supabase
    .from('goal_evidence')
    .insert({
      user_id: user.user.id,
      goal_id: input.goalId,
      milestone_id: input.milestoneId || null,
      source: 'self_report',
      evidence_type: input.evidenceType,
      evidence: { title, details },
      confidence: 0,
      observed_at: observedAt.toISOString(),
    })
    .select()
    .single();

  if (error) throw error;
  return data as GoalEvidence;
}

export async function updateGoalEvidence(input: {
  id: string;
  goalId: string;
  milestoneId?: string | null;
  evidenceType: 'activity' | 'reflection';
  title: string;
  details: string;
  observedAt: string;
}) {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error('Not authenticated');
  const title = requireProgressText(input.title, 'Title', 120);
  const details = requireProgressText(input.details, 'Details', 2000);
  const observedAt = new Date(input.observedAt);
  if (!Number.isFinite(observedAt.getTime())) throw new Error('Choose a valid date and time.');
  if (observedAt.getTime() > Date.now() + 5 * 60_000) throw new Error('Progress entries cannot be dated in the future.');

  const { data, error } = await supabase
    .from('goal_evidence')
    .update({
      milestone_id: input.milestoneId || null,
      evidence_type: input.evidenceType,
      evidence: { title, details },
      observed_at: observedAt.toISOString(),
    })
    .eq('id', input.id)
    .eq('goal_id', input.goalId)
    .eq('user_id', user.user.id)
    .select()
    .single();

  if (error) throw error;
  return data as GoalEvidence;
}

export async function getGoalEvidence(goalId: string) {
  const { data, error } = await supabase
    .from('goal_evidence')
    .select('*')
    .eq('goal_id', goalId)
    .order('observed_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as GoalEvidence[];
}

export async function deleteGoalEvidence(id: string, goalId: string) {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error('Not authenticated');
  const { error } = await supabase.from('goal_evidence')
    .delete().eq('id', id).eq('goal_id', goalId).eq('user_id', user.user.id);
  if (error) throw error;
}

// Kept for integrations that may supply corroborating evidence later. The UI
// deliberately does not translate self-reported entries into a verification badge.
export function calculateVerificationConfidence(evidence: GoalEvidence[]) {
  if (!evidence.length) return { score: 0, level: 'none' as const };

  const strongestBySource = new Map<VerificationSource, GoalEvidence>();
  for (const item of evidence) {
    const existing = strongestBySource.get(item.source);
    if (!existing || item.confidence > existing.confidence) strongestBySource.set(item.source, item);
  }

  const values = [...strongestBySource.values()].map((item) => item.confidence);
  const score = Math.min(1, values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length));
  if (score >= 0.8) return { score, level: 'high' as const };
  if (score >= 0.5) return { score, level: 'medium' as const };
  return { score, level: 'low' as const };
}
