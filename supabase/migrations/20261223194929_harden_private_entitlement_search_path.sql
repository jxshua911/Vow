-- SECURITY DEFINER entitlement implementations use qualified object references.
-- An empty search_path prevents object-shadowing through any caller-controlled schema.
ALTER FUNCTION private.vow_consume_entitlement(text, jsonb) SET search_path = '';
ALTER FUNCTION private.vow_get_entitlement_snapshot() SET search_path = '';
