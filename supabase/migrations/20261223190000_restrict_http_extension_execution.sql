-- Restrict direct Data API execution of HTTP extensions.
-- VOW has no application functions or triggers that call these extension APIs.
-- Preserve service_role, postgres, and Supabase's internal function-admin role grants.
DO $migration$
DECLARE
  extension_function record;
BEGIN
  FOR extension_function IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_catalog.pg_depend AS d
    JOIN pg_catalog.pg_extension AS e
      ON e.oid = d.refobjid
     AND d.refclassid = 'pg_catalog.pg_extension'::regclass
    JOIN pg_catalog.pg_proc AS p
      ON p.oid = d.objid
     AND d.classid = 'pg_catalog.pg_proc'::regclass
    WHERE d.deptype = 'e'
      AND e.extname IN ('http', 'pg_net')
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',
      extension_function.signature
    );
  END LOOP;
END
$migration$;

-- pg_net lives in the non-exposed net schema; keep that boundary explicit.
REVOKE USAGE ON SCHEMA net FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA net TO postgres, service_role, supabase_functions_admin;
