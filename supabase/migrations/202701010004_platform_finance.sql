-- GrowDesk's own finance (/admin/finance): plan revenue, operating expenses and profit of the platform.
-- Not the stores' sales: that money belongs to the stores and is never read here.
--
--   * platform_expenses: what GrowDesk spends. A row is edited or voided with a reason, never deleted;
--     every change is written to data_change_log.
--   * platform_recurring_expenses: monthly items (servers, payroll). They only remind: nothing is recorded
--     until a person records the month, and a month can be recorded once (unique index) or skipped.
--   * Revenue is computed, never typed: approved plan payments on the day they were paid (Vietnam time),
--     the same rule as get_admin_business_report. Trials and admin grants are 0₫.
--   * Refunds in plan_payment_reviews are of money that was never counted as revenue (wrong amount, paid
--     twice, paid after cancelling), so they are reported beside the result and NOT subtracted. A refund of
--     a plan that was counted is an expense in the category customer_refund.
--   * Permissions finance.view / finance.manage: full admins only for now (no staff role holds them).
-- Tables have no client grants: everything goes through the functions below.
begin;

create table public.platform_recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120 and title = btrim(title)),
  category text not null,
  amount_vnd bigint not null check (amount_vnd between 1 and 100000000000),
  day_of_month integer not null check (day_of_month between 1 and 31),
  note text not null default '' check (char_length(note) <= 500),
  first_month date not null check (extract(day from first_month) = 1),
  stopped_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.platform_expenses (
  id uuid primary key default gen_random_uuid(),
  -- One per opened form: sending the same form twice records one expense.
  request_id uuid not null unique,
  title text not null check (char_length(title) between 2 and 120 and title = btrim(title)),
  category text not null constraint platform_expenses_category check (category in (
    'servers', 'messaging', 'payroll', 'marketing', 'payment_fees', 'software', 'office', 'tax', 'customer_refund', 'other')),
  amount_vnd bigint not null check (amount_vnd between 1 and 100000000000),
  spent_on date not null check (spent_on >= date '2020-01-01'),
  note text not null default '' check (char_length(note) <= 500),
  receipt_path text,
  recurring_id uuid references public.platform_recurring_expenses(id) on delete restrict,
  recurring_month date check (extract(day from recurring_month) = 1),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text check (char_length(void_reason) between 3 and 300 and void_reason = btrim(void_reason)),
  check ((recurring_id is null) = (recurring_month is null)),
  check ((voided_at is null) = (void_reason is null))
);
alter table public.platform_recurring_expenses add constraint platform_recurring_expenses_category check (category in (
  'servers', 'messaging', 'payroll', 'marketing', 'payment_fees', 'software', 'office', 'tax', 'customer_refund', 'other'));
create index platform_expenses_day_idx on public.platform_expenses (spent_on desc, created_at desc);
create unique index platform_expenses_recurring_once on public.platform_expenses (recurring_id, recurring_month)
  where recurring_id is not null and voided_at is null;
create index if not exists merchant_plan_payments_paid_day_idx on public.merchant_plan_payments (paid_at) where status = 'approved';

