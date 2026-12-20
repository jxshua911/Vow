-- Formalise VOW planning actions as successful saved AI goal plans or
-- substantial AI replans. Manual goal management and coaching chat are free.

ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS original_start_date date,
  ADD COLUMN IF NOT EXISTS original_deadline date,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

UPDATE public.goals
SET original_start_date = COALESCE(original_start_date, start_date),
    original_deadline = COALESCE(original_deadline, deadline),
    completed_at = CASE WHEN status = 'completed' THEN COALESCE(completed_at, updated_at) ELSE completed_at END
WHERE plan_generated_at IS NOT NULL
  AND (original_start_date IS NULL OR original_deadline IS NULL OR (status = 'completed' AND completed_at IS NULL));

CREATE TABLE IF NOT EXISTS public.vow_momentum_reward_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id uuid REFERENCES public.goals(id) ON DELETE SET NULL,
  period_start date NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  criteria jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT vow_momentum_reward_grants_user_period_unique UNIQUE (user_id, period_start),
  CONSTRAINT vow_momentum_reward_grants_goal_unique UNIQUE (goal_id),
  CONSTRAINT vow_momentum_reward_grants_expiry_check CHECK (expires_at > granted_at)
);

ALTER TABLE public.vow_momentum_reward_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vow_momentum_reward_grants FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.vow_capture_goal_plan_baseline()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('active', 'locked', 'paused') AND NEW.plan_generated_at IS NOT NULL THEN
      NEW.original_start_date := COALESCE(NEW.start_date, NEW.plan_generated_at::date);
      NEW.original_deadline := NEW.deadline;
    ELSE
      NEW.original_start_date := NULL;
      NEW.original_deadline := NULL;
    END IF;
    IF NEW.status = 'completed' THEN
      NEW.completed_at := pg_catalog.now();
    END IF;
  ELSE
    -- Once a plan is activated, its original timeline is immutable even when
    -- users later edit the live deadline or other goal dates.
    IF OLD.original_start_date IS NOT NULL THEN
      NEW.original_start_date := OLD.original_start_date;
    ELSIF NEW.status IN ('active', 'locked', 'paused') AND NEW.plan_generated_at IS NOT NULL THEN
      NEW.original_start_date := COALESCE(NEW.start_date, NEW.plan_generated_at::date);
    ELSE
      NEW.original_start_date := NULL;
    END IF;

    IF OLD.original_deadline IS NOT NULL THEN
      NEW.original_deadline := OLD.original_deadline;
    ELSIF NEW.status IN ('active', 'locked', 'paused') AND NEW.plan_generated_at IS NOT NULL THEN
      NEW.original_deadline := NEW.deadline;
    ELSE
      NEW.original_deadline := NULL;
    END IF;

    IF OLD.completed_at IS NOT NULL THEN
      NEW.completed_at := OLD.completed_at;
    ELSIF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
      NEW.completed_at := pg_catalog.now();
    ELSE
      NEW.completed_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.vow_capture_goal_plan_baseline() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS vow_capture_goal_plan_baseline ON public.goals;
CREATE TRIGGER vow_capture_goal_plan_baseline
BEFORE INSERT OR UPDATE OF status, plan_generated_at, start_date, deadline, completed_at
ON public.goals
FOR EACH ROW EXECUTE FUNCTION public.vow_capture_goal_plan_baseline();

CREATE OR REPLACE FUNCTION public.vow_award_momentum_reward()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_planned_days integer;
  v_elapsed_days integer;
  v_period date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
