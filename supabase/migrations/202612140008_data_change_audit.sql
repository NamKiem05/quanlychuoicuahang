-- Security phase 3: data change audit.
--
-- public.data_change_log records who changed sensitive data, when, and the old and new values:
-- store bank accounts, dishes and their prices, dish options, store settings, staff and invitations,
-- promotion codes, service plans, plan payments and platform settings. One generic trigger,
-- public.audit_data_change(), is attached to each table with the row key and the columns to ignore.
--   - update: only the columns that changed, as {"column": {"old": …, "new": …}}; a change of ignored
--     columns only (timestamps, sort order, sold-out flag, usage counter…) is not logged;
--   - insert / delete: the row itself, without ignored columns.
-- Secrets are never copied: bank account numbers keep their last 4 digits, the SMTP password and
-- table QR tokens are recorded only as "changed". The actor is auth.uid(); a change made by the
-- server with the service key (webhooks, background jobs) has no actor and is shown as "Hệ thống".
-- The trigger never blocks the original change. Rows are kept 180 days. Read only through
-- admin_data_changes(), which needs system.manage (and therefore two-factor).

create table if not exists public.data_change_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  table_name text not null,
  operation text not null check (operation in ('insert', 'update', 'delete')),
  row_key text not null,
  store_id uuid,
  actor_id uuid,
  changes jsonb not null default '{}'::jsonb
);
create index if not exists data_change_log_time_idx on public.data_change_log (occurred_at desc, id desc);
create index if not exists data_change_log_table_idx on public.data_change_log (table_name, occurred_at desc);
create index if not exists data_change_log_store_idx on public.data_change_log (store_id, occurred_at desc) where store_id is not null;
create index if not exists data_change_log_actor_idx on public.data_change_log (actor_id, occurred_at desc) where actor_id is not null;
alter table public.data_change_log enable row level security;
revoke all on public.data_change_log from public, anon, authenticated;

-- A value as it may be stored in the log.
create or replace function public.audit_safe_value(p_column text, p_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value is null or p_value = 'null'::jsonb then p_value
    when p_column = 'account_number' then to_jsonb('••••' || right(p_value #>> '{}', 4))
    when p_column in ('password_ciphertext', 'qr_token') then to_jsonb('(đã ẩn)'::text)
    when jsonb_typeof(p_value) = 'string' and length(p_value #>> '{}') > 500 then to_jsonb(left(p_value #>> '{}', 500) || '…')
    else p_value
  end;
$$;
revoke all on function public.audit_safe_value(text, jsonb) from public, anon, authenticated;

-- tg_argv[0]: key columns joined by ',' ; tg_argv[1]: ignored columns joined by ',' (may be '').
create or replace function public.audit_data_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
  key_cols text[] := string_to_array(tg_argv[0], ',');
  ignored text[] := coalesce(string_to_array(nullif(tg_argv[1], ''), ','), '{}') || array['created_at', 'updated_at'];
  diff jsonb := '{}'::jsonb;
  col text;
  row_store uuid;
begin
  if tg_op = 'UPDATE' then
    for col in select jsonb_object_keys(new_row) loop
      if col <> all (ignored) and (old_row -> col) is distinct from (new_row -> col) then
        diff := diff || jsonb_build_object(col, jsonb_build_object(
          'old', public.audit_safe_value(col, old_row -> col),
          'new', public.audit_safe_value(col, new_row -> col)));
      end if;
    end loop;
    if diff = '{}'::jsonb then return null; end if;
  else
    for col in select jsonb_object_keys(row_data) loop
      if col <> all (ignored) then
        diff := diff || jsonb_build_object(col, public.audit_safe_value(col, row_data -> col));
      end if;
    end loop;
  end if;
  row_store := case
    when tg_table_name = 'stores' then (row_data ->> 'id')::uuid
    when row_data ? 'store_id' then (row_data ->> 'store_id')::uuid
  end;
  insert into public.data_change_log (table_name, operation, row_key, store_id, actor_id, changes)
  values (tg_table_name, lower(tg_op),
    (select string_agg(coalesce(row_data ->> k, ''), '/') from unnest(key_cols) k),
    row_store, auth.uid(), diff);
  return null;
exception when others then
  return null; -- The audit must never block the change itself.
end;
$$;
revoke all on function public.audit_data_change() from public, anon, authenticated;

do $$
declare
  spec record;
begin
  for spec in select * from (values
    ('store_payment_methods', 'store_id', ''),
    ('products', 'id', 'sort_order,sold_out_until,stock_quantity,low_stock_threshold,shipping_dimensions,variants_enabled,brand_id'),
    ('product_options', 'id', 'sort_order'),
    ('product_option_groups', 'id', 'sort_order'),
    ('stores', 'id', 'location,storefront_section_order,storefront_hidden_sections,storefront_layout,theme_preset'),
    ('store_members', 'store_id,user_id', ''),
    ('store_staff_invitations', 'id', ''),
    ('store_promotions', 'id', 'usage_count'),
    ('service_plans', 'code', 'sort_order'),
    ('merchant_plan_payments', 'id', ''),
    ('platform_general_settings', 'id', ''),
    ('platform_email_settings', 'id', ''),
    ('platform_payment_settings', 'id', '')
  ) as t(tbl, keys, ignored) loop
    if to_regclass('public.' || spec.tbl) is not null then
      execute format('drop trigger if exists audit_data_change on public.%I', spec.tbl);
      execute format('create trigger audit_data_change after insert or update or delete on public.%I
        for each row execute function public.audit_data_change(%L, %L)', spec.tbl, spec.keys, spec.ignored);
    end if;
  end loop;
end;
$$;

-- Admin page: newest first, filtered by group of tables, store and/or actor.
create or replace function public.admin_data_changes(
  p_group text default null, p_store uuid default null, p_actor uuid default null,
  p_offset integer default 0, p_limit integer default 50
)
returns table (
  id bigint, occurred_at timestamptz, table_name text, operation text, row_key text,
  store_id uuid, store_name text, actor_id uuid, actor_email text, changes jsonb, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    when 'plans' then array['service_plans', 'merchant_plan_payments']
    when 'platform' then array['platform_general_settings', 'platform_email_settings', 'platform_payment_settings']
    when 'sensitive' then array['store_payment_methods', 'store_members', 'service_plans', 'merchant_plan_payments',
      'platform_general_settings', 'platform_email_settings', 'platform_payment_settings']
  end;
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    with filtered as (
      select l.* from public.data_change_log l
      where (tables is null or l.table_name = any (tables))
        and (p_store is null or l.store_id = p_store)
        and (p_actor is null or l.actor_id = p_actor)
    )
    select f.id, f.occurred_at, f.table_name, f.operation, f.row_key, f.store_id, s.name, f.actor_id, lower(u.email),
      f.changes, count(*) over ()
    from filtered f
    left join public.stores s on s.id = f.store_id
    left join auth.users u on u.id = f.actor_id
    order by f.occurred_at desc, f.id desc
    offset greatest(coalesce(p_offset, 0), 0)
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
revoke all on function public.admin_data_changes(text, uuid, uuid, integer, integer) from public, anon;
grant execute on function public.admin_data_changes(text, uuid, uuid, integer, integer) to authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-data-change-log-retention') then
    perform cron.unschedule('growdesk-data-change-log-retention');
  end if;
  perform cron.schedule('growdesk-data-change-log-retention', '45 3 * * *',
    $job$delete from public.data_change_log where occurred_at < now() - interval '180 days'$job$);
end;
$$;
