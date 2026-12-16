-- Discount codes a store chooses to show in the customer app.
--
-- Codes stay secret by default: checkout limits failed attempts so codes can't be guessed, and a
-- store may hand some codes only to regulars. A store now ticks "Hiện trên app khách hàng" on a
-- code to publish it; only those codes are listed, and only while they can actually be used.

alter table public.store_promotions
  add column if not exists is_public boolean not null default false;

comment on column public.store_promotions.is_public is
  'Shown to customers in the app (get_public_store_promotions). Off by default: codes are secret.';

-- Staff may set it when creating a code and change it later, like is_active. RLS is unchanged:
-- only members of the store (with the promotions feature) can write their own rows.
grant insert (is_public) on public.store_promotions to authenticated;
grant update (is_public) on public.store_promotions to authenticated;

-- Published codes that work today: active, started, not expired, not used up, at a store that is
-- open for orders and whose plan includes promotions. Read-only and public, like the menu.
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
    and public.merchant_plan_has_feature(s.id, 'promotions')
    and (requested_store_slug is null or s.slug = lower(trim(requested_store_slug)))
  order by
    case when p.discount_type = 'percent' then p.discount_value else 0 end desc,
    p.discount_value desc,
    p.created_at desc
  limit 200;
$$;

revoke all on function public.get_public_store_promotions(text) from public;
grant execute on function public.get_public_store_promotions(text) to anon, authenticated;
