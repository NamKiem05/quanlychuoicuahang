-- A customer deletes their own account from the app (required by Google Play and the App Store
-- for apps that create accounts).
--
-- Deleted: the sign-in (auth.users) and, by cascade, the profile, saved addresses, favourites,
-- viewed stores and recorded interactions. Kept: orders the stores need for their records; they
-- are only unlinked from the account (customer_user_id becomes null), so the person can no longer
-- see them and nothing ties them back to a sign-in.
--
-- Accounts that run or work for a store, or work for GrowDesk, are refused: deleting them would
-- break the store or the audit trail, and they are closed from the web with support.

create function public.delete_my_customer_account(p_confirm text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if public.growdesk_mfa_pending() then
    raise exception 'second factor required' using errcode = '42501';
  end if;
  -- The app sends this exact phrase after the customer typed it, so a stray call cannot delete.
  if p_confirm is distinct from 'XOA TAI KHOAN' then
    raise exception 'confirmation required' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_members m where m.user_id = uid)
     or exists (select 1 from public.stores s where s.created_by = uid or s.billing_owner_id = uid)
     or exists (select 1 from public.platform_admins a where a.user_id = uid)
     or exists (select 1 from public.platform_staff_roles r where r.user_id = uid) then
    raise exception 'merchant or staff account' using errcode = 'P0001', hint = 'merchant';
  end if;

  update public.orders set customer_user_id = null where customer_user_id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_customer_account(text) from public, anon;
grant execute on function public.delete_my_customer_account(text) to authenticated;

comment on function public.delete_my_customer_account(text) is
  'Customer self-service account deletion from GrowDesk Mobile. Refuses store and GrowDesk staff accounts.';
