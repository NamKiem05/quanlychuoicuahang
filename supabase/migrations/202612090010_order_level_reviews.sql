-- One review per order instead of one per dish (decided 2026-12-09): the guest rates the whole order
-- once, may write a comment, and may tap the dishes they liked. Dish cards then show how many guests
-- liked each dish. Builds on 202612090009 (reviews publish at once; stores reply or report).
-- Re-runnable.

alter table public.reviews add column if not exists order_id uuid references public.orders(id) on delete restrict;
alter table public.reviews alter column order_item_id drop not null;
alter table public.reviews alter column product_name_snapshot drop not null;

update public.reviews as r
set order_id = oi.order_id
from public.order_items as oi
where oi.id = r.order_item_id and r.order_id is null;

-- Dishes a guest liked in the order they reviewed.
create table if not exists public.review_liked_items (
  review_id uuid not null references public.reviews(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  store_id uuid not null references public.stores(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  product_name_snapshot text not null,
  created_at timestamptz not null default now(),
  primary key (review_id, order_item_id)
);
create index if not exists review_liked_items_store_product_idx on public.review_liked_items (store_id, product_id);

-- Older per-dish reviews: keep the first one of each order for the whole order, and turn every dish
-- rated 4 or 5 into a liked dish. (Production had no reviews when this ran; only test data moves.)
insert into public.review_liked_items (review_id, order_item_id, store_id, product_id, product_name_snapshot)
select keep.id, r.order_item_id, r.store_id, r.product_id, coalesce(r.product_name_snapshot, oi.product_name_snapshot)
from public.reviews as r
join public.order_items as oi on oi.id = r.order_item_id
cross join lateral (
  select k.id from public.reviews as k where k.order_id = r.order_id order by k.created_at, k.id limit 1
) as keep
where r.order_item_id is not null and r.rating >= 4
on conflict do nothing;

delete from public.reviews as r
where r.order_id is not null
  and r.id <> (select k.id from public.reviews as k where k.order_id = r.order_id order by k.created_at, k.id limit 1);

update public.reviews
set order_item_id = null, product_id = null, product_name_snapshot = null
where order_item_id is not null;

alter table public.reviews alter column order_id set not null;
create unique index if not exists reviews_order_id_key on public.reviews (order_id);

-- Liked dishes are public with their review. Guests get their own policy: anon may not run
-- has_platform_permission, and a policy that calls it would fail every guest read.
alter table public.review_liked_items enable row level security;
drop policy if exists review_liked_items_read on public.review_liked_items;
drop policy if exists review_liked_items_read_public on public.review_liked_items;
drop policy if exists review_liked_items_read_staff on public.review_liked_items;
create policy review_liked_items_read_public on public.review_liked_items for select to anon, authenticated
  using (exists (
    select 1 from public.reviews as r
    where r.id = review_liked_items.review_id and r.status = 'published'
  ));
create policy review_liked_items_read_staff on public.review_liked_items for select to authenticated
  using (exists (
    select 1 from public.reviews as r
    where r.id = review_liked_items.review_id
      and ((select public.has_store_role(r.store_id))
        or (select public.has_platform_permission('content.manage')))
  ));
revoke all on public.review_liked_items from anon, authenticated;
grant select on public.review_liked_items to anon, authenticated;

-- Guest review of a completed order: rating, optional comment, optional liked dishes of that order.
drop function if exists public.create_guest_review(text, text, uuid, integer, text);

create or replace function public.create_guest_review(
  requested_public_code text,
  requested_customer_phone text,
  requested_rating integer,
  requested_body text,
  requested_liked_item_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_store_id uuid;
  v_customer_name text;
  v_body text;
  v_liked uuid[] := coalesce(requested_liked_item_ids, '{}');
  v_review_id uuid;
begin
  if requested_public_code is null or length(trim(requested_public_code)) not between 1 and 40
    or requested_rating is null or requested_rating not between 1 and 5
    or cardinality(v_liked) > 50 then
    raise exception 'invalid review' using errcode = '22023';
  end if;

  v_body := trim(coalesce(requested_body, ''));
  if length(v_body) > 1000 then
    raise exception 'review is too long' using errcode = '22023';
  end if;

  select o.id, o.store_id, o.customer_name
    into v_order_id, v_store_id, v_customer_name
  from public.orders as o
  where o.public_code = upper(trim(requested_public_code))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
      regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
    and o.status = 'completed'
  for update;

  if not found then
    raise exception 'completed order not found' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.reviews where order_id = v_order_id) then
    raise exception 'order already reviewed' using errcode = '23505';
  end if;

  if exists (
    select 1 from unnest(v_liked) as liked(id)
    where not exists (select 1 from public.order_items as oi where oi.id = liked.id and oi.order_id = v_order_id)
  ) then
    raise exception 'liked dish is not in this order' using errcode = '22023';
  end if;

  insert into public.reviews (store_id, order_id, display_name, rating, body, status)
  values (v_store_id, v_order_id, v_customer_name, requested_rating, v_body, 'published')
  returning id into v_review_id;

  insert into public.review_liked_items (review_id, order_item_id, store_id, product_id, product_name_snapshot)
  select v_review_id, oi.id, oi.store_id, oi.product_id, oi.product_name_snapshot
  from public.order_items as oi
  where oi.order_id = v_order_id and oi.id = any (v_liked)
  on conflict do nothing;

  return jsonb_build_object('id', v_review_id, 'status', 'published');
end;
$$;

revoke all on function public.create_guest_review(text, text, integer, text, uuid[]) from public, anon, authenticated;
grant execute on function public.create_guest_review(text, text, integer, text, uuid[]) to anon, authenticated;

-- How many guests liked each dish, for the dish cards (published reviews only).
create or replace function public.get_public_dish_likes(target_store uuid)
returns table (product_id uuid, likes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.product_id, count(*)::integer
  from public.review_liked_items as l
  join public.reviews as r on r.id = l.review_id
  join public.stores as s on s.id = l.store_id
  where l.store_id = target_store and s.status = 'active' and r.status = 'published' and l.product_id is not null
  group by l.product_id;
$$;

revoke all on function public.get_public_dish_likes(uuid) from public, anon, authenticated;
grant execute on function public.get_public_dish_likes(uuid) to anon, authenticated;

-- The guest order page gets the order's review (rating, comment, liked dishes, the store's reply).
create or replace function public.track_guest_order(
  requested_public_code text,
  requested_customer_phone text
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'public_code', o.public_code,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'status', o.status,
    'store_name', s.name,
    'created_at', o.created_at,
    'total_vnd', o.total_vnd,
    'promotion_code', o.promotion_code,
    'discount_vnd', o.discount_vnd,
    'fulfillment', o.fulfillment,
    'estimated_ready_at', o.estimated_ready_at,
    'delivery_address', o.delivery_address,
    'delivery_distance_m', o.delivery_distance_m,
    'delivery_fee_vnd', o.delivery_fee_vnd,
    'payment_method', o.payment_method,
    'payment_status', o.payment_status,
    'payment_reference', o.payment_reference,
    'payment_bank_code', o.payment_bank_code,
    'payment_bank_name', o.payment_bank_name,
    'payment_account_number', o.payment_account_number,
    'payment_account_name', o.payment_account_name,
    'refund_amount_vnd', o.refund_amount_vnd,
    'refunded_at', o.refunded_at,
    'cancellation_request_status', o.cancellation_request_status,
    'cancellation_request_reason', o.cancellation_request_reason,
    'cancellation_requested_at', o.cancellation_requested_at,
    'cancellation_decided_at', o.cancellation_decided_at,
    'customer_cancelled_at', o.customer_cancelled_at,
    'customer_cancel_reason', o.customer_cancel_reason,
    'status_times', coalesce((
      select jsonb_object_agg(e.new_value, e.reached_at)
      from (
        select ev.new_value, min(ev.created_at) as reached_at
        from public.store_order_events as ev
        where ev.order_id = o.id and ev.store_id = o.store_id and ev.event_type = 'status' and ev.new_value is not null
        group by ev.new_value
      ) as e
    ), '{}'::jsonb),
    'review', (
      select jsonb_build_object(
        'rating', r.rating,
        'body', r.body,
        'status', r.status,
        'owner_reply', r.owner_reply,
        'liked_item_ids', coalesce((select jsonb_agg(l.order_item_id) from public.review_liked_items as l where l.review_id = r.id), '[]'::jsonb)
      )
      from public.reviews as r
      where r.order_id = o.id
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'order_item_id', oi.id,
        'name', oi.product_name_snapshot,
        'quantity', oi.quantity,
        'unit_price_vnd', oi.unit_price_snapshot_vnd,
        'image_url', p.image_url
      ) order by oi.created_at)
      from public.order_items as oi
      left join public.products as p on p.id = oi.product_id and p.store_id = oi.store_id
      where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders as o
  join public.stores as s on s.id = o.store_id
  where (not exists (
    select 1 from public.business_categories c
    where c.id = s.business_category_id and c.merchandise_mode = 'retail'
  ) or (auth.uid() is not null and o.customer_user_id = auth.uid()))
    and o.public_code = upper(trim(coalesce(requested_public_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
      regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
  limit 1;
$$;
