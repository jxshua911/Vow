-- Ensure the permanent account-purge path also removes any remaining
-- device registrations, including records left by older deletion flows.
CREATE OR REPLACE FUNCTION public.delete_user_account_data(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'USER_REQUIRED';
  END IF;

  DELETE FROM public.commitment_log WHERE user_id = p_user_id;
  DELETE FROM public.goal_clarification_answers WHERE user_id = p_user_id;
  DELETE FROM public.goal_dependencies WHERE user_id = p_user_id;
  DELETE FROM public.goal_evidence WHERE user_id = p_user_id;
  DELETE FROM public.goal_milestones WHERE user_id = p_user_id;
  DELETE FROM public.goal_plan_items WHERE user_id = p_user_id;
  DELETE FROM public.goal_reminders WHERE user_id = p_user_id;
  DELETE FROM public.goal_resources WHERE user_id = p_user_id;
  DELETE FROM public.plan_adjustments WHERE user_id = p_user_id;
  DELETE FROM public.reminder_preferences WHERE user_id = p_user_id;
  DELETE FROM public.reviews WHERE user_id = p_user_id;
  DELETE FROM public.sessions WHERE user_id = p_user_id;
  DELETE FROM public.journal_insights WHERE user_id = p_user_id;
  DELETE FROM public.journal_entries WHERE user_id = p_user_id;
  DELETE FROM public.moderation_appeals WHERE user_id = p_user_id;
  DELETE FROM public.moderation_events WHERE user_id = p_user_id;
  DELETE FROM public.moderation_ip_bans WHERE user_id = p_user_id;
  DELETE FROM public.offline_operations WHERE user_id = p_user_id;
  DELETE FROM public.raven_awards WHERE user_id = p_user_id;
  DELETE FROM public.raven_weekly_snapshots WHERE user_id = p_user_id;
  DELETE FROM public.google_calendar_connections WHERE user_id = p_user_id;
  DELETE FROM public.integration_connections WHERE user_id = p_user_id;
  DELETE FROM public.strava_connections WHERE user_id = p_user_id;
  DELETE FROM public.strava_oauth_states WHERE user_id = p_user_id;
  DELETE FROM public.vow_push_devices WHERE user_id = p_user_id;
  DELETE FROM public.user_entitlements WHERE user_id = p_user_id;
  DELETE FROM public.vow_user_entitlements WHERE user_id = p_user_id;
  DELETE FROM public.vow_ai_request_leases WHERE user_id = p_user_id;
  DELETE FROM public.vow_ai_usage_events WHERE user_id = p_user_id;
  DELETE FROM public.vow_ai_usage WHERE user_id = p_user_id;
  DELETE FROM public.vow_app_events WHERE user_id = p_user_id;
  DELETE FROM public.vow_payment_events WHERE user_id = p_user_id;
  DELETE FROM public.vow_subscription_records WHERE user_id = p_user_id;
  DELETE FROM public.vow_terms_acceptances WHERE user_id = p_user_id;
  DELETE FROM public.data_requests WHERE user_id = p_user_id;
  DELETE FROM public.user_settings WHERE user_id = p_user_id;
  DELETE FROM public.goals WHERE user_id = p_user_id;
END;
$function$;
