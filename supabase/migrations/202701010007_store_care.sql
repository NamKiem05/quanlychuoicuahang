-- Sức khỏe cửa hàng (/admin/store-health): which open stores need a call, and what was said.
--
--   * Signals are computed from orders, products and plan payments on each read; nothing is stored.
--       no_orders      had orders before, none in the last 7 days
--       dropping       at least 10 orders in the 7 days before, now half of that or fewer
--       setup          open for 3 days without a dish on sale
--       never_ordered  has dishes, open for 7 days, never had an order
--       plan           the plan ends within 7 days or has ended
--     Cancelled and rejected orders do not count as orders. Only stores with status 'active' are listed.
--   * store_care_notes: internal notes of GrowDesk staff, added only, never shown to the store.
--     A note takes the store off the list until its appointment; without one, for 7 days.
--   * Reading needs stores.view; writing needs stores.manage or support.manage.
-- The table has no client grants: everything goes through the functions below.
-- Roll back: drop the four functions, then the table.
begin;

create table public.store_care_notes (
  id uuid primary key default gen_random_uuid(),
  -- One per opened form: sending the same form twice records one note.
  request_id uuid not null unique,
  store_id uuid not null references public.stores(id) on delete cascade,
  outcome text not null check (outcome in ('reached', 'no_answer', 'helping', 'leaving', 'other')),
  note text not null check (char_length(note) between 3 and 1000 and note = btrim(note)),
  next_contact_on date,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index store_care_notes_store_idx on public.store_care_notes (store_id, created_at desc, id desc);
create index store_care_notes_author_idx on public.store_care_notes (created_by);
alter table public.store_care_notes enable row level security;
revoke all on public.store_care_notes from public, anon, authenticated;

create function public.store_care_guard(p_write boolean)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if public.growdesk_session_is_active() is not true
    or public.has_platform_permission('stores.view') is not true
    or (p_write and public.has_platform_permission('stores.manage') is not true and public.has_platform_permission('support.manage') is not true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;

-- p_view: 'todo' (to contact now) or 'scheduled' (contacted, waiting for its day).
-- p_reason: null, 'due' (the appointment has come) or one signal. "counts" ignores p_reason and p_search.
create function public.platform_store_health(p_view text default 'todo', p_reason text default null, p_search text default '', p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  needle text := lower(btrim(coalesce(p_search, '')));
  result jsonb;
begin
  perform public.store_care_guard(false);
  if p_view not in ('todo', 'scheduled') or p_view is null
    or p_reason not in ('due', 'no_orders', 'dropping', 'setup', 'never_ordered', 'plan')
    or char_length(needle) > 100 or p_limit not between 1 and 100 or p_offset not between 0 and 1000000 then
    raise exception 'invalid filter' using errcode = '22023';
  end if;

  with facts as materialized (
    select s.id, s.name, s.slug, s.phone, s.logo_url, s.created_at,
      o.last_order_at, coalesce(w.recent, 0) as recent, coalesce(w.before, 0) as before,
      exists (select 1 from public.products p where p.store_id = s.id and p.status = 'active') as has_menu,
      pay.valid_until as plan_until,
      n.outcome, n.note, n.next_contact_on, n.created_at as noted_at, n.created_by as noted_by,
      coalesce(n.next_contact_on, (n.created_at at time zone 'Asia/Ho_Chi_Minh')::date + 7) as returns_on
    from public.stores s
    left join lateral (
      select r.created_at as last_order_at from public.orders r
      where r.store_id = s.id and r.status not in ('cancelled', 'rejected') order by r.created_at desc limit 1
    ) o on true
    left join lateral (
      select count(*) filter (where r.created_at > now() - interval '7 days') as recent,
        count(*) filter (where r.created_at <= now() - interval '7 days') as before
      from public.orders r
      where r.store_id = s.id and r.created_at > now() - interval '14 days' and r.status not in ('cancelled', 'rejected')
    ) w on true
    left join lateral (
      select max(pp.valid_until) as valid_until from public.merchant_plan_payments pp
      where pp.user_id = s.billing_owner_id and pp.status = 'approved'
    ) pay on true
    left join lateral (
      select c.* from public.store_care_notes c where c.store_id = s.id order by c.created_at desc, c.id desc limit 1
    ) n on true
    where s.status = 'active'
  ), marked as materialized (
    select f.*, array_remove(array[
      case when f.plan_until <= now() + interval '7 days' then 'plan' end,
      case when f.last_order_at <= now() - interval '7 days' then 'no_orders' end,
      case when f.before >= 10 and f.recent > 0 and f.recent * 2 <= f.before then 'dropping' end,
      case when not f.has_menu and f.created_at <= now() - interval '3 days' then 'setup' end,
      case when f.has_menu and f.last_order_at is null and f.created_at <= now() - interval '7 days' then 'never_ordered' end
    ], null) as signals,
      coalesce(f.next_contact_on <= today, false) as due,
      case when f.noted_at is null or f.returns_on <= today then 'todo' else 'scheduled' end as view
    from facts f
  ), listed as materialized (
    select * from marked m where cardinality(m.signals) > 0 or m.next_contact_on is not null
  ), chosen as (
    select * from listed l
    where l.view = p_view
      and (p_reason is null or (p_reason = 'due' and l.due) or p_reason = any (l.signals))
      and (needle = '' or position(needle in lower(l.name)) > 0 or position(needle in lower(l.slug)) > 0 or position(needle in coalesce(l.phone, '')) > 0)
  ), page as (
    select c.*, row_number() over (order by
      case when p_view = 'scheduled' then c.returns_on end,
      c.due desc,
      case when 'plan' = any (c.signals) then 0 when 'no_orders' = any (c.signals) or 'dropping' = any (c.signals) then 1 when 'setup' = any (c.signals) then 2 else 3 end,
      c.last_order_at desc nulls last, c.created_at desc, c.id) as place
    from chosen c
    order by place limit p_limit offset p_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from chosen),
    'counts', (select jsonb_build_object(
      'todo', count(*) filter (where l.view = 'todo'), 'scheduled', count(*) filter (where l.view = 'scheduled')) from listed l),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'slug', p.slug, 'phone', p.phone, 'logo_url', p.logo_url, 'created_at', p.created_at,
      'last_order_at', p.last_order_at, 'recent', p.recent, 'before', p.before, 'plan_until', p.plan_until,
      'signals', to_jsonb(p.signals), 'due', p.due, 'returns_on', case when p.noted_at is not null then p.returns_on end,
      'note', case when p.noted_at is not null then jsonb_build_object('outcome', p.outcome, 'note', p.note,
        'next_contact_on', p.next_contact_on, 'created_at', p.noted_at, 'author', nullif(pr.display_name, '')) end
      ) order by p.place) from page p left join public.profiles pr on pr.id = p.noted_by), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create function public.platform_store_care_history(p_store uuid, p_limit integer default 20)
