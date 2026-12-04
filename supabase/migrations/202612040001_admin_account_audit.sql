-- Admin › Tài khoản: an audit trail of what platform admins do to regular accounts.
--
-- admin_account_audit: one row per admin action on an account (created, profile updated, suspended,
-- reactivated). Written by the server (service role) after the action, with the admin and the
-- target's e-mail copied at that time so the history stays readable after an account is deleted.
-- Platform admins can read it; nobody can write or change it from the client.
begin;

create table public.admin_account_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users (id) on delete set null,
  actor_email text check (char_length(actor_email) <= 254),
  target_user_id uuid not null,
  target_email text check (char_length(target_email) <= 254),
  action text not null check (action in ('created', 'profile_updated', 'suspended', 'reactivated')),
  occurred_at timestamptz not null default now()
);
create index admin_account_audit_target_idx on public.admin_account_audit (target_user_id, occurred_at desc);
create index admin_account_audit_time_idx on public.admin_account_audit (occurred_at desc, id);

alter table public.admin_account_audit enable row level security;
-- Supabase grants every privilege on new tables to service_role by default: take back update and
-- delete so that recorded actions cannot be rewritten, even by the server.
revoke all on public.admin_account_audit from public, anon, authenticated, service_role;
grant select on public.admin_account_audit to authenticated;
grant select, insert on public.admin_account_audit to service_role;
create policy admin_account_audit_read on public.admin_account_audit for select to authenticated
  using ((select public.is_platform_admin()));

commit;
