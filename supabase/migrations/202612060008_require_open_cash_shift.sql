-- Cash shifts, part 3 (decided 2026-12-06): staff take money only during an open shift.
--   Money is counted in a shift from the orders the member marked paid between opening and closing
--   (cash_shift_totals). Money taken outside a shift belonged to no shift and could go missing unseen,
--   so a store member other than the owner can no longer mark an order paid without an open shift of
--   their own in that store: confirming a transfer, completing an unpaid cash order (pickup or
--   delivery) and settling a table bill. The owner receives the money handed over and needs no shift.
--   Kitchen and waiters are not affected: they never mark an order paid.
--   Automatic confirmations (SePay webhook, payment_confirmed_by null) and changes made by the service
--   role (auth.uid() null) are not affected.
-- Error: 'cash shift required' (P0001); the app shows "Bạn cần mở ca trước khi thu tiền".
-- Needs 202612060006_store_cash_shifts.sql. Rerunning: safe.
begin;

create or replace function public.require_open_cash_shift_for_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_status = 'paid'
    and old.payment_status is distinct from 'paid'
    and auth.uid() is not null
    and new.payment_confirmed_by = auth.uid()
    -- Staff members only: the owner (role 'owner') needs no shift.
    and public.has_store_role(new.store_id, array['staff']::public.store_member_role[])
    and not exists (
      select 1 from public.store_cash_shifts s
      where s.store_id = new.store_id and s.user_id = auth.uid() and s.closed_at is null
    ) then
    raise exception 'cash shift required' using errcode = 'P0001',
      hint = 'Open a cash shift before taking money for an order.';
  end if;
  return new;
end;
$$;

revoke all on function public.require_open_cash_shift_for_payment() from public, anon, authenticated;

-- Named to fire after orders_mark_cash_paid_on_completion (BEFORE triggers run in name order), which
-- marks a completed cash order paid and records who completed it.
drop trigger if exists orders_require_open_cash_shift on public.orders;
create trigger orders_require_open_cash_shift
  before update on public.orders
  for each row
  execute function public.require_open_cash_shift_for_payment();

commit;

-- Rollback (by hand): drop trigger orders_require_open_cash_shift on public.orders;
--   drop function public.require_open_cash_shift_for_payment();
