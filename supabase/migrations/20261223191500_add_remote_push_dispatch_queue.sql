-- Durable, idempotent remote-push queue for scheduled VOW sessions and actions.
-- The cron job is created inactive. A credentials-sync workflow activates it only
-- after the matching Edge Function secret has been added to Supabase Vault.
CREATE TABLE IF NOT EXISTS public.vow_push_dispatch_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  action_id uuid REFERENCES public.session_actions(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('session', 'action')),
  title text NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'sent', 'no_devices', 'failed', 'cancelled', 'expired')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vow_push_dispatch_due_idx
  ON public.vow_push_dispatch_queue (available_at, scheduled_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS vow_push_dispatch_session_idx
  ON public.vow_push_dispatch_queue (session_id, status);

CREATE INDEX IF NOT EXISTS vow_push_dispatch_user_created_idx
  ON public.vow_push_dispatch_queue (user_id, created_at DESC);

ALTER TABLE public.vow_push_dispatch_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vow_push_dispatch_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.vow_push_dispatch_queue TO service_role;

CREATE OR REPLACE FUNCTION private.vow_queue_session_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.status IS NOT DISTINCT FROM NEW.status
     AND OLD.scheduled_at IS NOT DISTINCT FROM NEW.scheduled_at
     AND OLD.title IS NOT DISTINCT FROM NEW.title THEN
    RETURN NEW;
  END IF;

  UPDATE public.vow_push_dispatch_queue AS queue
     SET status = 'cancelled',
         locked_at = NULL,
         updated_at = pg_catalog.now()
   WHERE queue.session_id = NEW.id
     AND queue.kind = 'session'
     AND queue.status IN ('pending', 'processing');

  IF NEW.status = 'scheduled'
     AND NEW.scheduled_at IS NOT NULL
     AND NEW.scheduled_at > pg_catalog.now() THEN
    INSERT INTO public.vow_push_dispatch_queue (
      event_key, user_id, session_id, kind, title, body, data, scheduled_at
    )
    VALUES (
      'session:' || NEW.id::text || ':' || extract(epoch FROM NEW.scheduled_at)::bigint::text,
      NEW.user_id,
      NEW.id,
      'session',
      'Your VOW session is starting',
      pg_catalog.left('It is time for: ' || NEW.title, 1000),
      pg_catalog.jsonb_build_object('kind', 'session', 'sessionId', NEW.id::text),
      NEW.scheduled_at
    )
    ON CONFLICT (event_key) DO UPDATE
      SET title = EXCLUDED.title,
          body = EXCLUDED.body,
          data = EXCLUDED.data,
          status = CASE
            WHEN public.vow_push_dispatch_queue.status IN ('sent', 'no_devices')
              THEN public.vow_push_dispatch_queue.status
            ELSE 'pending'
          END,
          available_at = pg_catalog.now(),
          locked_at = NULL,
          updated_at = pg_catalog.now();
  END IF;

  -- A completed/moved session must not leave independently queued action pushes.
  IF NEW.status <> 'scheduled' THEN
    UPDATE public.vow_push_dispatch_queue AS queue
       SET status = 'cancelled',
           locked_at = NULL,
           updated_at = pg_catalog.now()
     WHERE queue.session_id = NEW.id
       AND queue.kind = 'action'
       AND queue.status IN ('pending', 'processing');
  ELSIF TG_OP = 'UPDATE' AND OLD.title IS DISTINCT FROM NEW.title THEN
    UPDATE public.vow_push_dispatch_queue AS queue
       SET body = 'Action for ' || NEW.title,
           updated_at = pg_catalog.now()
     WHERE queue.session_id = NEW.id
       AND queue.kind = 'action'
       AND queue.status = 'pending';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.vow_queue_session_action_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  parent_title text;
  parent_status text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.status IS NOT DISTINCT FROM NEW.status
     AND OLD.scheduled_at IS NOT DISTINCT FROM NEW.scheduled_at
     AND OLD.title IS NOT DISTINCT FROM NEW.title
     AND OLD.session_id IS NOT DISTINCT FROM NEW.session_id THEN
    RETURN NEW;
  END IF;

  UPDATE public.vow_push_dispatch_queue AS queue
     SET status = 'cancelled',
         locked_at = NULL,
         updated_at = pg_catalog.now()
   WHERE queue.action_id = NEW.id
     AND queue.status IN ('pending', 'processing');

  SELECT session_row.title, session_row.status
    INTO parent_title, parent_status
    FROM public.sessions AS session_row
   WHERE session_row.id = NEW.session_id
     AND session_row.user_id = NEW.user_id;

  IF NEW.status = 'pending'
     AND NEW.scheduled_at IS NOT NULL
     AND NEW.scheduled_at > pg_catalog.now()
     AND parent_status = 'scheduled' THEN
    INSERT INTO public.vow_push_dispatch_queue (
      event_key, user_id, session_id, action_id, kind, title, body, data, scheduled_at
    )
    VALUES (
      'action:' || NEW.id::text || ':' || extract(epoch FROM NEW.scheduled_at)::bigint::text,
      NEW.user_id,
      NEW.session_id,
      NEW.id,
      'action',
      'VOW · ' || pg_catalog.left(NEW.title, 48),
      pg_catalog.left('Action for ' || parent_title, 1000),
      pg_catalog.jsonb_build_object(
        'kind', 'action',
        'sessionId', NEW.session_id::text,
        'actionId', NEW.id::text
      ),
      NEW.scheduled_at
    )
    ON CONFLICT (event_key) DO UPDATE
      SET title = EXCLUDED.title,
          body = EXCLUDED.body,
          data = EXCLUDED.data,
          status = CASE
            WHEN public.vow_push_dispatch_queue.status IN ('sent', 'no_devices')
              THEN public.vow_push_dispatch_queue.status
            ELSE 'pending'
          END,
          available_at = pg_catalog.now(),
          locked_at = NULL,
          updated_at = pg_catalog.now();
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.vow_queue_session_push() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.vow_queue_session_action_push() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS vow_queue_session_push ON public.sessions;
CREATE TRIGGER vow_queue_session_push
AFTER INSERT OR UPDATE OF status, scheduled_at, title ON public.sessions
FOR EACH ROW EXECUTE FUNCTION private.vow_queue_session_push();

DROP TRIGGER IF EXISTS vow_queue_session_action_push ON public.session_actions;
CREATE TRIGGER vow_queue_session_action_push
AFTER INSERT OR UPDATE OF status, scheduled_at, title, session_id ON public.session_actions
FOR EACH ROW EXECUTE FUNCTION private.vow_queue_session_action_push();

-- Backfill already-scheduled upcoming reminders so the dispatcher covers
-- sessions and actions created before this queue migration was installed.
INSERT INTO public.vow_push_dispatch_queue (
  event_key, user_id, session_id, kind, title, body, data, scheduled_at
)
SELECT
  'session:' || s.id::text || ':' || extract(epoch FROM s.scheduled_at)::bigint::text,
  s.user_id,
  s.id,
  'session',
  'Your VOW session is starting',
  pg_catalog.left('It is time for: ' || s.title, 1000),
  pg_catalog.jsonb_build_object('kind', 'session', 'sessionId', s.id::text),
  s.scheduled_at
FROM public.sessions AS s
WHERE s.status = 'scheduled'
  AND s.scheduled_at IS NOT NULL
  AND s.scheduled_at > pg_catalog.now()
ON CONFLICT (event_key) DO NOTHING;

INSERT INTO public.vow_push_dispatch_queue (
  event_key, user_id, session_id, action_id, kind, title, body, data, scheduled_at
)
SELECT
  'action:' || action.id::text || ':' || extract(epoch FROM action.scheduled_at)::bigint::text,
  action.user_id,
  action.session_id,
  action.id,
  'action',
  'VOW · ' || pg_catalog.left(action.title, 48),
  pg_catalog.left('Action for ' || session_row.title, 1000),
  pg_catalog.jsonb_build_object(
    'kind', 'action',
    'sessionId', action.session_id::text,
    'actionId', action.id::text
  ),
  action.scheduled_at
FROM public.session_actions AS action
JOIN public.sessions AS session_row
  ON session_row.id = action.session_id
 AND session_row.user_id = action.user_id
WHERE action.status = 'pending'
  AND action.scheduled_at IS NOT NULL
  AND action.scheduled_at > pg_catalog.now()
  AND session_row.status = 'scheduled'
ON CONFLICT (event_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.vow_claim_push_jobs(p_limit integer DEFAULT 50)
RETURNS SETOF public.vow_push_dispatch_queue
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH expired AS (
    UPDATE public.vow_push_dispatch_queue AS queue
       SET status = 'expired',
           locked_at = NULL,
           last_error = 'Notification expired before delivery',
           updated_at = pg_catalog.now()
     WHERE queue.status IN ('pending', 'processing')
       AND queue.scheduled_at < pg_catalog.now() - interval '10 minutes'
  ),
  candidates AS (
    SELECT queue.id
      FROM public.vow_push_dispatch_queue AS queue
     WHERE queue.attempt_count < 4
       AND queue.scheduled_at <= pg_catalog.now()
       AND queue.available_at <= pg_catalog.now()
       AND (
         queue.status = 'pending'
         OR (queue.status = 'processing' AND queue.locked_at < pg_catalog.now() - interval '5 minutes')
       )
     ORDER BY queue.scheduled_at, queue.created_at
     FOR UPDATE SKIP LOCKED
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
  )
  UPDATE public.vow_push_dispatch_queue AS queue
     SET status = 'processing',
         attempt_count = queue.attempt_count + 1,
         locked_at = pg_catalog.now(),
         updated_at = pg_catalog.now()
    FROM candidates
   WHERE queue.id = candidates.id
  RETURNING queue.*;
$function$;

CREATE OR REPLACE FUNCTION public.vow_finish_push_job(
  p_job_id uuid,
  p_outcome text,
  p_retry_seconds integer DEFAULT 60,
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  updated_count integer;
BEGIN
  IF p_outcome NOT IN ('sent', 'no_devices', 'retry', 'failed') THEN
    RAISE EXCEPTION 'Invalid push job outcome';
  END IF;

  UPDATE public.vow_push_dispatch_queue AS queue
     SET status = CASE
           WHEN p_outcome = 'sent' THEN 'sent'
           WHEN p_outcome = 'no_devices' THEN 'no_devices'
           WHEN p_outcome = 'failed' OR queue.attempt_count >= 4 THEN 'failed'
           ELSE 'pending'
         END,
         available_at = CASE
           WHEN p_outcome = 'retry' AND queue.attempt_count < 4
             THEN pg_catalog.now() + pg_catalog.make_interval(secs => LEAST(GREATEST(COALESCE(p_retry_seconds, 60), 30), 3600))
           ELSE queue.available_at
         END,
         locked_at = NULL,
         sent_at = CASE WHEN p_outcome IN ('sent', 'no_devices') THEN pg_catalog.now() ELSE NULL END,
         last_error = CASE WHEN p_error IS NOT NULL THEN pg_catalog.left(p_error, 1000) ELSE NULL END,
         updated_at = pg_catalog.now()
   WHERE queue.id = p_job_id
     AND queue.status = 'processing';

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count = 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.vow_claim_push_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vow_claim_push_jobs(integer) TO service_role;

REVOKE ALL ON FUNCTION public.vow_finish_push_job(uuid, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vow_finish_push_job(uuid, text, integer, text) TO service_role;

-- The deployment workflow schedules the dispatcher only after Vault is populated.

NOTIFY pgrst, 'reload schema';
