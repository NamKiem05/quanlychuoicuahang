-- Cash shifts, part 2 (decided 2026-12-06): cash spent during the shift and the handover at closing.
--   cash_spent_vnd / spent_note: cash taken out of the drawer during the shift (a refund, a small
--     purchase), typed at closing with its reason. Expected cash = opening + cash collected - cash spent.
--   kept_cash_vnd: cash left in the drawer for the next shift; the rest (counted - kept) goes to the
--     store's safe. The next member who opens a shift sees it to check their own count.
-- store_close_cash_shift now takes these amounts (the 3-argument version of 202612060006 is replaced).
-- Needs 202612060006_store_cash_shifts.sql. Rerunning: safe.
begin;

alter table public.store_cash_shifts
  add column if not exists cash_spent_vnd bigint check (cash_spent_vnd between 0 and 1000000000),
  add column if not exists spent_note text not null default '' check (char_length(spent_note) <= 200),
  add column if not exists kept_cash_vnd bigint check (kept_cash_vnd >= 0);

alter table public.store_cash_shifts drop constraint if exists store_cash_shifts_kept_within_counted;
alter table public.store_cash_shifts add constraint store_cash_shifts_kept_within_counted
  check (kept_cash_vnd is null or (counted_cash_vnd is not null and kept_cash_vnd <= counted_cash_vnd));

drop function if exists public.store_close_cash_shift(uuid, bigint, text);

/**
 * Closes the caller's open shift: cash counted, cash spent during the shift (with its reason), cash kept
 * for the next shift, and a note. Totals and the expected cash are computed here and stored.
 */
create or replace function public.store_close_cash_shift(
  p_shift uuid, p_counted_cash bigint, p_spent_cash bigint, p_spent_note text, p_kept_cash bigint, p_note text default ''
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.store_cash_shifts; t record; v_now timestamptz := now(); v_expected bigint;
begin
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash > 10000000000
    or p_spent_cash is null or p_spent_cash < 0 or p_spent_cash > 1000000000
    or p_kept_cash is null or p_kept_cash < 0 or p_kept_cash > p_counted_cash then
    raise exception 'invalid amount' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 500 or char_length(coalesce(p_spent_note, '')) > 200 then
    raise exception 'invalid note' using errcode = '22023';
  end if;
  if p_spent_cash > 0 and btrim(coalesce(p_spent_note, '')) = '' then
    raise exception 'spending needs a reason' using errcode = '22023';
  end if;
  select * into s from public.store_cash_shifts where id = p_shift for update;
  if s.id is null or s.user_id is distinct from auth.uid() or not public.has_store_role(s.store_id) then
    raise exception 'shift not found' using errcode = 'P0002';
  end if;
  if s.closed_at is not null then raise exception 'shift already closed' using errcode = '22023'; end if;
  select * into t from public.cash_shift_totals(s.store_id, s.user_id, s.opened_at, v_now);
  if p_spent_cash > s.opening_cash_vnd + t.cash_vnd then
    raise exception 'spending above the cash of the shift' using errcode = '22023';
  end if;
  v_expected := s.opening_cash_vnd + t.cash_vnd - p_spent_cash;
  update public.store_cash_shifts set
    closed_at = v_now,
    cash_collected_vnd = t.cash_vnd, cash_orders = t.cash_orders,
    transfer_collected_vnd = t.transfer_vnd, transfer_orders = t.transfer_orders,
    unrecorded_vnd = t.unrecorded_vnd,
    cash_spent_vnd = p_spent_cash, spent_note = btrim(coalesce(p_spent_note, '')),
    expected_cash_vnd = v_expected,
    counted_cash_vnd = p_counted_cash,
    kept_cash_vnd = p_kept_cash,
    note = btrim(coalesce(p_note, ''))
  where id = s.id;
  return jsonb_build_object('cash_vnd', t.cash_vnd, 'expected_cash_vnd', v_expected,
    'counted_cash_vnd', p_counted_cash, 'kept_cash_vnd', p_kept_cash);
end;
$$;

/** Cash the last closed shift of the store left in the drawer (null if none), for whoever runs a shift. */
create or replace function public.store_last_kept_cash(p_store uuid)
returns table(kept_cash_vnd bigint, closed_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_run_cash_shift(p_store) then raise exception 'not authorized' using errcode = '42501'; end if;
  return query select s.kept_cash_vnd, s.closed_at from public.store_cash_shifts s
    where s.store_id = p_store and s.closed_at is not null and s.kept_cash_vnd is not null
    order by s.closed_at desc limit 1;
end;
$$;

revoke all on function public.store_close_cash_shift(uuid, bigint, bigint, text, bigint, text),
  public.store_last_kept_cash(uuid) from public, anon, authenticated;
grant execute on function public.store_close_cash_shift(uuid, bigint, bigint, text, bigint, text),
  public.store_last_kept_cash(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): restore store_close_cash_shift(uuid, bigint, text) from 202612060006, then
--   drop function public.store_close_cash_shift(uuid, bigint, bigint, text, bigint, text), public.store_last_kept_cash(uuid);
--   alter table public.store_cash_shifts drop constraint store_cash_shifts_kept_within_counted,
--   drop column kept_cash_vnd, drop column spent_note, drop column cash_spent_vnd;
