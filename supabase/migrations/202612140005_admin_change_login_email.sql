-- Admin changes the sign-in email of a store account whose owner lost the old mailbox (2026-12-14).
-- The admin page calls Supabase Auth (service role) to set the new, already confirmed email, then this
-- function to sign the account out everywhere: deleting its auth.sessions removes the refresh tokens
-- (ON DELETE CASCADE), and growdesk_session_status answers 'expired' to any access token still in use.
-- Only the server (service_role) may call it. The change is recorded in admin_account_audit.

create or replace function public.admin_revoke_user_sessions(target_user uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  removed integer;
begin
  delete from auth.sessions where user_id = target_user;
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.admin_revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_user_sessions(uuid) to service_role;

alter table public.admin_account_audit drop constraint if exists admin_account_audit_action_check;
alter table public.admin_account_audit add constraint admin_account_audit_action_check
  check (action = any (array['created', 'profile_updated', 'suspended', 'reactivated', 'mfa_removed', 'email_changed']));

-- Whether another account already signs in with this email (case-insensitive), so the admin page can
-- say so instead of Supabase Auth's generic error. Server only.
create or replace function public.admin_email_in_use(target_email text, except_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from auth.users u
    where lower(u.email) = lower(trim(target_email)) and u.id <> except_user
  );
$$;

revoke all on function public.admin_email_in_use(text, uuid) from public, anon, authenticated;
grant execute on function public.admin_email_in_use(text, uuid) to service_role;