BEGIN
  IF NEW.status <> 'completed' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' THEN RETURN NEW; END IF;
  IF NEW.original_start_date IS NULL OR NEW.original_deadline IS NULL OR NEW.completed_at IS NULL THEN RETURN NEW; END IF;
  IF public.vow_is_premium(NEW.user_id) THEN RETURN NEW; END IF;

  v_planned_days := NEW.original_deadline - NEW.original_start_date;
  v_elapsed_days := NEW.completed_at::date - NEW.original_start_date;

  -- Momentum means finishing a plan of at least 14 days by its halfway point:
  -- the user has completed the goal at least 50% ahead of its original timeline.
  IF v_planned_days < 14 OR v_elapsed_days < 0 OR v_elapsed_days > pg_catalog.floor(v_planned_days::numeric / 2) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.vow_momentum_reward_grants (
    user_id, goal_id, period_start, granted_at, expires_at, criteria
  ) VALUES (
    NEW.user_id,
    NEW.id,
    v_period,
    pg_catalog.now(),
    (v_period + INTERVAL '1 month')::timestamptz,
    pg_catalog.jsonb_build_object(
      'rule', 'completed_by_halfway_point',
      'planned_days', v_planned_days,
      'elapsed_days', v_elapsed_days,
      'days_ahead', v_planned_days - v_elapsed_days
    )
  )
  ON CONFLICT (user_id, period_start) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.vow_award_momentum_reward() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS vow_award_momentum_reward ON public.goals;
CREATE TRIGGER vow_award_momentum_reward
AFTER UPDATE OF status ON public.goals
FOR EACH ROW EXECUTE FUNCTION public.vow_award_momentum_reward();

CREATE OR REPLACE FUNCTION public.vow_consume_entitlement(
  p_feature text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_plan text := 'free';
  v_status text := 'inactive';
  v_used integer := 0;
  v_reserved integer := 0;
  v_bonus integer := 0;
  v_limit integer := NULL;
  v_active_goals integer := 0;
  v_feature text := CASE WHEN p_feature = 'adaptive_replan' THEN 'planning_action' ELSE p_feature END;
  v_period date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
  v_exclude_goal uuid := NULLIF(p_metadata->>'goal_id', '')::uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':' || COALESCE(v_feature, ''), 0));

  SELECT plan, status INTO v_plan, v_status
  FROM public.vow_get_effective_entitlement()
  LIMIT 1;
  IF v_plan IS NULL THEN v_plan := 'free'; v_status := 'inactive'; END IF;

  IF v_feature = 'create_goal' THEN
    SELECT count(*)::integer INTO v_active_goals
    FROM public.goals
    WHERE user_id = v_user_id
      AND status IN ('active', 'locked', 'paused')
      AND (v_exclude_goal IS NULL OR id <> v_exclude_goal);

    IF v_status = 'active' AND v_plan = 'premium' THEN
      RETURN pg_catalog.jsonb_build_object('allowed', true, 'feature', 'create_goal', 'used', v_active_goals, 'limit', NULL);
    END IF;
    IF v_active_goals >= 1 THEN
      RETURN pg_catalog.jsonb_build_object('allowed', false, 'feature', 'create_goal', 'reason', 'active_goal_limit', 'used', v_active_goals, 'limit', 1);
    END IF;
    RETURN pg_catalog.jsonb_build_object('allowed', true, 'feature', 'create_goal', 'used', v_active_goals, 'limit', 1);
  END IF;

  IF v_feature = 'planning_action' THEN
    IF v_status = 'active' AND v_plan = 'premium' THEN
      RETURN pg_catalog.jsonb_build_object('allowed', true, 'feature', 'planning_action', 'used', 0, 'limit', NULL);
    END IF;

    SELECT count(*)::integer INTO v_used
    FROM public.vow_entitlement_usage
    WHERE user_id = v_user_id AND feature IN ('planning_action', 'adaptive_replan') AND period_start = v_period;

    SELECT count(*)::integer INTO v_reserved
    FROM public.vow_entitlement_reservations
    WHERE user_id = v_user_id AND feature IN ('planning_action', 'adaptive_replan')
      AND period_start = v_period AND status = 'reserved' AND expires_at > pg_catalog.now();

    SELECT count(*)::integer INTO v_bonus
    FROM public.vow_momentum_reward_grants
    WHERE user_id = v_user_id AND period_start = v_period AND expires_at > pg_catalog.now();

    v_limit := 3 + v_bonus;
    IF v_used + v_reserved >= v_limit THEN
      RETURN pg_catalog.jsonb_build_object('allowed', false, 'feature', 'planning_action', 'reason', 'usage_limit', 'used', v_used + v_reserved, 'limit', v_limit);
    END IF;
    RETURN pg_catalog.jsonb_build_object('allowed', true, 'feature', 'planning_action', 'used', v_used + v_reserved, 'limit', v_limit);
  END IF;

  IF v_feature IN ('advanced_review', 'deep_analysis', 'full_methodology') THEN
    IF v_status = 'active' AND v_plan = 'premium' THEN
      RETURN pg_catalog.jsonb_build_object('allowed', true, 'feature', v_feature, 'used', 0, 'limit', NULL);
    END IF;
    RETURN pg_catalog.jsonb_build_object('allowed', false, 'feature', v_feature, 'reason', 'premium_required', 'used', 0, 'limit', 0);
  END IF;

  RAISE EXCEPTION 'Unknown entitlement feature: %', p_feature;
