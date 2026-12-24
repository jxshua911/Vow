-- Exclude rows expired by the same claim call from its candidate set.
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
    RETURNING queue.id
  ),
  candidates AS (
    SELECT queue.id
      FROM public.vow_push_dispatch_queue AS queue
     WHERE queue.attempt_count < 4
       AND queue.scheduled_at <= pg_catalog.now()
       AND queue.scheduled_at >= pg_catalog.now() - interval '10 minutes'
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
