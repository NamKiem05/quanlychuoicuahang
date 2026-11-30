-- Several order windows per day (e.g. 10:00–14:00 and 17:00–22:00 for a store closed after lunch).
--
-- stores.order_hours stays a 7-entry array (index 0 = Sunday, Vietnam time). Each day is now:
--   null                      closed that day
--   [[open, close], ...]      1–3 windows, minutes since midnight (0–1439), open <> close;
--                             close < open means the window runs past midnight
-- The previous single-window form [open, close] is still accepted, so lists saved before this
-- migration (and by code deployed before it) keep working; the app now saves the new form.
begin;

-- Windows of one day entry as rows, accepting both the legacy pair and the list of pairs.
create function public.store_order_day_windows(day_entry jsonb)
returns table(opens integer, closes integer)
language sql immutable set search_path = '' as $$
  select (w->>0)::integer, (w->>1)::integer
  from jsonb_array_elements(
    case
      when day_entry is null or jsonb_typeof(day_entry) <> 'array' then '[]'::jsonb
      when jsonb_typeof(day_entry->0) = 'number' then jsonb_build_array(day_entry)
      else day_entry
    end
  ) as w;
$$;

create or replace function public.valid_store_order_hours(schedule jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  day_entry jsonb;
  windows jsonb;
  pair jsonb;
begin
  if jsonb_typeof(schedule) <> 'array' or jsonb_array_length(schedule) <> 7 then return false; end if;
  for day_entry in select value from jsonb_array_elements(schedule) loop
    if day_entry = 'null'::jsonb then continue; end if;
    if jsonb_typeof(day_entry) <> 'array' or jsonb_array_length(day_entry) = 0 then return false; end if;
    -- Legacy single window [open, close] or a list of 1–3 windows.
    windows := case when jsonb_typeof(day_entry->0) = 'number' then jsonb_build_array(day_entry) else day_entry end;
    if jsonb_array_length(windows) > 3 then return false; end if;
    for pair in select value from jsonb_array_elements(windows) loop
      if jsonb_typeof(pair) <> 'array' or jsonb_array_length(pair) <> 2 then return false; end if;
      if jsonb_typeof(pair->0) <> 'number' or jsonb_typeof(pair->1) <> 'number'
         or (pair->>0) !~ '^[0-9]{1,4}$' or (pair->>1) !~ '^[0-9]{1,4}$' then
        return false;
      end if;
      if (pair->>0)::integer >= 1440 or (pair->>1)::integer >= 1440 or pair->0 = pair->1 then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;

-- Orders are accepted when the current Vietnam time falls in any window of today, or in the
-- after-midnight part of a window that started yesterday.
create or replace function public.enforce_store_order_hours()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  schedule jsonb;
  local_time timestamp := clock_timestamp() at time zone 'Asia/Ho_Chi_Minh';
  weekday integer := extract(dow from local_time)::integer;
  minute integer := extract(hour from local_time)::integer * 60 + extract(minute from local_time)::integer;
begin
  select s.order_hours into schedule from public.stores s where s.id = new.store_id;
  if schedule is null then return new; end if;

  if exists (
    select 1 from public.store_order_day_windows(schedule->weekday) w
    where w.opens <= minute and (w.opens > w.closes or minute < w.closes)
  ) or exists (
    select 1 from public.store_order_day_windows(schedule->((weekday + 6) % 7)) w
    where w.opens > w.closes and minute < w.closes
  ) then
    return new;
  end if;

  raise exception 'store is outside order hours' using errcode = 'P0001';
end;
$$;

-- store_order_day_windows reads no table, so it stays callable by every role: the order-hours
-- trigger runs with the privileges of whoever inserts the order.

commit;
