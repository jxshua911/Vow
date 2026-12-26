-- Unified VOW transactional and marketing email platform.
-- RLS is enabled and client roles have no table privileges; only server-side
-- service_role functions may create, inspect or modify delivery records.

create table if not exists public.vow_email_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  department text not null check (department in ('hello','support','premium')),
  email_type text not null default 'transactional' check (email_type in ('transactional','marketing')),
  template_key text not null,
  recipient_email text not null,
  sender_email text not null,
  reply_to text,
  subject text not null,
  text_body text not null,
  html_body text not null,
  status text not null default 'pending' check (status in ('pending','sending','accepted','delivered','delivery_delayed','bounced','complained','failed','suppressed')),
  attempts integer not null default 0 check (attempts >= 0),
  retryable boolean not null default true,
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  provider text not null default 'resend',
  provider_message_id text,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  last_provider_event_at timestamptz,
  error_code text,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists vow_email_events_provider_message_id_uidx
  on public.vow_email_events(provider, provider_message_id)
  where provider_message_id is not null;
create index if not exists vow_email_events_retry_idx
  on public.vow_email_events(status, next_attempt_at, created_at)
  where status in ('pending','failed');
create index if not exists vow_email_events_recipient_created_idx
  on public.vow_email_events(lower(recipient_email), created_at desc);
create index if not exists vow_email_events_retryable_idx
  on public.vow_email_events(status, next_attempt_at, created_at)
  where retryable = true and status in ('pending','failed');

create table if not exists public.vow_email_suppressions (
  email text primary key,
  reason text not null check (reason in ('hard_bounce','complaint','manual_unsubscribe','invalid_address')),
  source text not null default 'resend',
  provider_event_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vow_email_suppressions_email_normalized check (email = lower(trim(email)))
);

create table if not exists public.vow_email_webhook_events (
  provider_event_id text primary key,
  event_type text not null,
  provider_message_id text,
  processed_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb
);
create index if not exists vow_email_webhook_events_message_idx
  on public.vow_email_webhook_events(provider_message_id, processed_at desc);

-- Encrypted configuration for the Resend delivery webhook. The encryption
-- key is derived from the existing server-only VOW internal secret at runtime.
create table if not exists public.vow_email_webhook_config (
  id smallint primary key check (id = 1),
  webhook_id text not null unique,
  endpoint_url text not null,
  signing_secret_ciphertext text not null,
  signing_secret_nonce text not null,
  events text[] not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vow_email_webhook_config enable row level security;
revoke all on table public.vow_email_webhook_config from anon, authenticated;
grant all on table public.vow_email_webhook_config to service_role;


create table if not exists public.vow_email_unsubscribe_tokens (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique references public.vow_email_events(event_key) on delete cascade,
  recipient_email text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists vow_email_unsubscribe_tokens_recipient_idx
  on public.vow_email_unsubscribe_tokens(lower(recipient_email), created_at desc);

alter table public.vow_email_events enable row level security;
alter table public.vow_email_suppressions enable row level security;
alter table public.vow_email_webhook_events enable row level security;
alter table public.vow_email_unsubscribe_tokens enable row level security;

revoke all on table public.vow_email_events from anon, authenticated;
revoke all on table public.vow_email_suppressions from anon, authenticated;
revoke all on table public.vow_email_webhook_events from anon, authenticated;
revoke all on table public.vow_email_unsubscribe_tokens from anon, authenticated;
grant all on table public.vow_email_events to service_role;
grant all on table public.vow_email_suppressions to service_role;
grant all on table public.vow_email_webhook_events to service_role;
grant all on table public.vow_email_unsubscribe_tokens to service_role;


-- Retry queued transactional and opted-in marketing messages every five minutes.
-- The Vault secret is never written into this migration; only its name is referenced.


-- Marketing mail is never sent by default. A recipient must have an explicit,
-- active opt-in record; unsubscribe revokes that record.
create table if not exists public.vow_email_marketing_consents (
  email text primary key,
  consented_at timestamptz not null,
  source text not null,
  consent_text_version text not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vow_email_marketing_consents_email_normalized check (email = lower(trim(email)))
);
create index if not exists vow_email_marketing_consents_active_idx
  on public.vow_email_marketing_consents(email)
  where revoked_at is null;
alter table public.vow_email_marketing_consents enable row level security;
revoke all on table public.vow_email_marketing_consents from anon, authenticated;
grant all on table public.vow_email_marketing_consents to service_role;

-- Retry queued transactional and opted-in marketing messages every five minutes.
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'vow-email-retry') then
    perform cron.schedule(
      'vow-email-retry',
      '*/5 * * * *',
      $job$
        select net.http_post(
          url := 'https://vqsrdausvmfjayffxiuh.supabase.co/functions/v1/vow-email-dispatch',
          body := '{"action":"retry"}'::jsonb,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'apikey', 'sb_publishable_M6qmsILtc2ORJ_J3tSe5OQg_Fv6RaTib',
            'x-vow-internal-secret', (
              select decrypted_secret from vault.decrypted_secrets
              where name = 'vow_push_internal_secret' limit 1
            )
          ),
          timeout_milliseconds := 15000
        );
      $job$
    );
  end if;