create table public.platform_recurring_skips (
  recurring_id uuid not null references public.platform_recurring_expenses(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  skipped_by uuid references auth.users(id) on delete set null,
  skipped_at timestamptz not null default now(),
  primary key (recurring_id, month)
);

alter table public.platform_recurring_expenses enable row level security;
alter table public.platform_expenses enable row level security;
alter table public.platform_recurring_skips enable row level security;
revoke all on public.platform_recurring_expenses, public.platform_expenses, public.platform_recurring_skips from public, anon, authenticated;

create trigger audit_data_change after insert or update or delete on public.platform_expenses
  for each row execute function public.audit_data_change('id', 'request_id,created_by,updated_by');
create trigger audit_data_change after insert or update or delete on public.platform_recurring_expenses
  for each row execute function public.audit_data_change('id', 'created_by');

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
create function public.platform_finance_guard(p_permission text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if public.has_platform_permission(p_permission) is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;

create function public.platform_finance_check_range(p_from date, p_to date)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_from < date '2020-01-01' or p_to - p_from > 366 then
    raise exception 'invalid range' using errcode = '22023';
  end if;
end;
$$;

-- Plan payments that count as revenue, with the Vietnam day they were paid.
create function public.platform_plan_income(p_from date, p_to date)
returns table(payment_id uuid, user_id uuid, plan text, transfer_code text, paid_at timestamptz, day date, amount bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.user_id, p.plan, p.transfer_code, p.paid_at,
    (p.paid_at at time zone 'Asia/Ho_Chi_Minh')::date, coalesce(p.upgrade_amount_vnd, p.amount_vnd)::bigint
  from public.merchant_plan_payments p
  where p.status = 'approved' and p.paid_at <= now()
    and (p.upgrade_expires_at is null or p.paid_at < p.upgrade_expires_at)
    and coalesce(p.upgrade_amount_vnd, p.amount_vnd) > 0
    and p.paid_at >= (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh')
    and p.paid_at < ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh');
$$;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------
create function public.platform_finance_summary(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.platform_finance_guard('finance.view');
  perform public.platform_finance_check_range(p_from, p_to);
  return jsonb_build_object(
    'revenue', (select coalesce(sum(i.amount), 0) from public.platform_plan_income(p_from, p_to) i),
    'payments', (select count(*) from public.platform_plan_income(p_from, p_to)),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('plan', g.plan, 'name', g.name, 'amount', g.amount, 'count', g.n) order by g.amount desc, g.plan), '[]')
      from (select i.plan, max(sp.name) as name, sum(i.amount) as amount, count(*) as n
        from public.platform_plan_income(p_from, p_to) i left join public.service_plans sp on sp.code = i.plan group by i.plan) g),
    'expenses', (select coalesce(sum(e.amount_vnd), 0) from public.platform_expenses e where e.voided_at is null and e.spent_on between p_from and p_to),
    'expense_count', (select count(*) from public.platform_expenses e where e.voided_at is null and e.spent_on between p_from and p_to),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('category', g.category, 'amount', g.amount) order by g.amount desc, g.category), '[]')
      from (select e.category, sum(e.amount_vnd) as amount from public.platform_expenses e
        where e.voided_at is null and e.spent_on between p_from and p_to group by e.category) g),
    -- Money sent back that was never revenue: shown, not subtracted.
    'outside_refunds', (select jsonb_build_object('amount', coalesce(sum(r.refunded_amount_vnd), 0), 'count', count(*))
      from public.plan_payment_reviews r where r.action = 'refunded'
        and r.resolved_at >= (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh')
        and r.resolved_at < ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh'))
  );
end;
$$;

-- One row per month touched by the range (only its days inside the range).
create function public.platform_finance_months(p_from date, p_to date)
returns table(month date, payments bigint, revenue bigint, expenses bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.platform_finance_guard('finance.view');
  perform public.platform_finance_check_range(p_from, p_to);
  return query
  with income as (
    select date_trunc('month', i.day)::date as m, count(*) as n, sum(i.amount) as amount from public.platform_plan_income(p_from, p_to) i group by 1
  ), spent as (
    select date_trunc('month', e.spent_on)::date as m, sum(e.amount_vnd) as amount from public.platform_expenses e
    where e.voided_at is null and e.spent_on between p_from and p_to group by 1
  )
  select k::date, coalesce(i.n, 0)::bigint, coalesce(i.amount, 0)::bigint, coalesce(s.amount, 0)::bigint
  from generate_series(date_trunc('month', p_from::timestamp), p_to::timestamp, interval '1 month') k
  left join income i on i.m = k::date left join spent s on s.m = k::date
  order by 1;
end;
$$;

-- Every line behind the result: plan payments (+) and expenses (-), newest first.
create function public.platform_finance_entries(p_from date, p_to date, p_limit integer default 50, p_offset integer default 0)
returns table(day date, kind text, title text, detail text, amount bigint, ref text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.platform_finance_guard('finance.view');
  perform public.platform_finance_check_range(p_from, p_to);
  if p_limit is null or p_limit not between 1 and 5001 or p_offset is null or p_offset < 0 then raise exception 'invalid page' using errcode = '22023'; end if;
  return query
  with lines as (
    select i.day, 'income'::text as kind, coalesce(sp.name, i.plan) as title,
      coalesce(s.name, nullif(btrim(pr.display_name), ''), 'Tài khoản chưa có cửa hàng') as detail, i.amount, i.transfer_code as ref, i.paid_at as at
    from public.platform_plan_income(p_from, p_to) i
    left join public.service_plans sp on sp.code = i.plan
    left join public.stores s on s.billing_owner_id = i.user_id
    left join public.profiles pr on pr.id = i.user_id
    union all
    select e.spent_on, 'expense', e.title, e.category, -e.amount_vnd, e.id::text, e.created_at
    from public.platform_expenses e where e.voided_at is null and e.spent_on between p_from and p_to
  )
  select l.day, l.kind, l.title, l.detail, l.amount, l.ref, count(*) over () from lines l
  order by l.day desc, l.at desc, l.ref limit p_limit offset p_offset;
end;
$$;

create function public.platform_finance_expenses(p_from date, p_to date, p_category text default null, p_search text default '',
  p_voided boolean default false, p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_search text := lower(btrim(coalesce(p_search, '')));
begin
  perform public.platform_finance_guard('finance.view');
  perform public.platform_finance_check_range(p_from, p_to);
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then raise exception 'invalid page' using errcode = '22023'; end if;
  return (
    with found as (
      select e.* from public.platform_expenses e
      where e.spent_on between p_from and p_to and (e.voided_at is not null) = coalesce(p_voided, false)
        and (p_category is null or e.category = p_category)
        and (v_search = '' or position(v_search in lower(e.title || ' ' || e.note)) > 0)
    ), page as (select * from found order by spent_on desc, created_at desc, id limit p_limit offset p_offset)
    select jsonb_build_object(
      'total', (select count(*) from found), 'amount', (select coalesce(sum(amount_vnd), 0) from found),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'category', p.category, 'amount_vnd', p.amount_vnd,
        'spent_on', p.spent_on, 'note', p.note, 'receipt_path', p.receipt_path, 'recurring_month', p.recurring_month, 'created_at', p.created_at,
        'created_by_name', c.display_name, 'voided_at', p.voided_at, 'void_reason', p.void_reason, 'voided_by_name', v.display_name)
        order by p.spent_on desc, p.created_at desc, p.id)
        from page p left join public.profiles c on c.id = p.created_by left join public.profiles v on v.id = p.voided_by), '[]'))
  );
