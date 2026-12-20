-- Report committed planning actions separately from in-flight reservations.
-- Reservations reduce availability but are not charged until a plan is saved.
CREATE OR REPLACE FUNCTION public.vow_get_entitlement_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_plan text := 'free';
  v_status text := 'inactive';
  v_active_goals integer := 0;
  v_planning_used integer := 0;
  v_planning_reserved integer := 0;
  v_bonus integer := 0;
  v_review_used integer := 0;
  v_period date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
  v_reward_expiry timestamptz := NULL;
BEGIN
  IF v_user_id IS NULL THEN RETURN NULL; END IF;

  SELECT plan, status INTO v_plan, v_status
  FROM public.vow_get_effective_entitlement()
  LIMIT 1;

  SELECT count(*)::integer INTO v_active_goals
  FROM public.goals
  WHERE user_id = v_user_id AND status IN ('active', 'locked', 'paused');

  SELECT count(*)::integer INTO v_planning_used
  FROM public.vow_entitlement_usage
  WHERE user_id = v_user_id AND feature IN ('planning_action', 'adaptive_replan') AND period_start = v_period;

  SELECT count(*)::integer INTO v_planning_reserved
  FROM public.vow_entitlement_reservations
  WHERE user_id = v_user_id AND feature IN ('planning_action', 'adaptive_replan')
    AND period_start = v_period AND status = 'reserved' AND expires_at > pg_catalog.now();

  SELECT count(*)::integer, max(expires_at) INTO v_bonus, v_reward_expiry
  FROM public.vow_momentum_reward_grants
  WHERE user_id = v_user_id AND period_start = v_period AND expires_at > pg_catalog.now();

  SELECT count(*)::integer INTO v_review_used
  FROM public.reviews
  WHERE user_id = v_user_id AND created_at >= pg_catalog.date_trunc('month', pg_catalog.now());

  RETURN pg_catalog.jsonb_build_object(
    'plan', CASE WHEN v_status = 'active' AND v_plan = 'premium' THEN 'premium' ELSE 'free' END,
    'active_goals', v_active_goals,
    'active_goal_limit', CASE WHEN v_status = 'active' AND v_plan = 'premium' THEN NULL ELSE 1 END,
    'planning_used', v_planning_used,
    'planning_reserved', v_planning_reserved,
    'planning_limit', CASE WHEN v_status = 'active' AND v_plan = 'premium' THEN NULL ELSE 3 + v_bonus END,
    'momentum_reward_granted', v_bonus > 0,
    'momentum_reward_expires_at', v_reward_expiry,
    'adaptive_replans_used', 0,
    'adaptive_replans_limit', CASE WHEN v_status = 'active' AND v_plan = 'premium' THEN NULL ELSE 0 END,
    'advanced_reviews_used', v_review_used,
    'advanced_reviews_limit', CASE WHEN v_status = 'active' AND v_plan = 'premium' THEN NULL ELSE 1 END,
    'period_start', v_period
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
