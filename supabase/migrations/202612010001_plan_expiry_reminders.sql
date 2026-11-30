-- Plan expiry reminders as in-app notices ("Hết hạn dịch vụ").
--
-- Every 30 minutes pg_cron checks each store with a billing owner. When the end of all paid time
-- (latest approved payment, so a renewal bought in advance counts) is within 3 days, within
-- 1 day, or passed in the last 3 days, the store gets one notice per stage. plan_expiry_reminders
-- remembers what was sent per period end, so each stage goes out once; renewing moves the period
-- end and the reminders start again for the new end.
--
-- Stores without a billing owner (legacy) and accounts that never had a plan get nothing.
begin;

-- System notices have no admin author.
alter table public.platform_notifications alter column created_by drop not null;

create table public.plan_expiry_reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  stage text not null check (stage in ('3d', '1d', 'expired')),
  period_end timestamptz not null,
  notification_id uuid references public.platform_notifications(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, stage, period_end)
);
alter table public.plan_expiry_reminders enable row level security;
revoke all on public.plan_expiry_reminders from public, anon, authenticated;

create function public.send_plan_expiry_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  stage text;
  label text;
  action_text text;
  until_text text;
  notice_title text;
  notice_body text;
  notice uuid;
  sent integer := 0;
begin
  for r in
    select s.id as store_id, s.billing_owner_id as owner, p.valid_until as period_end, p.is_trial,
      coalesce(sp.name, p.plan) as plan_name
    from public.stores s
    join lateral (
      select pp.valid_until, pp.is_trial, pp.plan from public.merchant_plan_payments pp
      where pp.user_id = s.billing_owner_id and pp.status = 'approved'
      order by pp.valid_until desc limit 1
    ) p on true
    left join public.service_plans sp on sp.code = p.plan
    where s.billing_owner_id is not null
      and p.valid_until > now() - interval '3 days'
      and p.valid_until <= now() + interval '3 days'
  loop
    -- The most urgent stage only: a store first seen 10 hours before the end gets "1d", not "3d".
    stage := case
      when r.period_end <= now() then 'expired'
      when r.period_end <= now() + interval '1 day' then '1d'
      else '3d'
    end;
    label := case when r.is_trial then 'Thời gian dùng thử gói ' else 'Gói ' end || r.plan_name;
    action_text := case when r.is_trial then 'chọn gói' else 'gia hạn' end;
    until_text := to_char(r.period_end at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI "ngày" DD/MM/YYYY');
    if stage = 'expired' then
      notice_title := label || ' đã hết hạn';
      notice_body := label || ' đã hết hạn lúc ' || until_text || '. Cửa hàng đang tạm ngưng nhận đơn mới và các tính năng của gói bị khoá. '
        || 'Dữ liệu của bạn vẫn được giữ nguyên: ' || action_text || ' trong mục Gói dịch vụ để hoạt động lại ngay.';
    else
      notice_title := label || case when stage = '1d' then ' hết hạn trong 24 giờ tới' else ' sắp hết hạn' end;
      notice_body := label || ' sẽ hết hạn lúc ' || until_text || '. Sau thời điểm này cửa hàng sẽ tạm ngưng nhận đơn mới. '
        || 'Hãy ' || action_text || ' trong mục Gói dịch vụ trước đó để không bị gián đoạn.';
    end if;

    -- One store's failure (e.g. in-app notices switched off by an admin) must not stop the others;
    -- the sub-transaction also drops the reminder row so the stage is tried again next run.
    begin
      insert into public.plan_expiry_reminders(user_id, stage, period_end)
        values (r.owner, stage, r.period_end) on conflict do nothing;
      if found then
        insert into public.platform_notifications(title, body, category, audience, target_store_id, target_plan, created_by)
          values (left(notice_title, 160), notice_body, 'expiry', 'store', r.store_id, null, null)
          returning id into notice;
        insert into public.platform_notification_recipients(notification_id, store_id) values (notice, r.store_id);
        update public.plan_expiry_reminders set notification_id = notice
          where user_id = r.owner and plan_expiry_reminders.stage = send_plan_expiry_reminders.stage and period_end = r.period_end;
        sent := sent + 1;
      end if;
    exception when others then
      raise warning 'plan expiry reminder for store % failed: %', r.store_id, sqlerrm;
    end;
  end loop;
  return sent;
end;
$$;
revoke all on function public.send_plan_expiry_reminders() from public, anon, authenticated;

select cron.schedule('growdesk-plan-expiry-reminders', '*/30 * * * *', 'select public.send_plan_expiry_reminders()');

commit;
