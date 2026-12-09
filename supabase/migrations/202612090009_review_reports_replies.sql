-- Reviews are published straight away and every rating counts (decided 2026-12-09).
-- A store can no longer hide or approve reviews. It can reply in public, or report a review that
-- breaks the rules; a platform admin (content.manage) then hides it or keeps it.
-- Re-runnable.

alter table public.reviews
  add column if not exists owner_reply text,
  add column if not exists owner_replied_at timestamptz,
  add column if not exists report_status text not null default 'none',
  add column if not exists report_reason text,
  add column if not exists report_note text,
  add column if not exists reported_at timestamptz,
  add column if not exists report_resolved_at timestamptz;

alter table public.reviews drop constraint if exists reviews_report_status_check;
alter table public.reviews add constraint reviews_report_status_check
  check (report_status in ('none', 'pending', 'upheld', 'dismissed'));
alter table public.reviews drop constraint if exists reviews_report_reason_check;
alter table public.reviews add constraint reviews_report_reason_check
  check (report_reason is null or report_reason in ('offensive', 'spam', 'personal_info', 'not_customer', 'other'));
alter table public.reviews drop constraint if exists reviews_owner_reply_length;
alter table public.reviews add constraint reviews_owner_reply_length
  check (owner_reply is null or char_length(owner_reply) between 1 and 1000);
alter table public.reviews drop constraint if exists reviews_report_note_length;
alter table public.reviews add constraint reviews_report_note_length
  check (report_note is null or char_length(report_note) <= 500);

create index if not exists reviews_report_pending_idx on public.reviews (reported_at) where report_status = 'pending';

-- Reviews waiting for the old approval step go live now.
update public.reviews set status = 'published' where status = 'pending';

-- Guests read published reviews and the store's reply, but not report details.
revoke select on public.reviews from anon;
grant select (id, store_id, order_item_id, product_id, product_name_snapshot, display_name, rating, body,
  status, created_at, updated_at, owner_reply, owner_replied_at) on public.reviews to anon;

-- Store staff no longer change reviews directly; only platform admins (content.manage) do.
drop policy if exists reviews_update_store on public.reviews;
drop policy if exists reviews_update_marketing_permission on public.reviews;
drop policy if exists reviews_update_platform_admin on public.reviews;
create policy reviews_update_platform_admin on public.reviews for update to authenticated
  using ((select public.has_platform_permission('content.manage')))
  with check ((select public.has_platform_permission('content.manage')));
grant update (status, report_status, report_resolved_at) on public.reviews to authenticated;

-- A new review is public at once.
create or replace function public.create_guest_review(
  requested_public_code text,
  requested_customer_phone text,
  requested_order_item_id uuid,
  requested_rating integer,
  requested_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_customer_name text;
  v_product_id uuid;
  v_product_name text;
  v_body text;
  v_review_id uuid;
begin
  if requested_public_code is null or length(trim(requested_public_code)) not between 1 and 40
    or requested_order_item_id is null
    or requested_rating is null or requested_rating not between 1 and 5 then
    raise exception 'invalid review' using errcode = '22023';
  end if;

  v_body := trim(coalesce(requested_body, ''));
  if length(v_body) > 1000 then
    raise exception 'review is too long' using errcode = '22023';
  end if;

  select o.store_id, o.customer_name, oi.product_id, oi.product_name_snapshot
    into v_store_id, v_customer_name, v_product_id, v_product_name
  from public.orders as o
  join public.order_items as oi on oi.order_id = o.id
  where o.public_code = upper(trim(requested_public_code))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
      regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
    and o.status = 'completed'
    and oi.id = requested_order_item_id;

  if not found then
    raise exception 'completed order item not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.reviews where order_item_id = requested_order_item_id
  ) then
    raise exception 'item already reviewed' using errcode = '23505';
  end if;

  insert into public.reviews (
    store_id, order_item_id, product_id, product_name_snapshot,
    display_name, rating, body, status
  ) values (
    v_store_id, requested_order_item_id, v_product_id, v_product_name,
    v_customer_name, requested_rating, v_body, 'published'
  ) returning id into v_review_id;

  return jsonb_build_object('id', v_review_id, 'status', 'published');
end;
$$;

revoke all on function public.create_guest_review(text, text, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.create_guest_review(text, text, uuid, integer, text) to anon, authenticated;

-- The store's public reply. An empty reply removes it.
create or replace function public.reply_store_review(target_review uuid, reply text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_reply text := nullif(trim(coalesce(reply, '')), '');
begin
  select store_id into v_store_id from public.reviews where id = target_review;
  if v_store_id is null or not public.has_store_permission(v_store_id, 'marketing.manage') then
    raise exception 'review not found' using errcode = 'P0002';
  end if;
  if char_length(v_reply) > 1000 then
    raise exception 'reply is too long' using errcode = '22023';
  end if;

  update public.reviews
  set owner_reply = v_reply,
      owner_replied_at = case when v_reply is null then null else now() end
  where id = target_review;
end;
$$;

revoke all on function public.reply_store_review(uuid, text) from public, anon, authenticated;
grant execute on function public.reply_store_review(uuid, text) to authenticated;

-- The store reports a review that breaks the rules. One report per review; an admin decides.
create or replace function public.report_store_review(target_review uuid, reason text, note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_report_status text;
  v_note text := nullif(trim(coalesce(note, '')), '');
begin
  select store_id, report_status into v_store_id, v_report_status from public.reviews where id = target_review;
  if v_store_id is null or not public.has_store_permission(v_store_id, 'marketing.manage') then
    raise exception 'review not found' using errcode = 'P0002';
  end if;
  if reason is null or reason not in ('offensive', 'spam', 'personal_info', 'not_customer', 'other') then
    raise exception 'invalid report reason' using errcode = '22023';
  end if;
  if reason = 'other' and v_note is null then
    raise exception 'report note required' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'report note is too long' using errcode = '22023';
  end if;
  if v_report_status <> 'none' then
    raise exception 'review already reported' using errcode = '23505';
  end if;

  update public.reviews
  set report_status = 'pending', report_reason = reason, report_note = v_note, reported_at = now()
  where id = target_review;
end;
$$;

revoke all on function public.report_store_review(uuid, text, text) from public, anon, authenticated;
grant execute on function public.report_store_review(uuid, text, text) to authenticated;
