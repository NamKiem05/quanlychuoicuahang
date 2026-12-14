-- Average stars and number of published reviews for a list of stores, in one call (admin store list).
-- Runs with the caller's rights: published reviews are public, so this is what customers see on each
-- store page; hidden reviews are not counted. Uses reviews_store_status_created_idx.
create or replace function public.store_review_summaries(p_store_ids uuid[])
returns table (store_id uuid, review_count bigint, average_rating numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.store_id, count(*), round(avg(r.rating), 2)
  from public.reviews r
  where r.store_id = any ((coalesce(p_store_ids, '{}'::uuid[]))[1:500]) and r.status = 'published'
  group by r.store_id;
$$;

revoke all on function public.store_review_summaries(uuid[]) from public;
grant execute on function public.store_review_summaries(uuid[]) to anon, authenticated;
