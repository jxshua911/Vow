import { supabase } from '@/lib/supabase';

const ENTITLEMENT_CACHE_KEY = 'vow:last-known-entitlement:';
function cacheKey() {
  if (typeof window === 'undefined') return ENTITLEMENT_CACHE_KEY + 'current';
  try {
    const authKey = Object.keys(window.localStorage).find((key) => key.startsWith('sb-') && key.endsWith('-auth-token'));
    const session = authKey ? JSON.parse(window.localStorage.getItem(authKey) || 'null') : null;
    const userId = session?.user?.id;
    return ENTITLEMENT_CACHE_KEY + (typeof userId === 'string' ? userId : 'current');
  } catch { return ENTITLEMENT_CACHE_KEY + 'current'; }
}
function readCachedEntitlement(): EntitlementSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = JSON.parse(window.localStorage.getItem(cacheKey()) || 'null') as EntitlementSnapshot | null;
    return value && (value.plan === 'free' || value.plan === 'premium') ? value : null;
  } catch { return null; }
}
function rememberEntitlement(snapshot: EntitlementSnapshot | null) {
  if (typeof window === 'undefined' || !snapshot) return;
  try { window.localStorage.setItem(cacheKey(), JSON.stringify(snapshot)); } catch { /* Storage may be unavailable. */ }
}

export const FREE_PLANNING_ACTION_LIMIT = 3;

export type EntitlementFeature =
  | 'create_goal'
  | 'planning_action'
  | 'adaptive_replan'
  | 'advanced_review'
  | 'deep_analysis'
  | 'full_methodology';

export type EntitlementSnapshot = {
  plan: 'free' | 'premium';
  active_goals: number;
  active_goal_limit: number | null;
  planning_used: number;
  planning_reserved: number;
  planning_limit: number | null;
  momentum_reward_granted: boolean;
  momentum_reward_expires_at: string | null;
  adaptive_replans_used: number;
  adaptive_replans_limit: number | null;
  advanced_reviews_used: number;
  advanced_reviews_limit: number | null;
  period_start: string;
};

export type EntitlementResult = {
  allowed: boolean;
  reason?: string;
  feature?: string;
  used?: number;
  limit?: number;
};

export async function getEntitlementSnapshot(): Promise<EntitlementSnapshot | null> {
  const { data, error } = await supabase.rpc('vow_get_entitlement_snapshot');
  if (error) {
    console.warn('[VOW] Entitlement refresh failed; using the last verified snapshot when available:', error.message);
    // This cached value is for continuity of the interface only. All protected
    // actions remain server-authorized by vow_consume_entitlement.
    return readCachedEntitlement();
  }
  const snapshot = data as EntitlementSnapshot | null;
  if (snapshot && (snapshot.plan === 'free' || snapshot.plan === 'premium')) rememberEntitlement(snapshot);
  return snapshot;
}

export async function refreshEntitlementSnapshot(): Promise<EntitlementSnapshot | null> {
  const snapshot = await getEntitlementSnapshot();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vow:entitlement-changed', { detail: snapshot }));
  }
  return snapshot;
}

export function subscribeToEntitlementChanges(
  userId: string,
  onChange: (snapshot: EntitlementSnapshot | null) => void,
) {
  const channel = supabase
    .channel(`vow-entitlement-${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'vow_subscription_records',
        filter: `user_id=eq.${userId}`,
      },
      () => {
        void refreshEntitlementSnapshot().then(onChange);
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export async function consumeEntitlement(feature: EntitlementFeature, metadata: Record<string, unknown> = {}): Promise<EntitlementResult> {
  const { data, error } = await supabase.rpc('vow_consume_entitlement', {
    p_feature: feature,
    p_metadata: metadata,
  });
  if (error) throw new Error(error.message || 'Could not verify VOW entitlement.');
  return data as EntitlementResult;
}

export function entitlementMessage(result: EntitlementResult): string {
  if (result.reason === 'active_goal_limit') return 'You already have an active goal. Premium unlocks unlimited active goals.';
  if (result.feature === 'planning_action' || result.reason === 'usage_limit' && result.feature === 'planning_action' || result.feature === 'adaptive_replan') return 'You have used all your planning actions for this month. Premium gives you more planning capacity.';
  if (result.feature === 'adaptive_replan' || result.reason === 'usage_limit' && result.feature === 'adaptive_replan') return 'You have used your free adaptive replan this month. Premium keeps VOW adapting your plan when life changes.';
  if (result.feature === 'advanced_review' || result.reason === 'usage_limit' && result.feature === 'advanced_review') return 'You have used your free weekly review this month. Premium unlocks ongoing weekly analysis.';
  if (result.reason === 'premium_required') return 'This is part of VOW.';
  return 'Unlock the full VOW planning experience with Premium.';
}
