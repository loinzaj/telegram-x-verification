-- Phase 9: secure admin release/transfer with audit logs.
begin;

create or replace function public.admin_release_x_account(
  p_admin_telegram_user_id bigint,
  p_x_user_id text,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account public.x_accounts%rowtype;
begin
  if p_admin_telegram_user_id is null or p_admin_telegram_user_id <= 0
     or p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_reason is null or length(trim(p_reason)) < 3 then
    return 'invalid_input';
  end if;

  select * into v_account
    from public.x_accounts
   where x_user_id = p_x_user_id
   for update;
  if not found then return 'not_found'; end if;

  delete from public.x_accounts where id = v_account.id;

  insert into public.admin_audit_logs (
    admin_telegram_user_id, action, target_telegram_user_id,
    target_x_user_id, reason, old_values, new_values
  ) values (
    p_admin_telegram_user_id, 'release_x_account',
    v_account.telegram_user_id, v_account.x_user_id, trim(p_reason),
    jsonb_build_object(
      'telegram_user_id', v_account.telegram_user_id,
      'x_username', v_account.x_username,
      'linked_at', v_account.linked_at
    ),
    '{}'::jsonb
  );
  return 'released';
end;
$$;

create or replace function public.admin_transfer_x_account(
  p_admin_telegram_user_id bigint,
  p_x_user_id text,
  p_new_telegram_user_id bigint,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account public.x_accounts%rowtype;
begin
  if p_admin_telegram_user_id is null or p_admin_telegram_user_id <= 0
     or p_x_user_id is null or p_x_user_id !~ '^[0-9]+$'
     or p_new_telegram_user_id is null or p_new_telegram_user_id <= 0
     or p_reason is null or length(trim(p_reason)) < 3 then
    return 'invalid_input';
  end if;

  select * into v_account
    from public.x_accounts
   where x_user_id = p_x_user_id
   for update;
  if not found then return 'not_found'; end if;
  if v_account.telegram_user_id = p_new_telegram_user_id then
    return 'already_linked_same_user';
  end if;
  if exists (
    select 1 from public.x_accounts
     where telegram_user_id = p_new_telegram_user_id
  ) then
    return 'telegram_already_linked';
  end if;
  if not exists (
    select 1 from public.telegram_users
     where telegram_user_id = p_new_telegram_user_id
  ) then
    return 'telegram_user_not_found';
  end if;

  update public.x_accounts
     set telegram_user_id = p_new_telegram_user_id
   where id = v_account.id;

  insert into public.admin_audit_logs (
    admin_telegram_user_id, action, target_telegram_user_id,
    target_x_user_id, reason, old_values, new_values
  ) values (
    p_admin_telegram_user_id, 'transfer_x_account',
    p_new_telegram_user_id, v_account.x_user_id, trim(p_reason),
    jsonb_build_object('telegram_user_id', v_account.telegram_user_id),
    jsonb_build_object('telegram_user_id', p_new_telegram_user_id)
  );
  return 'transferred';
exception
  when unique_violation then
    return 'telegram_already_linked';
end;
$$;

revoke all on function public.admin_release_x_account(bigint, text, text)
  from public, anon, authenticated;
revoke all on function public.admin_transfer_x_account(bigint, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.admin_release_x_account(bigint, text, text)
  to service_role;
grant execute on function public.admin_transfer_x_account(bigint, text, bigint, text)
  to service_role;

commit;
