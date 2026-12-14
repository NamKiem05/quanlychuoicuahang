-- Store owners rate GrowDesk itself (1–5 stars + an optional comment).
-- Asked on the store overview 3 days after the account first became a store owner; "Để sau" asks again
-- 3 days later, at most 3 times. One rating per owner account; only platform staff with support.manage
-- read the results. The table is reached only through the functions below.

create table public.platform_feedback (
  user_id uuid primary key references auth.users(id) on delete cascade,
  store_id uuid references public.stores(id) on delete set null,
  rating smallint check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  rated_at timestamptz,
  snooze_count smallint not null default 0 check (snooze_count between 0 and 100),
  next_prompt_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((rating is null) = (rated_at is null))
);
create index platform_feedback_rated_idx on public.platform_feedback (rated_at desc) where rated_at is not null;

alter table public.platform_feedback enable row level security;
revoke all on public.platform_feedback from public, anon, authenticated;

-- Waiting time before the first ask, between asks, and how many "Để sau" end the asking.
create or replace function public.platform_feedback_rules()
returns table (first_after interval, snooze_for interval, max_snoozes integer)
language sql
immutable
set search_path = ''
as $$ select interval '3 days', interval '3 days', 3 $$;

-- Should the signed-in store owner be asked now?
create or replace function public.platform_feedback_due()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not public.is_dedicated_platform_account(auth.uid())
      and not public.growdesk_mfa_pending()
      and m.first_owner <= now() - r.first_after
      and f.rated_at is null
      and coalesce(f.snooze_count, 0) < r.max_snoozes
      and (f.next_prompt_at is null or f.next_prompt_at <= now())
    from (select min(created_at) as first_owner from public.store_members where user_id = auth.uid() and role = 'owner') m
    cross join public.platform_feedback_rules() r
    left join public.platform_feedback f on f.user_id = auth.uid()
    where m.first_owner is not null
  ), false);
$$;

-- Saves (or replaces) the owner's rating, given from one of their stores.
create or replace function public.submit_platform_feedback(p_store uuid, p_rating integer, p_comment text default '')
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  note text := btrim(coalesce(p_comment, ''));
begin
  if auth.uid() is null or p_store is null or not public.has_store_role(p_store, array['owner']::public.store_member_role[]) then
    raise exception 'only the store owner can rate GrowDesk' using errcode = '42501';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'rating must be 1 to 5' using errcode = '22023';
  end if;
  if char_length(note) > 1000 then
    raise exception 'comment too long' using errcode = '22023';
  end if;
  insert into public.platform_feedback (user_id, store_id, rating, comment, rated_at, next_prompt_at, updated_at)
  values (auth.uid(), p_store, p_rating, note, now(), null, now())
  on conflict (user_id) do update
    set store_id = excluded.store_id, rating = excluded.rating, comment = excluded.comment,
        rated_at = excluded.rated_at, next_prompt_at = null, updated_at = now();
end;
$$;

-- "Để sau": ask again after the snooze time; after the last allowed snooze the owner is not asked again.
create or replace function public.snooze_platform_feedback()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rules record;
begin
  if auth.uid() is null or public.is_dedicated_platform_account(auth.uid()) or public.growdesk_mfa_pending()
     or not exists (select 1 from public.store_members where user_id = auth.uid() and role = 'owner') then
    raise exception 'only store owners are asked' using errcode = '42501';
  end if;
  select * into rules from public.platform_feedback_rules();
  insert into public.platform_feedback (user_id, snooze_count, next_prompt_at)
  values (auth.uid(), 1, now() + rules.snooze_for)
  on conflict (user_id) do update
    set snooze_count = least(public.platform_feedback.snooze_count + 1, 100),
        next_prompt_at = now() + rules.snooze_for, updated_at = now()
    where public.platform_feedback.rated_at is null;
end;
$$;

-- Admin: ratings, newest first, optionally only one star value.
create or replace function public.admin_platform_feedback(p_rating integer default null, p_offset integer default 0, p_limit integer default 50)
returns table (
  user_id uuid, email text, display_name text, store_id uuid, store_name text,
  rating smallint, comment text, rated_at timestamptz, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('support.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    select f.user_id, u.email::text, p.display_name, f.store_id, s.name, f.rating, f.comment, f.rated_at, count(*) over ()
    from public.platform_feedback f
    join auth.users u on u.id = f.user_id
    left join public.profiles p on p.id = f.user_id
    left join public.stores s on s.id = f.store_id
    where f.rated_at is not null and (p_rating is null or f.rating = p_rating)
    order by f.rated_at desc
    offset greatest(coalesce(p_offset, 0), 0)
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Admin: totals for the summary cards.
create or replace function public.admin_platform_feedback_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.has_platform_permission('support.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'rated', count(*) filter (where f.rated_at is not null),
    'average', round(avg(f.rating) filter (where f.rated_at is not null), 2),
    'stars', jsonb_build_object(
      '5', count(*) filter (where f.rating = 5), '4', count(*) filter (where f.rating = 4),
      '3', count(*) filter (where f.rating = 3), '2', count(*) filter (where f.rating = 2),
      '1', count(*) filter (where f.rating = 1)),
    'snoozed', count(*) filter (where f.rated_at is null and f.snooze_count < r.max_snoozes),
    'declined', count(*) filter (where f.rated_at is null and f.snooze_count >= r.max_snoozes),
    'owners', (select count(distinct m.user_id) from public.store_members m
               where m.role = 'owner' and not public.is_dedicated_platform_account(m.user_id))
  ) into result
  from public.platform_feedback f cross join public.platform_feedback_rules() r;
  return result;
end;
$$;

revoke all on function public.platform_feedback_due() from public, anon;
revoke all on function public.submit_platform_feedback(uuid, integer, text) from public, anon;
revoke all on function public.snooze_platform_feedback() from public, anon;
revoke all on function public.admin_platform_feedback(integer, integer, integer) from public, anon;
revoke all on function public.admin_platform_feedback_summary() from public, anon;
grant execute on function public.platform_feedback_due() to authenticated;
grant execute on function public.submit_platform_feedback(uuid, integer, text) to authenticated;
grant execute on function public.snooze_platform_feedback() to authenticated;
grant execute on function public.admin_platform_feedback(integer, integer, integer) to authenticated;
grant execute on function public.admin_platform_feedback_summary() to authenticated;
