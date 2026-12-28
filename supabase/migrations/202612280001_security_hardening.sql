-- Security hardening after the 2026-12-28 review.
--
-- 1. Refund account: written once. Anyone who knows the order code and phone (a shipper, a staff member,
--    someone who saw the bill) could replace the guest's account with their own until the owner refunded.
--    Now the first account stays; a second submit fails with 'refund account locked' (55000) and the guest
--    calls the store to change it. The owner can still refund to another account after the call: the QR is
--    a convenience, the receipt photo is the record.
-- 2. anon (no sign-in) keeps only SELECT on four tables that had INSERT/UPDATE/DELETE/TRUNCATE table grants.
--    RLS already blocked the writes; this removes the grant itself, so a loose policy added later cannot open
--    them. authenticated keeps its grants: owners and admins write through RLS policies.
--
-- Rerunning: safe (create or replace, revoke).

begin;

create or replace function public.save_order_refund_account(p_order public.orders, p_holder text, p_account text, p_bank text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_holder text := regexp_replace(upper(btrim(coalesce(p_holder, ''))), '\s+', ' ', 'g');
  v_account text := regexp_replace(coalesce(p_account, ''), '[\s.-]', '', 'g');
  v_bank text := upper(btrim(coalesce(p_bank, '')));
begin
  if char_length(v_holder) not between 2 and 50 or v_holder !~ '^[A-Z]+( [A-Z]+)*$'
    or v_account !~ '^[0-9]{6,19}$' or v_bank !~ '^[A-Z0-9]{2,20}$' then
    raise exception 'invalid refund account' using errcode = '22023';
  end if;
  insert into public.order_refund_accounts (order_id, store_id, holder_name, account_number, account_last4, bank_code)
  values (p_order.id, p_order.store_id, v_holder, v_account, right(v_account, 4), v_bank)
  on conflict (order_id) do nothing;
  if not found then
    raise exception 'refund account locked' using errcode = '55000';
  end if;
  return jsonb_build_object('holder_name', v_holder, 'bank_code', v_bank, 'account_last4', right(v_account, 4), 'submitted_at', now());
end;
$$;
revoke all on function public.save_order_refund_account(public.orders, text, text, text) from public, anon, authenticated;

revoke insert, update, delete, truncate, references, trigger on table
  public.platform_general_settings, public.platform_payment_settings, public.store_brands, public.store_payment_methods
  from anon;

commit;

notify pgrst, 'reload schema';

-- Undo:
--   rerun save_order_refund_account of 202612270001 (on conflict do update);
--   the anon write grants are not needed by the app and should stay revoked.
