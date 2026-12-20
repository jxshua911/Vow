-- Apply a VOW adaptive replan atomically. Only remaining scheduled/moved
-- sessions are editable; completed and skipped history is immutable.

create or replace function public.vow_apply_goal_replan_internal(
  p_user_id uuid,
  p_goal_id uuid,
  p_expected_plan_version integer,
  p_summary text,
  p_session_updates jsonb,
  p_reservation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_current_version integer;
  v_next_version integer;
  v_input_count integer;
  v_unique_count integer;
  v_eligible_count integer;
  v_updated_count integer;
  v_finalized jsonb;
begin
  if p_user_id is null or p_goal_id is null then
    raise exception 'USER_ID_AND_GOAL_REQUIRED' using errcode = '22023';
  end if;
  if p_summary is null or pg_catalog.length(pg_catalog.btrim(p_summary)) = 0 or pg_catalog.length(p_summary) > 1200 then
    raise exception 'INVALID_REPLAN_SUMMARY' using errcode = '22023';
  end if;
  if p_session_updates is null or pg_catalog.jsonb_typeof(p_session_updates) <> 'array' then
    raise exception 'INVALID_REPLAN_SESSIONS' using errcode = '22023';
  end if;

  v_input_count := pg_catalog.jsonb_array_length(p_session_updates);
  if v_input_count < 1 or v_input_count > 100 then
    raise exception 'INVALID_REPLAN_SESSION_COUNT' using errcode = '22023';
  end if;

  select g.plan_version
    into v_current_version
  from public.goals g
  where g.id = p_goal_id
    and g.user_id = p_user_id
    and g.status in ('active', 'locked')
  for update;

  if not found then
    raise exception 'GOAL_NOT_FOUND_OR_NOT_ACTIVE' using errcode = 'P0002';
  end if;
  v_current_version := coalesce(v_current_version, 0);
  if v_current_version <> p_expected_plan_version then
    raise exception 'PLAN_VERSION_CONFLICT' using errcode = '40001';
  end if;

  perform 1
  from public.sessions s
  where s.goal_id = p_goal_id
    and s.user_id = p_user_id
    and s.status in ('scheduled', 'moved')
  for update;

  select count(*)::integer
    into v_eligible_count
  from public.sessions s
  where s.goal_id = p_goal_id
    and s.user_id = p_user_id
    and s.status in ('scheduled', 'moved');

  if v_input_count <> v_eligible_count then
    raise exception 'REPLAN_SESSION_SET_CHANGED' using errcode = '40001';
  end if;

  select count(distinct u.session_id)::integer
    into v_unique_count
  from pg_catalog.jsonb_to_recordset(p_session_updates)
    as u(session_id uuid, title text, notes text);

  if v_unique_count <> v_input_count then
    raise exception 'DUPLICATE_REPLAN_SESSION' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_session_updates)
      as u(session_id uuid, title text, notes text)
    where u.session_id is null
       or u.title is null
       or pg_catalog.length(pg_catalog.btrim(u.title)) not between 1 and 180
       or u.notes is null
       or pg_catalog.length(pg_catalog.btrim(u.notes)) not between 1 and 5000
  ) then
    raise exception 'INVALID_REPLAN_SESSION_CONTENT' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_session_updates)
      as u(session_id uuid, title text, notes text)
    left join public.sessions s
      on s.id = u.session_id
     and s.goal_id = p_goal_id
     and s.user_id = p_user_id
     and s.status in ('scheduled', 'moved')
    where s.id is null
  ) then
    raise exception 'REPLAN_SESSION_NOT_EDITABLE' using errcode = '22023';
  end if;

  -- Finalize the reserved adaptive-replan entitlement in this transaction.
  -- If any update below fails, the reservation finalization rolls back too.
  if p_reservation_id is not null then
    v_finalized := public.vow_finalize_entitlement_reservation_internal(p_user_id, p_reservation_id);
    if coalesce((v_finalized ->> 'finalized')::boolean, false) is not true then
      raise exception 'REPLAN_ENTITLEMENT_FINALIZE_FAILED' using errcode = 'P0001';
    end if;
  end if;

  v_next_version := v_current_version + 1;

  -- Update the plan-item projection first, while the old session title still
  -- provides a safe mapping for dated sessions to their plan-item projection.
  update public.goal_plan_items item
  set task = u.title,
      purpose = coalesce((pg_catalog.regexp_match(u.notes, E'(?m)^Purpose: (.*)$'))[1], item.purpose),
      target_metric = coalesce((pg_catalog.regexp_match(u.notes, E'(?m)^Target: (.*)$'))[1], item.target_metric),
      plan_version = v_next_version,
      updated_at = pg_catalog.now()
  from public.sessions s
  join pg_catalog.jsonb_to_recordset(p_session_updates)
    as u(session_id uuid, title text, notes text)
    on u.session_id = s.id
  where s.goal_id = p_goal_id
    and s.user_id = p_user_id
    and s.status in ('scheduled', 'moved')
    and s.scheduled_at is not null
    and item.goal_id = p_goal_id
    and item.user_id = p_user_id
    and item.plan_version = greatest(v_current_version, 1)
    and item.status in ('scheduled', 'moved')
    and item.scheduled_at = s.scheduled_at
    and item.day_of_week is not distinct from s.day_of_week
    and item.task = s.title;

  update public.sessions s
  set title = u.title,
      notes = u.notes,
      updated_at = pg_catalog.now()
  from pg_catalog.jsonb_to_recordset(p_session_updates)
    as u(session_id uuid, title text, notes text)
  where s.id = u.session_id
    and s.goal_id = p_goal_id
    and s.user_id = p_user_id
    and s.status in ('scheduled', 'moved');
  get diagnostics v_updated_count = row_count;

  if v_updated_count <> v_input_count then
    raise exception 'REPLAN_SESSION_UPDATE_INCOMPLETE' using errcode = '40001';
  end if;

  insert into public.plan_adjustments (user_id, goal_id, reason, proposed_change, status, applied_at)
  values (p_user_id, p_goal_id, 'adaptive_replan', pg_catalog.btrim(p_summary), 'applied', pg_catalog.now());

  update public.goals g
  set plan_version = v_next_version,
      plan_generated_at = pg_catalog.now(),
      plan_json = coalesce(g.plan_json, '{}'::jsonb) || pg_catalog.jsonb_build_object(
        'latest_replan', pg_catalog.jsonb_build_object(
          'summary', pg_catalog.btrim(p_summary),
          'applied_at', pg_catalog.now(),
          'plan_version', v_next_version,
          'updated_session_count', v_updated_count,
          'session_updates', p_session_updates
        )
      ),
      updated_at = pg_catalog.now()
  where g.id = p_goal_id
    and g.user_id = p_user_id;

  return pg_catalog.jsonb_build_object(
    'plan_version', v_next_version,
    'updated_sessions', v_updated_count,
    'completed_sessions_preserved', true,
    'skipped_sessions_preserved', true
  );
end;
$function$;

revoke all on function public.vow_apply_goal_replan_internal(uuid, uuid, integer, text, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.vow_apply_goal_replan_internal(uuid, uuid, integer, text, jsonb, uuid)
  to service_role;

notify pgrst, 'reload schema';
