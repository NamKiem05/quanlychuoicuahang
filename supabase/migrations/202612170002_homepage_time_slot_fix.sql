-- Fix for 202612170001: homepage_items_time_based declared a variable named "found", which
-- clashes with PL/pgSQL's own FOUND, so the function failed and "Gợi ý theo khung giờ" never
-- showed (get_mobile_homepage skips a failing section). Same function, the variable renamed.
begin;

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
  from (select * from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
          public.homepage_radius(p_section, p_ctx), p_exclude, (p_ctx ->> 'cap')::integer) r
        where terms is not null
          and exists (select 1 from unnest(terms) t where strpos(public.vn_fold(r.name), t) > 0)
        order by r.score desc, r.product_id
        offset p_offset limit p_limit + 1) x;
  return public.homepage_page(items, p_limit) || jsonb_strip_nulls(jsonb_build_object(
    'title', nullif(btrim(chosen ->> 'title'), ''), 'subtitle', nullif(btrim(chosen ->> 'subtitle'), ''),
    'slot', jsonb_build_object('from', chosen ->> 'from', 'to', chosen ->> 'to')));
end;
$$;

revoke all on function public.homepage_items_time_based(public.homepage_sections, jsonb, integer, integer, uuid[])
  from public, anon, authenticated;

commit;
-- Rollback: none needed (the previous body never worked).
