-- Phase 7: X account ownership verification.
--
-- Plain ownership codes never enter the database. The server generates a
-- cryptographically secure code, stores only its SHA-256 hash through
-- issue_ownership_code, checks the latest X bio, then calls
-- verify_ownership_code with the hash. Verification is bound to the
-- permanent X User ID recorded on the session.

begin;

create or replace function public.issue_ownership_code(
  p_verification_session_id uuid,
  p_telegram_user_id bigint,
  p_x_user_id text,
  p_ownership_code_hash text,
  p_expires_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.verification_sessions%rowtype;
  v_issue_count integer;
begin
  if p_verification_session_id is null
     or p_telegram_user_id is null or p_telegram_user_id <= 0
     or p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_ownership_code_hash is null
     or p_ownership_code_hash !~ '^[a-f0-9]{64}$'
     or p_expires_at is null
     or p_expires_at <= now()
     or p_expires_at > now() + interval '30 minutes' then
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

  if v_session.telegram_user_id <> p_telegram_user_id
     or v_session.x_user_id is distinct from p_x_user_id
     or v_session.age_check_status not in ('passed', 'not_required')
     or v_session.follow_check_status not in ('passed', 'not_required')
     or v_session.status not in ('profile_verified', 'age_passed', 'follow_passed')
     or v_session.ownership_status = 'verified'
     or v_session.expires_at <= now() then
    return 'verification_incomplete';
  end if;

  v_issue_count := coalesce(
    nullif(v_session.metadata ->> 'ownership_issue_count', '')::integer,
    0
  );
  if v_issue_count >= 5 then
    return 'issue_limit_reached';
  end if;

  -- Reissuing replaces any previous unused code, so the old code dies.
  -- The unique hash index also prevents the same code hash being active
  -- for two sessions.
  update public.verification_sessions
     set ownership_status = 'pending',
         ownership_code_hash = p_ownership_code_hash,
         ownership_code_expires_at = p_expires_at,
         ownership_code_used_at = null,
         ownership_verified_x_user_id = null,
         attempt_count = 0,
         metadata = jsonb_set(
           coalesce(metadata, '{}'::jsonb),
           '{ownership_issue_count}',
           to_jsonb(v_issue_count + 1),
           true
         ),
         expires_at = greatest(expires_at, p_expires_at),
         last_error_code = null,
         last_error_message = null
   where id = p_verification_session_id;

  insert into public.verification_logs (
    verification_session_id, telegram_user_id, x_user_id,
    event_type, status, message, details
  ) values (
    p_verification_session_id, p_telegram_user_id, p_x_user_id,
    'ownership_code_issued', v_session.status,
    'Ownership code issued; hash stored only.',
    jsonb_build_object('expires_at', p_expires_at)
  );

  return 'issued';
exception
  when unique_violation then
    return 'code_collision';
end;
$$;

create or replace function public.verify_ownership_code(
  p_verification_session_id uuid,
  p_telegram_user_id bigint,
  p_x_user_id text,
  p_ownership_code_hash text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.verification_sessions%rowtype;
begin
  if p_verification_session_id is null
     or p_telegram_user_id is null or p_telegram_user_id <= 0
     or p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_ownership_code_hash is null
     or p_ownership_code_hash !~ '^[a-f0-9]{64}$' then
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

  if v_session.telegram_user_id <> p_telegram_user_id
     or v_session.x_user_id is distinct from p_x_user_id then
    return 'identity_mismatch';
  end if;

  if v_session.ownership_status = 'verified'
     and v_session.ownership_verified_x_user_id = p_x_user_id then
    return 'already_verified';
  end if;

  if v_session.ownership_code_used_at is not null then
    return 'code_already_used';
  end if;

  if v_session.ownership_status not in ('pending', 'failed') then
    return 'code_expired';
  end if;

  if v_session.ownership_code_hash is null
     or v_session.ownership_code_expires_at is null
     or v_session.ownership_code_expires_at <= now()
     or v_session.expires_at <= now() then
    update public.verification_sessions
       set ownership_status = 'expired'
     where id = p_verification_session_id;
    return 'code_expired';
  end if;

  if v_session.ownership_code_hash <> p_ownership_code_hash then
    return 'code_mismatch';
  end if;

  update public.verification_sessions
     set ownership_status = 'verified',
         ownership_code_used_at = now(),
         ownership_verified_x_user_id = p_x_user_id,
         status = 'ownership_verified',
         last_error_code = null,
         last_error_message = null
   where id = p_verification_session_id;

  insert into public.verification_logs (
    verification_session_id, telegram_user_id, x_user_id,
    event_type, status, message, details
  ) values (
    p_verification_session_id, p_telegram_user_id, p_x_user_id,
    'ownership_verified', 'ownership_verified',
    'Ownership verified against permanent X User ID.',
    '{}'::jsonb
  );

  return 'verified';
end;
$$;

create or replace function public.record_ownership_failure(
  p_verification_session_id uuid,
  p_telegram_user_id bigint,
  p_x_user_id text,
  p_reason_code text,
  p_max_attempts integer default 5
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.verification_sessions%rowtype;
  v_attempts integer;
begin
  if p_verification_session_id is null
     or p_telegram_user_id is null or p_telegram_user_id <= 0
     or p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_reason_code is null or p_reason_code = ''
     or p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 20 then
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

  if v_session.telegram_user_id <> p_telegram_user_id
     or v_session.x_user_id is distinct from p_x_user_id
     or v_session.ownership_status = 'verified' then
    return 'identity_mismatch';
  end if;

  v_attempts := v_session.attempt_count + 1;

  if v_attempts >= p_max_attempts then
    update public.verification_sessions
       set attempt_count = v_attempts,
           ownership_status = 'expired',
           ownership_code_used_at = now(),
           last_error_code = p_reason_code,
           last_error_message = 'Ownership code expired after too many attempts.'
     where id = p_verification_session_id;
    return 'code_expired';
  end if;

  update public.verification_sessions
     set attempt_count = v_attempts,
         ownership_status = 'failed',
         last_error_code = p_reason_code,
         last_error_message = 'Ownership code was not confirmed in the X bio.'
   where id = p_verification_session_id;

  return 'attempt_recorded';
end;
$$;

revoke all on function public.issue_ownership_code(uuid, bigint, text, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.verify_ownership_code(uuid, bigint, text, text)
  from public, anon, authenticated;
revoke all on function public.record_ownership_failure(uuid, bigint, text, text, integer)
  from public, anon, authenticated;

grant execute on function public.issue_ownership_code(uuid, bigint, text, text, timestamptz)
  to service_role;
grant execute on function public.verify_ownership_code(uuid, bigint, text, text)
  to service_role;
grant execute on function public.record_ownership_failure(uuid, bigint, text, text, integer)
  to service_role;

comment on function public.issue_ownership_code(uuid, bigint, text, text, timestamptz) is
  'Stores only the SHA-256 hash of a 30-minute ownership code for an eligible session.';
comment on function public.verify_ownership_code(uuid, bigint, text, text) is
  'Single-use ownership verification bound to the permanent X User ID.';
comment on function public.record_ownership_failure(uuid, bigint, text, text, integer) is
  'Records failed ownership attempts and expires the code at the attempt limit.';

commit;
