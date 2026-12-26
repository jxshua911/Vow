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
