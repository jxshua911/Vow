-- Require the authenticated goal-plan transaction wrapper for every transition
-- into an active/locked/paused slot. This prevents direct REST updates from
-- bypassing planning-action reservation and commit.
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
    IF pg_catalog.current_setting('vow.goal_plan_save_id', true) IS DISTINCT FROM NEW.id::text THEN
      RAISE EXCEPTION 'VOW_GOAL_PLAN_SAVE_REQUIRED';
    END IF;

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

-- One reservation may only activate/save one goal plan. A retry after a
-- successful commit must reload the saved goal, not reuse the same credit.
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

  IF v_reservation.status = 'committed' THEN
    RAISE EXCEPTION 'PLANNING_ACTION_RESERVATION_ALREADY_USED';
  END IF;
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

CREATE OR REPLACE FUNCTION private.lock_goal_plan_and_commit_secure(
  p_goal_id uuid,
  p_goal jsonb,
  p_milestones jsonb,
  p_plan_items jsonb,
  p_sessions jsonb,
  p_reservation_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  uid uuid := auth.uid();
  v_goal_id uuid;
  v_previous_save_id text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_goal_id IS NULL THEN RAISE EXCEPTION 'INVALID_GOAL'; END IF;

  v_previous_save_id := NULLIF(pg_catalog.current_setting('vow.goal_plan_save_id', true), '');
  PERFORM pg_catalog.set_config('vow.goal_plan_save_id', p_goal_id::text, true);

  v_goal_id := private.lock_goal_plan_secure(p_goal_id, p_goal, p_milestones, p_plan_items, p_sessions);
  PERFORM private.commit_goal_plan_entitlement(v_goal_id, p_reservation_id);

  PERFORM pg_catalog.set_config('vow.goal_plan_save_id', COALESCE(v_previous_save_id, ''), true);
  RETURN v_goal_id;
END;
$function$;

-- The secure wrapper is now the only authenticated route to the private plan
-- writer. The writer and commit helper cannot be called independently.
REVOKE ALL ON FUNCTION private.lock_goal_plan_secure(uuid, jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.lock_goal_plan_secure(uuid, jsonb, jsonb, jsonb, jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.commit_goal_plan_entitlement(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.lock_goal_plan_and_commit_secure(uuid, jsonb, jsonb, jsonb, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.lock_goal_plan_and_commit_secure(uuid, jsonb, jsonb, jsonb, jsonb, uuid) TO authenticated;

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
BEGIN
  RETURN private.lock_goal_plan_and_commit_secure(
    p_goal_id, p_goal, p_milestones, p_plan_items, p_sessions, p_reservation_id
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
