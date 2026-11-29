begin;

-- The PostgREST pre-request guard runs for every role. Postgres checks EXECUTE
-- on every function in an expression when the expression is initialized, before
-- AND short-circuits, so `current_user = 'authenticated' and
-- growdesk_session_is_active()` failed with 42501 for anon and service_role.
-- Return early in a separate statement so other roles never reach that call.
create or replace function public.growdesk_postgrest_session_guard()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return;
  end if;
  if public.growdesk_session_is_active() is not true then
    raise exception 'GrowDesk session expired' using errcode = 'PT401';
  end if;
end;
$$;

-- create or replace keeps the existing ACL; restate it so this file is self-contained.
revoke all on function public.growdesk_postgrest_session_guard() from public, anon, authenticated, service_role;
grant execute on function public.growdesk_postgrest_session_guard() to anon, authenticated, service_role;

commit;
