-- Keep privileged, user-scoped implementations outside the exposed API schema.
-- Public RPC names remain available through SECURITY INVOKER wrappers.
ALTER FUNCTION public.vow_account_is_active() SET SCHEMA private;
ALTER FUNCTION public.vow_consume_entitlement(text, jsonb) SET SCHEMA private;
ALTER FUNCTION public.vow_get_entitlement_snapshot() SET SCHEMA private;
ALTER FUNCTION public.vow_restore_account() SET SCHEMA private;
ALTER FUNCTION public.vow_restore_or_purge_account() SET SCHEMA private;
ALTER FUNCTION public.vow_sync_personal_build_entitlement(text) SET SCHEMA private;

CREATE FUNCTION public.vow_account_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.vow_account_is_active();
$function$;

CREATE FUNCTION public.vow_consume_entitlement(
  p_feature text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.vow_consume_entitlement(p_feature, p_metadata);
$function$;

CREATE FUNCTION public.vow_get_entitlement_snapshot()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.vow_get_entitlement_snapshot();
$function$;

CREATE FUNCTION public.vow_restore_account()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.vow_restore_account();
$function$;

CREATE FUNCTION public.vow_restore_or_purge_account()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.vow_restore_or_purge_account();
$function$;

CREATE FUNCTION public.vow_sync_personal_build_entitlement(p_build_tier text)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.vow_sync_personal_build_entitlement(p_build_tier);
$function$;

REVOKE ALL ON FUNCTION public.vow_account_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_account_is_active() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.vow_consume_entitlement(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_consume_entitlement(text, jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.vow_get_entitlement_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_get_entitlement_snapshot() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.vow_restore_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_restore_account() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.vow_restore_or_purge_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_restore_or_purge_account() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.vow_sync_personal_build_entitlement(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vow_sync_personal_build_entitlement(text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
