-- Store owners read the data change log (202612140008) of their own store: who changed dish prices,
-- promotion codes, the receiving bank account, store settings or staff. Owner only, one store per call,
-- platform tables never included. Internal columns (billing owner, inviter, raw user ids) are dropped,
-- and each row carries a readable subject (dish name, code, staff name) and who made the change.

create or replace function public.owner_data_changes(
  p_store uuid, p_group text default null, p_actor uuid default null, p_since timestamptz default null,
  p_offset integer default 0, p_limit integer default 30
)
returns table (
  id bigint, occurred_at timestamptz, table_name text, operation text, subject text,
  actor_id uuid, actor_kind text, actor_name text, actor_avatar text, changes jsonb, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  store_tables constant text[] := array['store_payment_methods', 'products', 'product_options', 'product_option_groups',
    'stores', 'store_members', 'store_staff_invitations', 'store_promotions'];
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    else store_tables
  end;
  hidden constant text[] := array['id', 'store_id', 'user_id', 'invited_by', 'created_by', 'billing_owner_id', 'granted_by', 'group_id', 'product_id'];
begin
  if p_store is null or not public.has_store_role(p_store, array['owner']::public.store_member_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    with filtered as (
      select l.id, l.occurred_at, l.table_name, l.operation, l.row_key, l.actor_id, l.changes - hidden as changes
      from public.data_change_log l
      where l.store_id = p_store
        and l.table_name = any (tables)
        and (p_actor is null or l.actor_id = p_actor)
        and (p_since is null or l.occurred_at >= p_since)
    ), visible as (
      select f.* from filtered f where not (f.operation = 'update' and f.changes = '{}'::jsonb)
    ), page as (
      select v.*, count(*) over () as total from visible v
      order by v.occurred_at desc, v.id desc
      offset greatest(coalesce(p_offset, 0), 0)
      limit least(greatest(coalesce(p_limit, 30), 1), 100)
    )
    select p.id, p.occurred_at, p.table_name, p.operation,
      case p.table_name
        when 'products' then coalesce((select x.name from public.products x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'product_options' then coalesce((select x.name from public.product_options x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'product_option_groups' then coalesce((select x.name from public.product_option_groups x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'store_promotions' then coalesce((select x.code from public.store_promotions x where x.id::text = p.row_key),
          p.changes ->> 'code', p.changes -> 'code' ->> 'new')
        when 'store_members' then (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id::text = split_part(p.row_key, '/', 2))
        when 'store_staff_invitations' then coalesce(p.changes ->> 'email', p.changes -> 'email' ->> 'new',
          (select x.email from public.store_staff_invitations x where x.id::text = p.row_key))
      end,
      p.actor_id,
      case
        when p.actor_id is null then 'system'
        when exists (select 1 from public.store_members m where m.store_id = p_store and m.user_id = p.actor_id) then 'member'
        when exists (select 1 from public.platform_admins a where a.user_id = p.actor_id)
          or exists (select 1 from public.platform_staff_roles r where r.user_id = p.actor_id) then 'platform'
        else 'former'
      end,
      -- GrowDesk staff stay anonymous to the store; members and former members show their name.
      case when p.actor_id is null
          or exists (select 1 from public.platform_admins a where a.user_id = p.actor_id)
          or exists (select 1 from public.platform_staff_roles r where r.user_id = p.actor_id) then null
        else (select coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'display_name', u.email::text)
          from auth.users u left join public.profiles pr on pr.id = u.id where u.id = p.actor_id)
      end,
      case when exists (select 1 from public.store_members m where m.store_id = p_store and m.user_id = p.actor_id)
        then (select pr.avatar_path from public.profiles pr where pr.id = p.actor_id) end,
      p.changes, p.total
    from page p
    order by p.occurred_at desc, p.id desc;
end;
$$;
revoke all on function public.owner_data_changes(uuid, text, uuid, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.owner_data_changes(uuid, text, uuid, timestamptz, integer, integer) to authenticated;
