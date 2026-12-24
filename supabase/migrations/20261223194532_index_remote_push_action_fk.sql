-- Cover the queue action_id foreign key so action deletion/update checks stay indexed.
CREATE INDEX IF NOT EXISTS vow_push_dispatch_action_idx
  ON public.vow_push_dispatch_queue (action_id, status);
