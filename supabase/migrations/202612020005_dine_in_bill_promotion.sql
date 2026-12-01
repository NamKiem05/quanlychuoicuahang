-- Dine-in: a promotion code applied to the whole table bill when the staff takes payment.
--
-- A table bill is several order rounds. A code applied per round could be used again on every round
-- (a fixed discount split over rounds) and would test the minimum against a single round, so the code
-- applies once, to the bill: same checks as online orders (active, dates, usage limit, minimum) on the
-- bill subtotal, one use counted, and the discount spread over the rounds in proportion to their
-- subtotal (the largest round takes the rounding). Each round keeps the order rules:
-- total = subtotal + delivery fee - discount, and a code only on rounds with a discount > 0.
-- The code, the discount and the payment are written in one transaction.
-- Coupon codes are a plan feature (merchant_plan_has_feature 'promotions'), as in the dashboard.
begin;

drop function public.store_settle_table_bill(uuid, uuid, uuid[]);

create function public.store_settle_table_bill(
  p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_promotion_code text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_requested integer := cardinality(array(select distinct unnest(p_order_ids)));
  v_code text := upper(btrim(coalesce(p_promotion_code, '')));
  v_today date := timezone('Asia/Ho_Chi_Minh', now())::date;
  v_found integer;
  v_unpaid integer;
  v_subtotal bigint;
  v_promotion public.store_promotions%rowtype;
  v_discount bigint := 0;
  v_applied bigint := 0;
  v_left bigint;
  v_share bigint;
  v_round record;
  v_index integer := 0;
begin
  if not public.has_store_role(p_store_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_order_ids is null or v_requested not between 1 and 100 then
    raise exception 'invalid bill' using errcode = '22023';
  end if;

  perform 1 from public.orders
  where store_id = p_store_id and id = any (p_order_ids)
  order by id
  for update;

  select count(*), count(*) filter (where payment_status <> 'paid'), coalesce(sum(subtotal_vnd), 0)
  into v_found, v_unpaid, v_subtotal
  from public.orders
  where store_id = p_store_id and table_id = p_table_id and fulfillment = 'dine_in'
    and id = any (p_order_ids) and status not in ('cancelled', 'rejected');
  if v_found <> v_requested then
    raise exception 'table bill changed' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where store_id = p_store_id and id = any (p_order_ids) and status = 'pending') then
    raise exception 'table bill has unconfirmed orders' using errcode = '22023';
  end if;

  -- The same bill sent again after it was paid (double click) changes nothing.
  if v_unpaid = 0 then
    return jsonb_build_object('orders', v_found, 'newly_paid', 0, 'subtotal_vnd', v_subtotal,
      'discount_vnd', (select coalesce(sum(discount_vnd), 0) from public.orders where store_id = p_store_id and id = any (p_order_ids)),
      'total_vnd', (select coalesce(sum(total_vnd), 0) from public.orders where store_id = p_store_id and id = any (p_order_ids)));
  end if;

  if v_code <> '' then
    if v_unpaid <> v_found
      or exists (select 1 from public.orders where store_id = p_store_id and id = any (p_order_ids) and promotion_code is not null) then
      raise exception 'table bill changed' using errcode = '22023';
    end if;
    if not public.merchant_plan_has_feature(p_store_id, 'promotions') then
      raise exception 'promotions not in plan' using errcode = '42501';
    end if;
    if v_code !~ '^[A-Z0-9][A-Z0-9-]{2,23}$' then
      raise exception 'promotion is unavailable' using errcode = '22023';
    end if;

    select * into v_promotion from public.store_promotions
    where store_id = p_store_id and code = v_code
    for update;
    if not found
      or not v_promotion.is_active
      or v_promotion.starts_on > v_today
      or (v_promotion.ends_on is not null and v_promotion.ends_on < v_today)
      or (v_promotion.usage_limit is not null and v_promotion.usage_count >= v_promotion.usage_limit)
      or v_subtotal < v_promotion.minimum_subtotal_vnd
      or v_subtotal <= 0 then
      raise exception 'promotion is unavailable' using errcode = '22023';
    end if;

    -- Same formula as create_guest_order_with_promotion, on the bill subtotal.
    if v_promotion.discount_type = 'percent' then
      v_discount := greatest(1::bigint, floor(v_subtotal::numeric * v_promotion.discount_value::numeric / 100)::bigint);
    else
      v_discount := least(v_subtotal, v_promotion.discount_value);
    end if;
    v_discount := least(v_subtotal, v_discount);

    -- Proportional shares, smallest rounds first; the largest round takes what rounding left.
    v_left := v_discount;
    for v_round in
      select id, subtotal_vnd from public.orders
      where store_id = p_store_id and id = any (p_order_ids)
      order by subtotal_vnd, created_at, id
    loop
      v_index := v_index + 1;
      v_share := case when v_index = v_found then v_left
        else floor(v_discount::numeric * v_round.subtotal_vnd / v_subtotal)::bigint end;
      v_share := least(v_share, v_round.subtotal_vnd, v_left);
      v_left := v_left - v_share;
      v_applied := v_applied + v_share;
      if v_share > 0 then
        update public.orders
        set promotion_code = v_code, discount_vnd = v_share, total_vnd = subtotal_vnd + delivery_fee_vnd - v_share
        where id = v_round.id;
      end if;
    end loop;

    update public.store_promotions set usage_count = usage_count + 1 where id = v_promotion.id;
  end if;

  update public.orders
  set payment_status = 'paid', payment_confirmed_at = now(), payment_confirmed_by = auth.uid(),
      payment_confirmation_source = 'manual'
  where store_id = p_store_id and id = any (p_order_ids) and payment_status <> 'paid';

  return jsonb_build_object('orders', v_found, 'newly_paid', v_unpaid, 'subtotal_vnd', v_subtotal,
    'discount_vnd', v_applied, 'promotion_code', nullif(v_code, ''),
    'total_vnd', (select coalesce(sum(total_vnd), 0) from public.orders where store_id = p_store_id and id = any (p_order_ids)));
end;
$$;

revoke all on function public.store_settle_table_bill(uuid, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.store_settle_table_bill(uuid, uuid, uuid[], text) to authenticated;

notify pgrst, 'reload schema';
commit;
