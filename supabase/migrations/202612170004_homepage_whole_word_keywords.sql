-- Fix for 202612170003: keywords matched inside words once accents are removed ("mì" -> "mi"
-- matched "Sữa chua mít"). Time slot keywords now match whole words; recent searches match the
-- start of a word ("pho" still finds "Phở bò"). Terms are regex-escaped.
begin;

create function public.homepage_term_match(p_name text, p_term text, p_whole boolean)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select coalesce(p_term, '') <> '' and public.vn_fold(p_name) ~ (
    '(^|[^a-z0-9])' || regexp_replace(public.vn_fold(p_term), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g')
    || case when p_whole then '($|[^a-z0-9])' else '' end);
$$;
revoke all on function public.homepage_term_match(text, text, boolean) from public, anon, authenticated;

create or replace function public.homepage_items_time_based(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := coalesce(nullif(p_section.settings ->> 'timezone', ''), 'Asia/Ho_Chi_Minh');
  local_time time := (now() at time zone tz)::time;
  slot jsonb;
  chosen jsonb;
  terms text[];
  items jsonb;
begin
  for slot in select e from jsonb_array_elements(coalesce(p_section.settings -> 'slots', '[]')) e loop
    if (slot ->> 'from')::time <= (slot ->> 'to')::time then
      if local_time >= (slot ->> 'from')::time and local_time < (slot ->> 'to')::time then
        chosen := slot; exit;
      end if;
    elsif local_time >= (slot ->> 'from')::time or local_time < (slot ->> 'to')::time then
      chosen := slot; exit;
    end if;
  end loop;
  if chosen is null then return jsonb_build_object('items', '[]'::jsonb, 'has_more', false); end if;
  select array_agg(public.vn_fold(k)) into terms
  from jsonb_array_elements_text(coalesce(chosen -> 'keywords', '[]')) k
  where char_length(btrim(k)) between 1 and 40;
  select jsonb_agg(public.homepage_product_json(x.product_id, x.store_id, x.name, x.image_url,
           x.price_vnd, x.sale_price_vnd, x.variant_price_vnd, x.has_variants, x.distance_m, true,
           jsonb_build_object('score', x.score)) order by x.score desc, x.product_id)
    into items
  from (
    select * from (
      select r.*, row_number() over (partition by r.store_id order by r.score desc, r.product_id) as rn
      from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
             public.homepage_radius(p_section, p_ctx), p_exclude, 1000) r
      where terms is not null
        and exists (select 1 from unnest(terms) t where public.homepage_term_match(r.name, t, true))) m
    where m.rn <= (p_ctx ->> 'cap')::integer
    order by m.score desc, m.product_id
    offset p_offset limit p_limit + 1) x;
  return public.homepage_page(items, p_limit) || jsonb_strip_nulls(jsonb_build_object(
    'title', nullif(btrim(chosen ->> 'title'), ''), 'subtitle', nullif(btrim(chosen ->> 'subtitle'), ''),
    'slot', jsonb_build_object('from', chosen ->> 'from', 'to', chosen ->> 'to')));
end;
$$;

create or replace function public.homepage_items_for_you(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (p_ctx ->> 'uid')::uuid;
  ordered uuid[]; liked uuid[]; viewed uuid[]; terms text[]; avg_price numeric;
  personal boolean := false;
  items jsonb;
begin
  if uid is not null then
    select array_agg(distinct o.store_id) into ordered from public.orders o
    where o.customer_user_id = uid and o.created_at >= now() - interval '90 days'
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at);
    select array_agg(store_id) into liked from public.customer_store_favorites where user_id = uid;
    select array_agg(store_id) into viewed from public.customer_store_views
      where user_id = uid and viewed_at >= now() - interval '30 days';
    select array_agg(t) into terms from (
      select distinct public.vn_fold(left(btrim(metadata ->> 'query'), 40)) as t
      from public.customer_interactions
      where user_id = uid and event_type = 'search' and created_at >= now() - interval '30 days'
        and char_length(btrim(coalesce(metadata ->> 'query', ''))) >= 2
      limit 10) q;
    select avg(i.unit_price_snapshot_vnd) into avg_price
    from public.orders o join public.order_items i on i.order_id = o.id and i.store_id = o.store_id
    where o.customer_user_id = uid and o.created_at >= now() - interval '90 days'
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at);
    personal := ordered is not null or liked is not null or viewed is not null
                or terms is not null or avg_price is not null;
  end if;
  select jsonb_agg(public.homepage_product_json(x.product_id, x.store_id, x.name, x.image_url,
           x.price_vnd, x.sale_price_vnd, x.variant_price_vnd, x.has_variants, x.distance_m, true,
           jsonb_build_object('score', x.total, 'personal', personal)) order by x.total desc, x.product_id)
    into items
  from (
    select * from (
      select b.*, row_number() over (partition by b.store_id order by b.total desc, b.product_id) as rn
      from (
        select r.*, r.score
          + case when r.store_id = any (coalesce(ordered, '{}')) then 0.15 else 0 end
          + case when r.store_id = any (coalesce(liked, '{}')) then 0.10 else 0 end
          + case when r.store_id = any (coalesce(viewed, '{}')) then 0.05 else 0 end
          + case when terms is not null and exists (
                   select 1 from unnest(terms) t where public.homepage_term_match(r.name, t, false))
                 then 0.20 else 0 end
          + case when avg_price is not null
                      and coalesce(r.sale_price_vnd, r.variant_price_vnd, r.price_vnd)
                          between avg_price * 0.5 and avg_price * 1.5
                 then 0.10 else 0 end as total
        from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
               public.homepage_radius(p_section, p_ctx), p_exclude, 1000) r) b) m
    where m.rn <= (p_ctx ->> 'cap')::integer
    order by m.total desc, m.product_id
    offset p_offset limit p_limit + 1) x;
  return public.homepage_page(items, p_limit) || jsonb_build_object('personal', personal);
end;
$$;

revoke all on function public.homepage_items_time_based(public.homepage_sections, jsonb, integer, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.homepage_items_for_you(public.homepage_sections, jsonb, integer, integer, uuid[]) from public, anon, authenticated;

commit;
-- Rollback: re-run both bodies from 202612170003 and drop function public.homepage_term_match(text, text, boolean).