end $$;


-- Import known historical provider-accepted messages into the central ledger.
-- Bodies are deliberately omitted; provider acceptance is not treated as delivery.
insert into public.vow_email_events (
  event_key, department, email_type, template_key, recipient_email, sender_email,
  reply_to, subject, text_body, html_body, status, attempts, max_attempts,
  retryable, provider, provider_message_id, last_attempt_at, accepted_at,
  metadata, created_at, updated_at
)
select
  'waitlist-confirmation-' || w.id::text,
  'hello','transactional','waitlist-confirmation',
  lower(w.email),'VOW Team <hello@vowglobal.online>','hello@vowglobal.online',
  'You''re on the VOW early-access waitlist!',
  '','',
  'accepted', greatest(coalesce(w.email_attempts,1),1),3,false,'resend',
  w.email_provider_message_id,
  coalesce(w.email_last_attempt_at,w.email_accepted_at,w.created_at),
  w.email_accepted_at,
  jsonb_build_object('waitlist_id',w.id,'historical_backfill',true,'delivery_confirmation','provider_accepted_only'),
  w.created_at,coalesce(w.email_accepted_at,w.created_at)
from public.vow_waitlist w
where w.consented_at is not null
  and w.email_status='accepted'
  and w.email_provider_message_id is not null
on conflict (event_key) do nothing;

insert into public.vow_email_events (
  event_key, department, email_type, template_key, recipient_email, sender_email,
  reply_to, subject, text_body, html_body, status, attempts, max_attempts,
  retryable, provider, provider_message_id, last_attempt_at, accepted_at,
  metadata, created_at, updated_at
)
select
  'support-request-' || s.id::text,
  'support','transactional','support-request-notification',
  'support@vowglobal.online','VOW Support <support@vowglobal.online>',
  coalesce(nullif(lower(trim(s.email)),''),'support@vowglobal.online'),
  'VOW Support request notification',
  '','',
  'accepted',1,3,false,'resend',s.delivery_id,
  s.created_at,s.created_at,
  jsonb_build_object('support_submission_id',s.id,'historical_backfill',true,'delivery_confirmation','provider_accepted_only'),
  s.created_at,s.created_at
from public.support_submissions s
where s.delivery_status='accepted'
  and s.delivery_id is not null
on conflict (event_key) do nothing;

-- Explicitly deny all direct client access; edge functions use service_role.
do $$
declare
  t text;
begin
  foreach t in array array[
    'vow_email_events',
    'vow_email_suppressions',
    'vow_email_webhook_events',
    'vow_email_unsubscribe_tokens',
    'vow_email_marketing_consents',
    'vow_email_webhook_config'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_deny_client_access', t);
    execute format(
      'create policy %I on public.%I for all to anon, authenticated using (false) with check (false)',
      t || '_deny_client_access', t
    );
  end loop;
end $$;
