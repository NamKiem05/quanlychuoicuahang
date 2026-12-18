-- The order confirmation email (/api/order-confirmation) could be requested again and again for the same
-- order by anyone holding its code and phone number: a way to flood a customer's inbox and to use up the
-- platform's mail quota (which also carries sign-in and password emails).
-- Each order now allows at most 3 confirmation emails, only during the first hour after it was placed.
-- claim_order_confirmation_email counts the attempt and returns the details in one step. The count lives
-- in its own table so that orders rows (updated_at, realtime updates to store dashboards) are untouched.
-- get_order_confirmation_details stays for the deployment in between; the route stops calling it.

begin;

create table if not exists public.order_confirmation_emails (
  order_id uuid primary key references public.orders (id) on delete cascade,
  sent_count smallint not null default 0 check (sent_count between 0 and 3),
  last_sent_at timestamptz not null default now()
);

-- Only the function below reads or writes it.
alter table public.order_confirmation_emails enable row level security;
revoke all on table public.order_confirmation_emails from public, anon, authenticated;

create or replace function public.claim_order_confirmation_email(
  requested_public_code text,
  requested_customer_phone text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_claimed uuid;
begin
  select o.id into v_order_id
    from public.orders as o
    where o.public_code = upper(trim(coalesce(requested_public_code, '')))
      and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
        regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
      and o.customer_email is not null
      and o.created_at > now() - interval '1 hour'
    limit 1;
  if v_order_id is null then
    return null;
  end if;

  insert into public.order_confirmation_emails as e (order_id, sent_count, last_sent_at)
    values (v_order_id, 1, now())
    on conflict (order_id) do update
      set sent_count = e.sent_count + 1, last_sent_at = now()
      where e.sent_count < 3
    returning e.order_id into v_claimed;
  if v_claimed is null then
    return null;
  end if;

  return (
    select jsonb_build_object(
      'customer_email', o.customer_email,
      'customer_name', o.customer_name,
      'store_name', s.name,
      'is_retail', exists(select 1 from public.business_categories c where c.id = s.business_category_id and c.merchandise_mode = 'retail'),
      'total_vnd', o.total_vnd,
      'promotion_code', o.promotion_code,
      'discount_vnd', o.discount_vnd
    )
    from public.orders as o
    join public.stores as s on s.id = o.store_id
    where o.id = v_order_id
  );
end;
$$;

revoke all on function public.claim_order_confirmation_email(text, text) from public;
grant execute on function public.claim_order_confirmation_email(text, text) to anon, authenticated;

commit;
