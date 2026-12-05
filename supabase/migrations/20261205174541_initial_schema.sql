-- Telegram X Account Verification System
-- Phase 3: initial Supabase/PostgreSQL schema.
--
-- Security model:
--   * Browser/anon/authenticated clients get no direct table access.
--   * Row Level Security is enabled with no public policies.
--   * Only the server-side Supabase service role reads/writes these tables.
--   * One permanent X User ID links to one Telegram account, and one
--     Telegram account links to one X account (UNIQUE on both sides).

begin;

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Telegram users seen by the bot
-- ---------------------------------------------------------------------------
create table if not exists public.telegram_users (
  telegram_user_id bigint primary key check (telegram_user_id > 0),
  username text check (username is null or username ~ '^[A-Za-z0-9_]{1,32}$'),
  first_name text not null default '',
  last_name text,
  language_code text,
  is_premium boolean,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Permanently linked X accounts
-- A row is created only after every required verification check passes.
-- ---------------------------------------------------------------------------
create table if not exists public.x_accounts (
  id uuid primary key default gen_random_uuid(),
  x_user_id text not null unique check (x_user_id ~ '^[0-9]+$'),
  telegram_user_id bigint not null unique
    references public.telegram_users (telegram_user_id) on delete restrict,
  x_username text not null check (x_username ~ '^[A-Za-z0-9_]{1,15}$'),
  x_display_name text,
  x_created_at timestamptz not null,
  x_is_protected boolean not null default false,
  verification_status text not null default 'fully_verified'
    check (verification_status = 'fully_verified'),
  ownership_verified_at timestamptz not null,
  linked_at timestamptz not null default now(),
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists x_accounts_username_lower_idx
  on public.x_accounts (lower(x_username));
create index if not exists x_accounts_linked_at_idx
  on public.x_accounts (linked_at desc);

-- ---------------------------------------------------------------------------
-- Verification sessions
-- Plain website tokens and ownership codes are never stored; hashes only.
-- ---------------------------------------------------------------------------
create table if not exists public.verification_sessions (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null
    references public.telegram_users (telegram_user_id) on delete cascade,
  status text not null default 'pending' check (status in (
    'pending',
    'profile_verified',
    'age_passed',
    'follow_passed',
    'ownership_verified',
    'duplicate_rejected',
    'unable_to_verify',
    'failed',
    'fully_verified'
  )),
  submitted_x_username text
    check (submitted_x_username is null or submitted_x_username ~ '^[A-Za-z0-9_]{1,15}$'),
  x_user_id text check (x_user_id is null or x_user_id ~ '^[0-9]+$'),
  x_username text check (x_username is null or x_username ~ '^[A-Za-z0-9_]{1,15}$'),
  x_created_at timestamptz,
  x_is_protected boolean,
  age_check_status text not null default 'pending' check (age_check_status in (
    'pending', 'passed', 'failed', 'unable_to_verify', 'not_required'
  )),
  follow_check_status text not null default 'pending' check (follow_check_status in (
    'pending', 'passed', 'failed', 'unable_to_verify', 'not_required'
  )),
  ownership_status text not null default 'not_started' check (ownership_status in (
    'not_started', 'pending', 'verified', 'failed', 'expired', 'unable_to_verify'
  )),
  website_token_hash text unique
    check (website_token_hash is null or website_token_hash ~ '^[a-f0-9]{64}$'),
  website_token_expires_at timestamptz,
  website_token_used_at timestamptz,
  ownership_code_hash text
    check (ownership_code_hash is null or ownership_code_hash ~ '^[a-f0-9]{64}$'),
  ownership_code_expires_at timestamptz,
  ownership_code_used_at timestamptz,
  ownership_verified_x_user_id text
    check (ownership_verified_x_user_id is null or ownership_verified_x_user_id ~ '^[0-9]+$'),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error_code text,
  last_error_message text,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  completed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > created_at),
  check (
    (website_token_hash is null and website_token_expires_at is null)
    or (website_token_hash is not null and website_token_expires_at is not null)
  ),
  check (
    (ownership_code_hash is null and ownership_code_expires_at is null)
    or (ownership_code_hash is not null and ownership_code_expires_at is not null)
  ),
  check (
    status <> 'fully_verified'
    or (
      x_user_id is not null
      and age_check_status in ('passed', 'not_required')
      and follow_check_status in ('passed', 'not_required')
      and ownership_status = 'verified'
      and ownership_verified_x_user_id = x_user_id
      and completed_at is not null
    )
  )
);

create index if not exists verification_sessions_telegram_created_idx
  on public.verification_sessions (telegram_user_id, created_at desc);
create index if not exists verification_sessions_status_created_idx
  on public.verification_sessions (status, created_at desc);
create index if not exists verification_sessions_x_user_id_idx
  on public.verification_sessions (x_user_id)
  where x_user_id is not null;
create index if not exists verification_sessions_expires_at_idx
  on public.verification_sessions (expires_at);
create unique index if not exists verification_sessions_ownership_code_hash_uidx
  on public.verification_sessions (ownership_code_hash)
  where ownership_code_hash is not null;

-- ---------------------------------------------------------------------------
-- Verification event log (including duplicate attempts and Unable to Verify)
-- ---------------------------------------------------------------------------
create table if not exists public.verification_logs (
  id uuid primary key default gen_random_uuid(),
  verification_session_id uuid
    references public.verification_sessions (id) on delete set null,
  telegram_user_id bigint check (telegram_user_id is null or telegram_user_id > 0),
  x_user_id text check (x_user_id is null or x_user_id ~ '^[0-9]+$'),
  event_type text not null,
  status text check (status is null or status in (
    'pending',
    'profile_verified',
    'age_passed',
    'follow_passed',
    'ownership_verified',
    'duplicate_rejected',
    'unable_to_verify',
    'failed',
    'fully_verified'
  )),
  message text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists verification_logs_created_idx
  on public.verification_logs (created_at desc);
create index if not exists verification_logs_telegram_created_idx
  on public.verification_logs (telegram_user_id, created_at desc);
create index if not exists verification_logs_x_user_created_idx
  on public.verification_logs (x_user_id, created_at desc)
  where x_user_id is not null;

-- ---------------------------------------------------------------------------
-- Admin users and singleton system settings
-- ---------------------------------------------------------------------------
create table if not exists public.admin_users (
  telegram_user_id bigint primary key check (telegram_user_id > 0),
  username text check (username is null or username ~ '^[A-Za-z0-9_]{1,32}$'),
  role text not null default 'admin' check (role in ('admin', 'super_admin')),
  is_active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.system_settings (
  id boolean primary key default true check (id),
  target_x_username text not null default 'mood_67_'
    check (target_x_username ~ '^[A-Za-z0-9_]{1,15}$'),
  target_x_user_id text check (target_x_user_id is null or target_x_user_id ~ '^[0-9]+$'),
  min_account_age_days integer not null default 30
    check (min_account_age_days between 0 and 3650),
  age_check_enabled boolean not null default true,
  follow_check_enabled boolean not null default true,
  -- Ownership verification is mandatory and cannot be disabled.
  ownership_verification_enabled boolean not null default true
    check (ownership_verification_enabled = true),
  low_credit_threshold_credits bigint not null default 5000
    check (low_credit_threshold_credits >= 0),
  api_verification_paused boolean not null default false,
  api_pause_reason text,
  last_known_credit_balance bigint
    check (last_known_credit_balance is null or last_known_credit_balance >= 0),
  last_balance_checked_at timestamptz,
  last_low_credit_notified_at timestamptz,
  last_exhausted_credit_notified_at timestamptz,
  updated_by_telegram_user_id bigint
    check (updated_by_telegram_user_id is null or updated_by_telegram_user_id > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.system_settings (id, target_x_username, min_account_age_days)
values (true, 'mood_67_', 30)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- TwitterAPI.io usage and estimated cost log
-- Purchases are manual only; this table records usage, never spending.
-- ---------------------------------------------------------------------------
create table if not exists public.api_usage_logs (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'twitterapi.io',
  endpoint text not null,
  method text not null default 'GET' check (method in ('GET', 'POST')),
  success boolean not null,
  http_status integer check (http_status is null or http_status between 100 and 599),
  credits_estimated integer not null default 0 check (credits_estimated >= 0),
  estimated_cost_usd numeric(14, 8) not null default 0 check (estimated_cost_usd >= 0),
  remaining_credits bigint check (remaining_credits is null or remaining_credits >= 0),
  telegram_user_id bigint check (telegram_user_id is null or telegram_user_id > 0),
  verification_session_id uuid
    references public.verification_sessions (id) on delete set null,
  error_code text,
  error_message text,
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists api_usage_logs_created_idx
  on public.api_usage_logs (created_at desc);
create index if not exists api_usage_logs_endpoint_created_idx
  on public.api_usage_logs (endpoint, created_at desc);
create index if not exists api_usage_logs_success_created_idx
  on public.api_usage_logs (success, created_at desc);

-- ---------------------------------------------------------------------------
-- Admin audit log: every release/transfer/settings change is recorded.
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_telegram_user_id bigint not null check (admin_telegram_user_id > 0),
  action text not null,
  target_telegram_user_id bigint
    check (target_telegram_user_id is null or target_telegram_user_id > 0),
  target_x_user_id text
    check (target_x_user_id is null or target_x_user_id ~ '^[0-9]+$'),
  reason text,
  old_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_idx
  on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_admin_created_idx
  on public.admin_audit_logs (admin_telegram_user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Admin notifications with deduplication (one alert per credit event)
-- ---------------------------------------------------------------------------
create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  notification_type text not null check (notification_type in (
    'low_credits', 'exhausted_credits', 'system_error'
  )),
  dedupe_key text not null unique,
  recipient_telegram_user_id bigint not null check (recipient_telegram_user_id > 0),
  title text not null,
  message text not null,
  payload jsonb not null default '{}'::jsonb,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_notifications_created_idx
  on public.admin_notifications (created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
drop trigger if exists telegram_users_set_updated_at on public.telegram_users;
create trigger telegram_users_set_updated_at
  before update on public.telegram_users
  for each row execute function public.set_updated_at();

drop trigger if exists x_accounts_set_updated_at on public.x_accounts;
create trigger x_accounts_set_updated_at
  before update on public.x_accounts
  for each row execute function public.set_updated_at();

drop trigger if exists verification_sessions_set_updated_at on public.verification_sessions;
create trigger verification_sessions_set_updated_at
  before update on public.verification_sessions
  for each row execute function public.set_updated_at();

drop trigger if exists admin_users_set_updated_at on public.admin_users;
create trigger admin_users_set_updated_at
  before update on public.admin_users
  for each row execute function public.set_updated_at();

drop trigger if exists system_settings_set_updated_at on public.system_settings;
create trigger system_settings_set_updated_at
  before update on public.system_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security lockdown
-- No policies are created for anon/authenticated. The service role used by
-- the Next.js server bypasses RLS; browser clients cannot read/write tables.
-- ---------------------------------------------------------------------------
alter table public.telegram_users enable row level security;
alter table public.x_accounts enable row level security;
alter table public.verification_sessions enable row level security;
alter table public.verification_logs enable row level security;
alter table public.admin_users enable row level security;
alter table public.system_settings enable row level security;
alter table public.api_usage_logs enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.admin_notifications enable row level security;

revoke all on table
  public.telegram_users,
  public.x_accounts,
  public.verification_sessions,
  public.verification_logs,
  public.admin_users,
  public.system_settings,
  public.api_usage_logs,
  public.admin_audit_logs,
  public.admin_notifications
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.telegram_users,
  public.x_accounts,
  public.verification_sessions,
  public.verification_logs,
  public.admin_users,
  public.system_settings,
  public.api_usage_logs,
  public.admin_audit_logs,
  public.admin_notifications
to service_role;

revoke all on function public.set_updated_at() from public, anon, authenticated;
grant execute on function public.set_updated_at() to service_role;

comment on table public.x_accounts is
  'Permanently linked X accounts. UNIQUE x_user_id and telegram_user_id enforce one-to-one linking.';
comment on table public.verification_sessions is
  'Verification attempts. Website tokens and ownership codes are stored as SHA-256 hashes only.';
comment on table public.system_settings is
  'Singleton settings row. Ownership verification is mandatory and cannot be disabled.';
comment on table public.api_usage_logs is
  'TwitterAPI.io request, estimated credit, and estimated cost log. Purchases remain manual only.';

commit;
