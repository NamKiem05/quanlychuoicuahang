-- Cash shifts, part 4 (decided 2026-12-06): the owner's shift management page (/dashboard/shift-management).
--   closed_by: who closed the shift. Null or the member: closed by the member; the owner: "chốt hộ",
--     when a member left without closing. Then the owner counts the drawer and must give a reason.
--   received_at / received_by: the owner confirms receiving the cash handed over at closing (counted
--     minus kept; since 2026-12-06 every shift hands over all its cash). A shift the owner closes is
--     received at once: the owner counted it.
--   store_owner_close_cash_shift(...) and store_receive_cash_shift(...): owner only, checked here.
-- Needs 202612060007_cash_shift_spending_handover.sql. Rerunning: safe.
begin;

alter table public.store_cash_shifts
  add column if not exists closed_by uuid references auth.users(id) on delete set null,
  add column if not exists received_at timestamptz,
  add column if not exists received_by uuid references auth.users(id) on delete set null;

alter table public.store_cash_shifts drop constraint if exists store_cash_shifts_received_after_close;
alter table public.store_cash_shifts add constraint store_cash_shifts_received_after_close
  check (received_at is null or closed_at is not null);

create index if not exists store_cash_shifts_waiting_receipt_idx
  on public.store_cash_shifts(store_id, closed_at desc) where closed_at is not null and received_at is null;

/**
 * The owner closes a member's open shift (the member left without closing): cash counted by the owner,
 * cash spent with its reason, and the reason for closing on their behalf (required). Nothing is kept
 * for the next shift and the cash counts as received by the owner.
 */
create or replace function public.store_owner_close_cash_shift(
  p_shift uuid, p_counted_cash bigint, p_spent_cash bigint, p_spent_note text, p_note text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.store_cash_shifts; t record; v_now timestamptz := now(); v_expected bigint;
begin
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash > 10000000000
    or p_spent_cash is null or p_spent_cash < 0 or p_spent_cash > 1000000000 then
    raise exception 'invalid amount' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 500 or char_length(coalesce(p_spent_note, '')) > 200 then
    raise exception 'invalid note' using errcode = '22023';
  end if;
  if btrim(coalesce(p_note, '')) = '' then raise exception 'closing needs a reason' using errcode = '22023'; end if;
  if p_spent_cash > 0 and btrim(coalesce(p_spent_note, '')) = '' then
    raise exception 'spending needs a reason' using errcode = '22023';
  end if;
  select * into s from public.store_cash_shifts where id = p_shift for update;
  if s.id is null or not public.has_store_role(s.store_id, array['owner']::public.store_member_role[]) then
    raise exception 'shift not found' using errcode = 'P0002';
  end if;
  if s.closed_at is not null then raise exception 'shift already closed' using errcode = '22023'; end if;
  select * into t from public.cash_shift_totals(s.store_id, s.user_id, s.opened_at, v_now);
  if p_spent_cash > s.opening_cash_vnd + t.cash_vnd then
    raise exception 'spending above the cash of the shift' using errcode = '22023';
  end if;
  v_expected := s.opening_cash_vnd + t.cash_vnd - p_spent_cash;
  update public.store_cash_shifts set
    closed_at = v_now, closed_by = auth.uid(),
    cash_collected_vnd = t.cash_vnd, cash_orders = t.cash_orders,
    transfer_collected_vnd = t.transfer_vnd, transfer_orders = t.transfer_orders,
    unrecorded_vnd = t.unrecorded_vnd,
    cash_spent_vnd = p_spent_cash, spent_note = btrim(coalesce(p_spent_note, '')),
    expected_cash_vnd = v_expected,
    counted_cash_vnd = p_counted_cash,
    kept_cash_vnd = 0,
    note = btrim(p_note),
    received_at = v_now, received_by = auth.uid()
  where id = s.id;
  return jsonb_build_object('expected_cash_vnd', v_expected, 'counted_cash_vnd', p_counted_cash);
end;
$$;

/** The owner confirms receiving the cash handed over by a closed shift. Once only. */
create or replace function public.store_receive_cash_shift(p_shift uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.store_cash_shifts;
begin
  select * into s from public.store_cash_shifts where id = p_shift for update;
  if s.id is null or not public.has_store_role(s.store_id, array['owner']::public.store_member_role[]) then
    raise exception 'shift not found' using errcode = 'P0002';
  end if;
  if s.closed_at is null then raise exception 'shift still open' using errcode = '22023'; end if;
  if s.received_at is not null then raise exception 'already received' using errcode = '22023'; end if;
  update public.store_cash_shifts set received_at = now(), received_by = auth.uid() where id = s.id;
end;
$$;

revoke all on function public.store_owner_close_cash_shift(uuid, bigint, bigint, text, text),
  public.store_receive_cash_shift(uuid) from public, anon, authenticated;
grant execute on function public.store_owner_close_cash_shift(uuid, bigint, bigint, text, text),
  public.store_receive_cash_shift(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): drop function public.store_owner_close_cash_shift(uuid, bigint, bigint, text, text),
--   public.store_receive_cash_shift(uuid);
--   drop index public.store_cash_shifts_waiting_receipt_idx;
--   alter table public.store_cash_shifts drop constraint store_cash_shifts_received_after_close,
--   drop column received_by, drop column received_at, drop column closed_by;
