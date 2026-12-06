-- Repair (202612060013): the test database ran older bodies of two functions (found by npm run db:drift-sql
-- on 2026-12-06; an older migration was probably re-run after the newer one). Both are re-created exactly as
-- their latest migration defines them; create or replace keeps the signature, owner and grants.
--
--   * track_guest_order (202611190002): order tracking by code and phone. The old body returned no payment,
--     fulfillment or cancellation fields, so a QR transfer never showed as paid on the storefront, and it
--     let anyone track retail orders.
--   * admin_create_theme_from_source (202611290005): themes created from a release keep the source thumbnail.
--
-- Safe to run more than once.

begin;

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
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'order_item_id', oi.id,
        'name', oi.product_name_snapshot,
        'quantity', oi.quantity,
        'unit_price_vnd', oi.unit_price_snapshot_vnd,
        'review_status', r.status
      ) order by oi.created_at)
      from public.order_items as oi
      left join public.reviews as r on r.order_item_id = oi.id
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

create or replace function public.admin_create_theme_from_source(
  title text, slug text, summary text, category_id uuid, method text,
  source_theme uuid, source_version text, source_revision integer, image_url text, thumbnail text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  category public.business_categories%rowtype;
  source public.storefront_template_catalog%rowtype;
  release public.storefront_theme_versions%rowtype;
  config jsonb; saved uuid; compatible text[] := '{}';
  policy public.storefront_theme_policy%rowtype;
begin
  perform public.theme_admin_required();
  if method is null or method not in ('blank','starter','clone') or
    (method='blank' and (source_theme is not null or source_version is not null or source_revision is not null))
    or (method='starter' and (source_theme is null or source_version is null or source_revision is not null))
    or (method='clone' and (source_theme is null or source_revision is null or source_revision<0 or source_version is not null))
    then raise exception 'invalid initialization method' using errcode='22023'; end if;
  select * into category from public.business_categories where id=category_id for share;
  if not found then raise exception 'category unavailable' using errcode='PT404'; end if;
  select * into strict policy from public.storefront_theme_policy where id;
  if method='blank' then
    config := '{"preset":"green","style":"original","order":["hero","menu","reviews","story"],"hidden":[],"headline":"","density":"comfortable","settings":{"font":"system","radius":"soft","width":"standard","columns":[4,3,2]}}';
    config := config || jsonb_build_object('schemaVersion',2,'pages',jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid(),'kind','home','slug','home','title','Trang chủ','description','','visible',true,'blocks','[]'::jsonb)));
  else
    select * into source from public.storefront_template_catalog where id=source_theme for share;
    if not found then raise exception 'source theme unavailable' using errcode='PT410'; end if;
    if method='starter' then
      select * into release from public.storefront_theme_versions where theme_id=source_theme and version=source_version;
      if not found or source.lifecycle<>'published' then raise exception 'starter unavailable' using errcode='PT410'; end if;
      config := release.manifest;
      compatible := release.families;
      image_url := coalesce(image_url,release.preview_url);
      thumbnail := coalesce(thumbnail,source.thumbnail_url);
    else
      if source.draft_revision<>source_revision then raise exception 'source draft changed' using errcode='40001'; end if;
      config := source.draft;
      compatible := array_append(source.compatible_families,source.primary_family);
      image_url := coalesce(image_url,source.preview_url);
      thumbnail := coalesce(thumbnail,source.thumbnail_url);
    end if;
    if public.theme_manifest_valid(config) is not true or not (category.theme_family=any(compatible)) then
      raise exception 'incompatible initialization source' using errcode='PT422';
    end if;
    if public.theme_missing_release_assets(config)>0 then raise exception 'source asset missing' using errcode='PT423'; end if;
    if config->'schemaVersion'='2'::jsonb then
      if (select count(*) from jsonb_array_elements(config->'pages') p where p->>'kind'='custom')>policy.max_custom_pages then
        raise exception 'source exceeds page limit' using errcode='PT422';
      end if;
      config := jsonb_set(config,'{pages}',coalesce((
        select jsonb_agg((p.value-'id'-'blocks') || jsonb_build_object('id',gen_random_uuid(),'blocks',coalesce((
          select jsonb_agg((b.value-'id') || jsonb_build_object('id',gen_random_uuid()) order by b.ordinality)
          from jsonb_array_elements(p.value->'blocks') with ordinality b
        ),'[]'::jsonb)) order by p.ordinality)
        from jsonb_array_elements(config->'pages') with ordinality p
      ),'[]'::jsonb));
    else
      config := config || jsonb_build_object('schemaVersion',2,'pages',jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'kind','home','slug','home','title','Trang chủ','description','','visible',true,'blocks','[]'::jsonb)));
    end if;
  end if;
  saved := public.admin_save_theme(null,0,btrim(title),slug,btrim(summary),category.theme_family,
    array_remove(compatible,category.theme_family),0,image_url,config);
  update public.storefront_template_catalog set category=category.name,thumbnail_url=thumbnail where id=saved;
  return saved;
end;
$$;

commit;