END;
$function$;

CREATE OR REPLACE FUNCTION public.vow_reserve_entitlement_internal(
  p_user_id uuid,
  p_feature text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog', 'public'
AS $function$
DECLARE
  uid uuid := p_user_id;
  v_period date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
  v_feature text := CASE WHEN p_feature = 'adaptive_replan' THEN 'planning_action' ELSE p_feature END;
  v_used integer := 0;
  v_reserved integer := 0;
  v_bonus integer := 0;
  v_limit integer := 3;
  v_reservation_id uuid;
  v_expiry timestamptz := pg_catalog.now() + interval '30 minutes';
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'USER_ID_REQUIRED' USING errcode = '22023'; END IF;
  IF p_feature IS NULL OR p_feature NOT IN ('planning_action', 'adaptive_replan') THEN
    RAISE EXCEPTION 'Unknown entitlement feature' USING errcode = '22023';
  END IF;

  IF public.vow_is_premium(uid) THEN
    RETURN pg_catalog.jsonb_build_object('allowed', true, 'plan', 'premium', 'feature', 'planning_action', 'reservation_id', NULL);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(uid::text || ':planning_action:' || v_period::text));

  UPDATE public.vow_entitlement_reservations
  SET status = 'released'
  WHERE user_id = uid AND feature IN ('planning_action', 'adaptive_replan') AND period_start = v_period
    AND status = 'reserved' AND expires_at <= pg_catalog.now();

  SELECT count(*)::integer INTO v_used
  FROM public.vow_entitlement_usage
  WHERE user_id = uid AND feature IN ('planning_action', 'adaptive_replan') AND period_start = v_period;

  SELECT count(*)::integer INTO v_reserved
  FROM public.vow_entitlement_reservations
  WHERE user_id = uid AND feature IN ('planning_action', 'adaptive_replan') AND period_start = v_period
    AND status = 'reserved' AND expires_at > pg_catalog.now();

  SELECT count(*)::integer INTO v_bonus
  FROM public.vow_momentum_reward_grants
  WHERE user_id = uid AND period_start = v_period AND expires_at > pg_catalog.now();

  v_limit := 3 + v_bonus;
  IF v_used + v_reserved >= v_limit THEN
    RETURN pg_catalog.jsonb_build_object('allowed', false, 'feature', 'planning_action', 'reason', 'usage_limit', 'used', v_used + v_reserved, 'limit', v_limit);
  END IF;

  INSERT INTO public.vow_entitlement_reservations (user_id, feature, period_start, status, expires_at, metadata)
  VALUES (
    uid,
    'planning_action',
    v_period,
    'reserved',
    v_expiry,
    COALESCE(p_metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object('requested_feature', p_feature)
  )
  RETURNING id INTO v_reservation_id;

  RETURN pg_catalog.jsonb_build_object(
    'allowed', true,
    'feature', 'planning_action',
    'used', v_used + v_reserved + 1,
    'limit', v_limit,
    'reservation_id', v_reservation_id
  );
END;
$function$;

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

  SELECT v_planning_used + count(*)::integer INTO v_planning_used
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

CREATE OR REPLACE FUNCTION public.vow_guard_goal_entitlement_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result jsonb;
  v_transitioning boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Goal ownership must match the authenticated user';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_transitioning := NEW.status IN ('active', 'locked', 'paused');
  ELSE
    v_transitioning := NEW.status IN ('active', 'locked', 'paused')
      AND OLD.status NOT IN ('active', 'locked', 'paused');
  END IF;

  IF v_transitioning THEN
    v_result := public.vow_consume_entitlement(
      'create_goal',
      pg_catalog.jsonb_build_object('source', TG_OP, 'status', NEW.status, 'goal_id', NEW.id)
    );
    IF COALESCE((v_result->>'allowed')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'VOW_GOAL_ENTITLEMENT_REQUIRED'
        USING DETAIL = COALESCE(v_result->>'reason', 'active_goal_limit');
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.commit_goal_plan_entitlement(
  p_goal_id uuid,
  p_reservation_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  uid uuid := auth.uid();
  v_reservation public.vow_entitlement_reservations%rowtype;
  v_finalized jsonb;
BEGIN
  IF uid IS NULL OR p_goal_id IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF public.vow_is_premium(uid) THEN
    IF p_reservation_id IS NOT NULL THEN
      PERFORM public.vow_release_entitlement_reservation_internal(uid, p_reservation_id);
    END IF;
    RETURN true;
  END IF;

  IF p_reservation_id IS NULL THEN RAISE EXCEPTION 'PLANNING_ACTION_RESERVATION_REQUIRED'; END IF;

  SELECT * INTO v_reservation
  FROM public.vow_entitlement_reservations
  WHERE id = p_reservation_id AND user_id = uid
  FOR UPDATE;

  IF NOT FOUND OR v_reservation.feature <> 'planning_action'
     OR v_reservation.metadata->>'goal_id' IS DISTINCT FROM p_goal_id::text THEN
    RAISE EXCEPTION 'PLANNING_ACTION_RESERVATION_INVALID';
  END IF;

  IF v_reservation.status = 'committed' THEN RETURN true; END IF;
  IF v_reservation.status <> 'reserved' OR v_reservation.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'PLANNING_ACTION_RESERVATION_EXPIRED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.goals
    WHERE id = p_goal_id AND user_id = uid AND status = 'active'
      AND plan_generated_at IS NOT NULL AND plan_json IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'SAVED_GOAL_PLAN_REQUIRED';
  END IF;

  v_finalized := public.vow_finalize_entitlement_reservation_internal(uid, p_reservation_id);
  IF COALESCE((v_finalized->>'finalized')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'PLANNING_ACTION_FINALIZE_FAILED';
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION private.release_goal_plan_entitlement_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR p_reservation_id IS NULL THEN RETURN false; END IF;
  UPDATE public.vow_entitlement_reservations
  SET status = 'released'
  WHERE id = p_reservation_id AND user_id = uid
    AND feature = 'planning_action' AND status = 'reserved';
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION private.commit_goal_plan_entitlement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commit_goal_plan_entitlement(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.release_goal_plan_entitlement_reservation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.release_goal_plan_entitlement_reservation(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.lock_goal_plan_and_commit(
  p_goal_id uuid,
  p_goal jsonb,
  p_milestones jsonb,
  p_plan_items jsonb,
  p_sessions jsonb,
  p_reservation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_goal_id uuid;
BEGIN
  v_goal_id := private.lock_goal_plan_secure(p_goal_id, p_goal, p_milestones, p_plan_items, p_sessions);
  PERFORM private.commit_goal_plan_entitlement(v_goal_id, p_reservation_id);
  RETURN v_goal_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.lock_goal_plan(
  p_goal_id uuid,
  p_goal jsonb,
  p_milestones jsonb,
  p_plan_items jsonb,
  p_sessions jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  RETURN public.lock_goal_plan_and_commit(p_goal_id, p_goal, p_milestones, p_plan_items, p_sessions, NULL);
END;
$function$;

CREATE OR REPLACE FUNCTION public.vow_release_goal_plan_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.release_goal_plan_entitlement_reservation(p_reservation_id);
$function$;

REVOKE ALL ON FUNCTION public.lock_goal_plan_and_commit(uuid, jsonb, jsonb, jsonb, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lock_goal_plan_and_commit(uuid, jsonb, jsonb, jsonb, jsonb, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.lock_goal_plan(uuid, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lock_goal_plan(uuid, jsonb, jsonb, jsonb, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.vow_release_goal_plan_reservation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_release_goal_plan_reservation(uuid) TO authenticated;

-- Replans consume the same planning-action pool as initial plan generation.
CREATE OR REPLACE FUNCTION public.vow_apply_goal_replan_internal(
  p_user_id uuid,
  p_goal_id uuid,
  p_expected_plan_version integer,
  p_summary text,
  p_session_updates jsonb,
  p_reservation_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_current_version integer;
  v_next_version integer;
  v_input_count integer;
  v_unique_count integer;
  v_eligible_count integer;
  v_updated_count integer;
  v_finalized jsonb;
  v_reservation_feature text;
  v_reservation_goal text;
BEGIN
  IF p_user_id IS NULL OR p_goal_id IS NULL THEN RAISE EXCEPTION 'USER_ID_AND_GOAL_REQUIRED' USING errcode = '22023'; END IF;
  IF p_summary IS NULL OR pg_catalog.length(pg_catalog.btrim(p_summary)) = 0 OR pg_catalog.length(p_summary) > 1200 THEN RAISE EXCEPTION 'INVALID_REPLAN_SUMMARY' USING errcode = '22023'; END IF;
  IF p_session_updates IS NULL OR pg_catalog.jsonb_typeof(p_session_updates) <> 'array' THEN RAISE EXCEPTION 'INVALID_REPLAN_SESSIONS' USING errcode = '22023'; END IF;

  v_input_count := pg_catalog.jsonb_array_length(p_session_updates);
  IF v_input_count < 1 OR v_input_count > 100 THEN RAISE EXCEPTION 'INVALID_REPLAN_SESSION_COUNT' USING errcode = '22023'; END IF;

  SELECT g.plan_version INTO v_current_version
  FROM public.goals g
  WHERE g.id = p_goal_id AND g.user_id = p_user_id AND g.status IN ('active', 'locked')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GOAL_NOT_FOUND_OR_NOT_ACTIVE' USING errcode = 'P0002'; END IF;
  v_current_version := COALESCE(v_current_version, 0);
  IF v_current_version <> p_expected_plan_version THEN RAISE EXCEPTION 'PLAN_VERSION_CONFLICT' USING errcode = '40001'; END IF;

  PERFORM 1 FROM public.sessions s
  WHERE s.goal_id = p_goal_id AND s.user_id = p_user_id AND s.status IN ('scheduled', 'moved')
  FOR UPDATE;

  SELECT count(*)::integer INTO v_eligible_count
  FROM public.sessions s
  WHERE s.goal_id = p_goal_id AND s.user_id = p_user_id AND s.status IN ('scheduled', 'moved');
  IF v_input_count <> v_eligible_count THEN RAISE EXCEPTION 'REPLAN_SESSION_SET_CHANGED' USING errcode = '40001'; END IF;

  SELECT count(DISTINCT u.session_id)::integer INTO v_unique_count
  FROM pg_catalog.jsonb_to_recordset(p_session_updates) AS u(session_id uuid, title text, notes text);
  IF v_unique_count <> v_input_count THEN RAISE EXCEPTION 'DUPLICATE_REPLAN_SESSION' USING errcode = '22023'; END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_to_recordset(p_session_updates) AS u(session_id uuid, title text, notes text)
    WHERE u.session_id IS NULL OR u.title IS NULL
      OR pg_catalog.length(pg_catalog.btrim(u.title)) NOT BETWEEN 1 AND 180
      OR u.notes IS NULL OR pg_catalog.length(pg_catalog.btrim(u.notes)) NOT BETWEEN 1 AND 5000
  ) THEN RAISE EXCEPTION 'INVALID_REPLAN_SESSION_CONTENT' USING errcode = '22023'; END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_to_recordset(p_session_updates) AS u(session_id uuid, title text, notes text)
    LEFT JOIN public.sessions s ON s.id = u.session_id AND s.goal_id = p_goal_id
      AND s.user_id = p_user_id AND s.status IN ('scheduled', 'moved')
    WHERE s.id IS NULL
  ) THEN RAISE EXCEPTION 'REPLAN_SESSION_NOT_EDITABLE' USING errcode = '22023'; END IF;

  IF public.vow_is_premium(p_user_id) THEN
    IF p_reservation_id IS NOT NULL THEN
      PERFORM public.vow_release_entitlement_reservation_internal(p_user_id, p_reservation_id);
    END IF;
  ELSE
    IF p_reservation_id IS NULL THEN
      RAISE EXCEPTION 'REPLAN_PLANNING_ACTION_REQUIRED' USING errcode = 'P0001';
    END IF;
    SELECT feature, metadata->>'goal_id' INTO v_reservation_feature, v_reservation_goal
    FROM public.vow_entitlement_reservations
    WHERE id = p_reservation_id AND user_id = p_user_id;
    IF v_reservation_feature <> 'planning_action' OR v_reservation_goal IS DISTINCT FROM p_goal_id::text THEN
      RAISE EXCEPTION 'REPLAN_PLANNING_ACTION_RESERVATION_INVALID' USING errcode = 'P0001';
    END IF;
    v_finalized := public.vow_finalize_entitlement_reservation_internal(p_user_id, p_reservation_id);
    IF COALESCE((v_finalized ->> 'finalized')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'REPLAN_ENTITLEMENT_FINALIZE_FAILED' USING errcode = 'P0001';
    END IF;
  END IF;

  v_next_version := v_current_version + 1;

  UPDATE public.goal_plan_items item
  SET task = u.title,
      purpose = COALESCE((pg_catalog.regexp_match(u.notes, E'(?m)^Purpose: (.*)$'))[1], item.purpose),
      target_metric = COALESCE((pg_catalog.regexp_match(u.notes, E'(?m)^Target: (.*)$'))[1], item.target_metric),
      plan_version = v_next_version,
      updated_at = pg_catalog.now()
  FROM public.sessions s
  JOIN pg_catalog.jsonb_to_recordset(p_session_updates) AS u(session_id uuid, title text, notes text)
    ON u.session_id = s.id
  WHERE s.goal_id = p_goal_id AND s.user_id = p_user_id AND s.status IN ('scheduled', 'moved')
    AND s.scheduled_at IS NOT NULL
    AND item.goal_id = p_goal_id AND item.user_id = p_user_id
    AND item.plan_version = GREATEST(v_current_version, 1)
    AND item.status IN ('scheduled', 'moved')
    AND item.scheduled_at = s.scheduled_at
    AND item.day_of_week IS NOT DISTINCT FROM s.day_of_week
    AND item.task = s.title;

  UPDATE public.sessions s
  SET title = u.title, notes = u.notes, updated_at = pg_catalog.now()
  FROM pg_catalog.jsonb_to_recordset(p_session_updates) AS u(session_id uuid, title text, notes text)
  WHERE s.id = u.session_id AND s.goal_id = p_goal_id AND s.user_id = p_user_id
    AND s.status IN ('scheduled', 'moved');
  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  IF v_updated_count <> v_input_count THEN RAISE EXCEPTION 'REPLAN_SESSION_UPDATE_INCOMPLETE' USING errcode = '40001'; END IF;

  INSERT INTO public.plan_adjustments (user_id, goal_id, reason, proposed_change, status, applied_at)
  VALUES (p_user_id, p_goal_id, 'adaptive_replan', pg_catalog.btrim(p_summary), 'applied', pg_catalog.now());

  UPDATE public.goals g
  SET plan_version = v_next_version,
      plan_generated_at = pg_catalog.now(),
      plan_json = COALESCE(g.plan_json, '{}'::jsonb) || pg_catalog.jsonb_build_object(
        'latest_replan', pg_catalog.jsonb_build_object(
          'summary', pg_catalog.btrim(p_summary),
          'applied_at', pg_catalog.now(),
          'plan_version', v_next_version,
          'updated_session_count', v_updated_count,
          'session_updates', p_session_updates
        )
      ),
      updated_at = pg_catalog.now()
  WHERE g.id = p_goal_id AND g.user_id = p_user_id;

  RETURN pg_catalog.jsonb_build_object(
    'plan_version', v_next_version,
    'updated_sessions', v_updated_count,
    'completed_sessions_preserved', true,
    'skipped_sessions_preserved', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.vow_apply_goal_replan_internal(uuid, uuid, integer, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vow_apply_goal_replan_internal(uuid, uuid, integer, text, jsonb, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