returns table(id uuid, outcome text, note text, next_contact_on date, created_at timestamptz, author text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.store_care_guard(false);
  return query
    select c.id, c.outcome, c.note, c.next_contact_on, c.created_at, nullif(p.display_name, '')
    from public.store_care_notes c left join public.profiles p on p.id = c.created_by
    where c.store_id = p_store order by c.created_at desc, c.id desc limit least(greatest(coalesce(p_limit, 20), 1), 100);
end;
$$;

create function public.platform_store_add_care_note(p_request uuid, p_store uuid, p_outcome text, p_note text, p_next date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  perform public.store_care_guard(true);
  if p_next is not null and (p_next <= today or p_next > today + 180) then raise exception 'invalid day' using errcode = '22023'; end if;
  if not exists (select 1 from public.stores s where s.id = p_store) then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.store_care_notes(request_id, store_id, outcome, note, next_contact_on, created_by)
    values (p_request, p_store, p_outcome, btrim(p_note), p_next, auth.uid())
    on conflict (request_id) do nothing;
end;
$$;

revoke all on function public.store_care_guard(boolean) from public, anon, authenticated;
revoke all on function public.platform_store_health(text, text, text, integer, integer), public.platform_store_care_history(uuid, integer),
  public.platform_store_add_care_note(uuid, uuid, text, text, date) from public, anon;
grant execute on function public.platform_store_health(text, text, text, integer, integer), public.platform_store_care_history(uuid, integer),
  public.platform_store_add_care_note(uuid, uuid, text, text, date) to authenticated;

notify pgrst, 'reload schema';
commit;
