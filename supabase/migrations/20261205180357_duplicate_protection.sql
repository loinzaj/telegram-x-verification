-- Phase 6: duplicate protection.
--
-- The UNIQUE constraints from Phase 3 are the final authority. These
-- functions provide:
--   1. a safe pre-check that never reveals another Telegram user's ID;
--   2. one atomic claim operation that only links after eligibility and
--      ownership have already been recorded on the verification session.

begin;

create or replace function public.check_x_account_duplicate(
  p_x_user_id text,
  p_telegram_user_id bigint
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_existing_telegram_user_id bigint;
  v_existing_x_user_id text;
begin
  if p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_telegram_user_id is null or p_telegram_user_id <= 0 then
    return 'invalid_input';
  end if;

  select telegram_user_id
    into v_existing_telegram_user_id
    from public.x_accounts
   where x_user_id = p_x_user_id;

  if found then
    if v_existing_telegram_user_id = p_telegram_user_id then
      return 'already_linked_same_user';
    end if;
    return 'already_linked_other_user';
  end if;

  select x_user_id
    into v_existing_x_user_id
    from public.x_accounts
   where telegram_user_id = p_telegram_user_id;

  if found then
    return 'telegram_already_linked';
  end if;

  return 'available';
end;
$$;

create or replace function public.claim_verified_x_account(
  p_verification_session_id uuid,
  p_telegram_user_id bigint,
  p_telegram_username text,
  p_telegram_first_name text,
  p_x_user_id text,
  p_x_username text,
  p_x_display_name text,
  p_x_created_at timestamptz,
  p_x_is_protected boolean,
  p_ownership_verified_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.verification_sessions%rowtype;
  v_inserted_id uuid;
  v_duplicate_outcome text;
begin
  if p_verification_session_id is null
     or p_telegram_user_id is null or p_telegram_user_id <= 0
     or p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_x_username is null or p_x_username !~ '^[A-Za-z0-9_]{1,15}$'
     or p_x_created_at is null
     or p_ownership_verified_at is null then
    return 'invalid_input';
  end if;

  select *
    into v_session
    from public.verification_sessions
   where id = p_verification_session_id
   for update;

  if not found then
    return 'session_not_found';
  end if;

  -- Idempotent retry after a successful claim.
  if v_session.status = 'fully_verified'
     and v_session.telegram_user_id = p_telegram_user_id
     and v_session.x_user_id = p_x_user_id then
    return 'already_linked_same_user';
  end if;

  -- The claim is deliberately gated: eligibility and ownership must have
  -- been recorded first. Phase 6 cannot bypass Phase 5 or Phase 7.
  if v_session.telegram_user_id <> p_telegram_user_id
     or v_session.x_user_id is distinct from p_x_user_id
     or v_session.ownership_verified_x_user_id is distinct from p_x_user_id
     or v_session.ownership_status <> 'verified'
     or v_session.status <> 'ownership_verified'
     or v_session.age_check_status not in ('passed', 'not_required')
     or v_session.follow_check_status not in ('passed', 'not_required')
     or v_session.expires_at <= now() then
    return 'verification_incomplete';
  end if;

  insert into public.telegram_users (
    telegram_user_id, username, first_name, last_seen_at
  ) values (
    p_telegram_user_id,
    nullif(p_telegram_username, ''),
    coalesce(p_telegram_first_name, ''),
    now()
  )
  on conflict (telegram_user_id) do update
    set username = coalesce(excluded.username, public.telegram_users.username),
        first_name = case
          when excluded.first_name <> '' then excluded.first_name
          else public.telegram_users.first_name
        end,
        last_seen_at = now();

  -- Single insert guarded by UNIQUE(x_user_id) and
  -- UNIQUE(telegram_user_id). In a race, exactly one claim inserts.
  insert into public.x_accounts (
    x_user_id,
    telegram_user_id,
    x_username,
    x_display_name,
    x_created_at,
    x_is_protected,
    verification_status,
    ownership_verified_at,
    linked_at,
    last_checked_at
  ) values (
    p_x_user_id,
    p_telegram_user_id,
    p_x_username,
    p_x_display_name,
    p_x_created_at,
    coalesce(p_x_is_protected, false),
    'fully_verified',
    p_ownership_verified_at,
    now(),
    now()
  )
  on conflict do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    v_duplicate_outcome := public.check_x_account_duplicate(
      p_x_user_id,
      p_telegram_user_id
    );

    update public.verification_sessions
       set status = case
             when v_duplicate_outcome = 'already_linked_same_user'
               then 'fully_verified'
             else 'duplicate_rejected'
           end,
           completed_at = now()
     where id = p_verification_session_id;

    insert into public.verification_logs (
      verification_session_id,
      telegram_user_id,
      x_user_id,
      event_type,
      status,
      message,
      details
    ) values (
      p_verification_session_id,
      p_telegram_user_id,
      p_x_user_id,
      'duplicate_claim',
      case
        when v_duplicate_outcome = 'already_linked_same_user'
          then 'fully_verified'
        else 'duplicate_rejected'
      end,
      v_duplicate_outcome,
      jsonb_build_object('outcome', v_duplicate_outcome)
    );

    return v_duplicate_outcome;
  end if;

  update public.verification_sessions
     set status = 'fully_verified',
         completed_at = now()
   where id = p_verification_session_id;

  insert into public.verification_logs (
    verification_session_id,
    telegram_user_id,
    x_user_id,
    event_type,
    status,
    message,
    details
  ) values (
    p_verification_session_id,
    p_telegram_user_id,
    p_x_user_id,
    'account_linked',
    'fully_verified',
    'X account linked after eligibility and ownership verification.',
    '{}'::jsonb
  );

  return 'linked';
end;
$$;

revoke all on function public.check_x_account_duplicate(text, bigint)
  from public, anon, authenticated;
revoke all on function public.claim_verified_x_account(
  uuid, bigint, text, text, text, text, text, timestamptz, boolean, timestamptz
) from public, anon, authenticated;

grant execute on function public.check_x_account_duplicate(text, bigint)
  to service_role;
grant execute on function public.claim_verified_x_account(
  uuid, bigint, text, text, text, text, text, timestamptz, boolean, timestamptz
) to service_role;

comment on function public.check_x_account_duplicate(text, bigint) is
  'Returns duplicate outcome without revealing another Telegram user ID.';
comment on function public.claim_verified_x_account(
  uuid, bigint, text, text, text, text, text, timestamptz, boolean, timestamptz
) is
  'Atomically links an X account only after eligibility and ownership are recorded; UNIQUE constraints decide races.';

commit;
