-- Plan expiry reminders: keep failures visible and retry them.
--
-- In 202612010001 a failure inside the per-store block was only raised as a WARNING, which the
-- SQL editor and cron logs hide, so a store could silently get no reminder (seen on GrowDesk Test:
-- the function found the store but sent nothing). Now:
--   * the reminder row is written first, outside the protected block;
--   * a failed notice keeps the row with notification_id null, attempts and last_error, and is
--     tried again on the next run while that stage is still current (at most 10 attempts);
--   * variables are prefixed (v_) so no name can clash with a column inside the SQL statements.
-- Admins can list failures with:
--   select * from public.plan_expiry_reminders where notification_id is null;
begin;

alter table public.plan_expiry_reminders
  add column attempts integer not null default 0,
  add column last_error text,
  add column last_attempt_at timestamptz;

create or replace function public.send_plan_expiry_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_stage text;
  v_label text;
  v_action text;
  v_until text;
  v_title text;
  v_body text;
  v_notice uuid;
  v_done uuid;
  v_attempts integer;
  v_sent integer := 0;
begin
  for r in
    select s.id as store_id, s.billing_owner_id as owner_id, p.valid_until as period_end, p.is_trial,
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
    v_stage := case
      when r.period_end <= now() then 'expired'
      when r.period_end <= now() + interval '1 day' then '1d'
      else '3d'
    end;

    insert into public.plan_expiry_reminders as er (user_id, stage, period_end)
      values (r.owner_id, v_stage, r.period_end)
      on conflict do nothing;
    select er.notification_id, er.attempts into v_done, v_attempts
      from public.plan_expiry_reminders er
      where er.user_id = r.owner_id and er.stage = v_stage and er.period_end = r.period_end;
    continue when v_done is not null or v_attempts >= 10;

    v_label := case when r.is_trial then 'Thời gian dùng thử gói ' else 'Gói ' end || r.plan_name;
    v_action := case when r.is_trial then 'chọn gói' else 'gia hạn' end;
    v_until := to_char(r.period_end at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI "ngày" DD/MM/YYYY');
    if v_stage = 'expired' then
      v_title := v_label || ' đã hết hạn';
      v_body := v_label || ' đã hết hạn lúc ' || v_until || '. Cửa hàng đang tạm ngưng nhận đơn mới và các tính năng của gói bị khoá. '
        || 'Dữ liệu của bạn vẫn được giữ nguyên: ' || v_action || ' trong mục Gói dịch vụ để hoạt động lại ngay.';
    else
      v_title := v_label || case when v_stage = '1d' then ' hết hạn trong 24 giờ tới' else ' sắp hết hạn' end;
      v_body := v_label || ' sẽ hết hạn lúc ' || v_until || '. Sau thời điểm này cửa hàng sẽ tạm ngưng nhận đơn mới. '
        || 'Hãy ' || v_action || ' trong mục Gói dịch vụ trước đó để không bị gián đoạn.';
    end if;

    -- One store's failure (e.g. in-app notices switched off by an admin) must not stop the others.
    begin
      insert into public.platform_notifications(title, body, category, audience, target_store_id, target_plan, created_by)
        values (left(v_title, 160), v_body, 'expiry', 'store', r.store_id, null, null)
        returning id into v_notice;
      insert into public.platform_notification_recipients(notification_id, store_id) values (v_notice, r.store_id);
      update public.plan_expiry_reminders er
        set notification_id = v_notice, attempts = er.attempts + 1, last_error = null, last_attempt_at = now()
        where er.user_id = r.owner_id and er.stage = v_stage and er.period_end = r.period_end;
      v_sent := v_sent + 1;
    exception when others then
      update public.plan_expiry_reminders er
        set attempts = er.attempts + 1, last_error = left(sqlstate || ': ' || sqlerrm, 500), last_attempt_at = now()
        where er.user_id = r.owner_id and er.stage = v_stage and er.period_end = r.period_end;
    end;
  end loop;
  return v_sent;
end;
$$;
revoke all on function public.send_plan_expiry_reminders() from public, anon, authenticated;

commit;
