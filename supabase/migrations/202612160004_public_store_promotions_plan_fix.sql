-- Fix get_public_store_promotions (202612160003) listing nothing for customers.
--
-- It filtered stores with merchant_plan_has_feature(), which goes through store_plan_features():
-- that one answers only for members of the store and returns no features for anyone else, so for
-- a customer every store looked like it had no promotions plan. The plan rule is repeated here
-- without the membership check: stores without a billing owner keep every feature; otherwise the
-- owner's current plan must include 'promotions'. Nothing else changes.

create or replace function public.get_public_store_promotions(requested_store_slug text default null)
returns table (
  id uuid,
  store_id uuid,
  store_slug text,
  store_name text,
  store_logo_url text,
  code text,
  discount_type text,
  discount_value bigint,
  minimum_subtotal_vnd bigint,
  ends_on date,
  remaining integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    s.id,
    s.slug,
    s.name,
    s.logo_url,
    p.code,
    p.discount_type,
    p.discount_value,
    p.minimum_subtotal_vnd,
    p.ends_on,
    case when p.usage_limit is null then null else p.usage_limit - p.usage_count end
  from public.store_promotions as p
  join public.stores as s on s.id = p.store_id
  where p.is_public = true
    and p.is_active = true
    and p.starts_on <= timezone('Asia/Ho_Chi_Minh', now())::date
    and (p.ends_on is null or p.ends_on >= timezone('Asia/Ho_Chi_Minh', now())::date)
    and (p.usage_limit is null or p.usage_count < p.usage_limit)
    and s.status = 'active'
    and s.accepts_orders = true
    and (
      s.billing_owner_id is null
      or 'promotions' = any(coalesce((
        select sp.features from public.service_plans as sp
        where sp.code = public.merchant_current_plan(s.billing_owner_id)
      ), '{}'::text[]))
    )
    and (requested_store_slug is null or s.slug = lower(trim(requested_store_slug)))
  order by
    case when p.discount_type = 'percent' then p.discount_value else 0 end desc,
    p.discount_value desc,
    p.created_at desc
  limit 200;
$$;

revoke all on function public.get_public_store_promotions(text) from public;
grant execute on function public.get_public_store_promotions(text) to anon, authenticated;