end;
$$;

-- Monthly items, each with the months still waiting (this month and the two before it).
create function public.platform_finance_recurring()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_month date := date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  perform public.platform_finance_guard('finance.view');
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'category', r.category, 'amount_vnd', r.amount_vnd,
      'day_of_month', r.day_of_month, 'note', r.note,
      'due', (select coalesce(jsonb_agg(m::date order by m), '[]')
        from generate_series(greatest(r.first_month, (v_month - interval '2 months')::date)::timestamp, v_month::timestamp, interval '1 month') m
        where not exists (select 1 from public.platform_expenses e where e.recurring_id = r.id and e.recurring_month = m::date and e.voided_at is null)
          and not exists (select 1 from public.platform_recurring_skips s where s.recurring_id = r.id and s.month = m::date)))
    order by r.day_of_month, r.title, r.id) from public.platform_recurring_expenses r where r.stopped_at is null), '[]');
end;
$$;

-- ---------------------------------------------------------------------------
-- Writing
-- ---------------------------------------------------------------------------
-- p_id null: a new expense. p_repeat also starts a monthly item from it; p_recurring + p_month records a
-- waiting month of an existing one (and remembers the amount for the next month).
create function public.platform_finance_save_expense(p_id uuid, p_request uuid, p_title text, p_category text, p_amount bigint,
  p_spent_on date, p_note text, p_receipt text, p_repeat boolean default false, p_recurring uuid default null, p_month date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_title text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_note text := btrim(coalesce(p_note, ''));
  v_receipt text := nullif(btrim(coalesce(p_receipt, '')), '');
  v_recurring uuid := p_recurring;
  v_month date := p_month;
  v_row public.platform_expenses%rowtype;
  v_id uuid;
begin
  perform public.platform_finance_guard('finance.manage');
  if p_spent_on is null or p_spent_on > v_today then raise exception 'invalid day' using errcode = '22023'; end if;
  if v_receipt is not null and (v_receipt !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png|pdf)$'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'platform-finance-receipts' and o.name = v_receipt)) then
    raise exception 'invalid receipt' using errcode = '22023';
  end if;

  if p_id is not null then
    select * into v_row from public.platform_expenses where id = p_id for update;
    if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
    if v_row.voided_at is not null then raise exception 'expense is voided' using errcode = '22023'; end if;
    update public.platform_expenses set title = v_title, category = p_category, amount_vnd = p_amount, spent_on = p_spent_on,
      note = v_note, receipt_path = v_receipt, updated_by = auth.uid(), updated_at = now() where id = p_id;
    return p_id;
  end if;

  if p_request is null or (v_recurring is null) <> (v_month is null) or (coalesce(p_repeat, false) and v_recurring is not null) then
    raise exception 'invalid expense' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 4401));
  select id into v_id from public.platform_expenses where request_id = p_request;
  if found then return v_id; end if;

  if v_recurring is not null then
    perform 1 from public.platform_recurring_expenses r where r.id = v_recurring and r.stopped_at is null
      and v_month >= r.first_month and v_month <= date_trunc('month', v_today)::date and extract(day from v_month) = 1 for update;
    if not found then raise exception 'recurring item unavailable' using errcode = 'P0002'; end if;
    update public.platform_recurring_expenses set amount_vnd = p_amount, updated_at = now() where id = v_recurring and amount_vnd <> p_amount;
    delete from public.platform_recurring_skips where recurring_id = v_recurring and month = v_month;
  elsif coalesce(p_repeat, false) then
    v_month := date_trunc('month', p_spent_on)::date;
    insert into public.platform_recurring_expenses (title, category, amount_vnd, day_of_month, note, first_month, created_by)
    values (v_title, p_category, p_amount, extract(day from p_spent_on)::integer, v_note, v_month, auth.uid()) returning id into v_recurring;
  end if;

  insert into public.platform_expenses (request_id, title, category, amount_vnd, spent_on, note, receipt_path, recurring_id, recurring_month, created_by, updated_by)
  values (p_request, v_title, p_category, p_amount, p_spent_on, v_note, v_receipt, v_recurring, v_month, auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.platform_finance_void_expense(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.platform_finance_guard('finance.manage');
  if char_length(v_reason) not between 3 and 300 then raise exception 'invalid reason' using errcode = '22023'; end if;
  update public.platform_expenses set voided_at = now(), voided_by = auth.uid(), void_reason = v_reason, updated_by = auth.uid(), updated_at = now()
  where id = p_id and voided_at is null;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
end;
$$;

create function public.platform_finance_skip_recurring(p_id uuid, p_month date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.platform_finance_guard('finance.manage');
  perform 1 from public.platform_recurring_expenses r where r.id = p_id and r.stopped_at is null and p_month >= r.first_month
    and p_month <= date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh')::date and extract(day from p_month) = 1
    and not exists (select 1 from public.platform_expenses e where e.recurring_id = r.id and e.recurring_month = p_month and e.voided_at is null) for update;
  if not found then raise exception 'recurring item unavailable' using errcode = 'P0002'; end if;
  insert into public.platform_recurring_skips (recurring_id, month, skipped_by) values (p_id, p_month, auth.uid()) on conflict do nothing;
end;
$$;

create function public.platform_finance_stop_recurring(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.platform_finance_guard('finance.manage');
  update public.platform_recurring_expenses set stopped_at = now(), updated_at = now() where id = p_id and stopped_at is null;
  if not found then raise exception 'recurring item unavailable' using errcode = 'P0002'; end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Receipts: private bucket, "<uuid>.<ext>". A file an expense points at cannot be removed.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('platform-finance-receipts', 'platform-finance-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function public.platform_finance_receipt_free(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_platform_permission('finance.manage') and not exists (select 1 from public.platform_expenses e where e.receipt_path = p_path);
$$;
create policy platform_finance_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'platform-finance-receipts' and (select public.has_platform_permission('finance.view')));
create policy platform_finance_receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'platform-finance-receipts' and (select public.has_platform_permission('finance.manage')));
create policy platform_finance_receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'platform-finance-receipts' and public.platform_finance_receipt_free(name));

revoke all on function public.platform_finance_guard(text), public.platform_finance_check_range(date, date), public.platform_plan_income(date, date),
  public.platform_finance_summary(date, date), public.platform_finance_months(date, date), public.platform_finance_entries(date, date, integer, integer),
  public.platform_finance_expenses(date, date, text, text, boolean, integer, integer), public.platform_finance_recurring(),
  public.platform_finance_save_expense(uuid, uuid, text, text, bigint, date, text, text, boolean, uuid, date),
  public.platform_finance_void_expense(uuid, text), public.platform_finance_skip_recurring(uuid, date), public.platform_finance_stop_recurring(uuid),
  public.platform_finance_receipt_free(text) from public, anon, authenticated;
grant execute on function public.platform_finance_summary(date, date), public.platform_finance_months(date, date),
  public.platform_finance_entries(date, date, integer, integer), public.platform_finance_expenses(date, date, text, text, boolean, integer, integer),
  public.platform_finance_recurring(), public.platform_finance_save_expense(uuid, uuid, text, text, bigint, date, text, text, boolean, uuid, date),
  public.platform_finance_void_expense(uuid, text), public.platform_finance_skip_recurring(uuid, date), public.platform_finance_stop_recurring(uuid),
  public.platform_finance_receipt_free(text) to authenticated;

notify pgrst, 'reload schema';
commit;
