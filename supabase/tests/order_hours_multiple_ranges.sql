-- Run only on GrowDesk Test after 202611300004_order_hours_multiple_ranges.sql; changes nothing.
-- Checks the schedule validator and the window helper used by the order-hours trigger.
do $$
begin
  -- Accepted: closed days, the legacy single window, 1–3 windows, a window past midnight.
  if not public.valid_store_order_hours('[null,[480,1260],[[600,840],[1020,1320]],[[1080,120]],null,null,null]') then
    raise exception 'valid schedule was rejected';
  end if;
  -- Rejected: 4 windows, open = close, minute out of range, wrong day count, empty day list.
  if public.valid_store_order_hours('[[[1,2],[3,4],[5,6],[7,8]],null,null,null,null,null,null]') then raise exception 'four windows accepted'; end if;
  if public.valid_store_order_hours('[[[600,600]],null,null,null,null,null,null]') then raise exception 'open = close accepted'; end if;
  if public.valid_store_order_hours('[[[600,1440]],null,null,null,null,null,null]') then raise exception 'minute 1440 accepted'; end if;
  if public.valid_store_order_hours('[null,null,null]') then raise exception 'three days accepted'; end if;
  if public.valid_store_order_hours('[[],null,null,null,null,null,null]') then raise exception 'empty day accepted'; end if;

  -- The helper reads both formats the same way.
  if (select count(*) from public.store_order_day_windows('[480,1260]')) <> 1
     or (select count(*) from public.store_order_day_windows('[[600,840],[1020,1320]]')) <> 2
     or (select count(*) from public.store_order_day_windows('null')) <> 0 then
    raise exception 'store_order_day_windows returned the wrong windows';
  end if;
end $$;
