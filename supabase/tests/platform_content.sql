-- Run only on GrowDesk Test after 202612090003_platform_content.sql; everything is rolled back.
-- Checks who reads and changes the homepage FAQ and announcement bar, and moving questions.
begin;
do $$
declare
  merchant uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  first_id uuid; second_id uuid; hidden_id uuid;
  n integer; ok boolean;
begin
  insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  values (merchant, 'content-test-' || merchant::text || '@example.invalid', now(), '{}', '{}');

  -- Known rows (as the table owner, like the migration).
  delete from public.platform_faqs;
  insert into public.platform_faqs (question, answer) values ('Câu một?', 'Một.') returning id into first_id;
  insert into public.platform_faqs (question, answer) values ('Câu hai?', 'Hai.') returning id into second_id;
  insert into public.platform_faqs (question, answer, is_published) values ('Câu ẩn?', 'Ẩn.', false) returning id into hidden_id;
  if (select sort_order from public.platform_faqs where id = second_id) <= (select sort_order from public.platform_faqs where id = first_id) then
    raise exception 'a new question is not placed last';
  end if;
  update public.platform_announcement set is_enabled = true, message = 'Ưu đãi tháng 12', starts_at = now() + interval '1 day', ends_at = null;

  -- Visitors: published questions only, no bar before its start, no writes.
  perform set_config('role', 'anon', true);
  select count(*) into n from public.platform_faqs;
  if n <> 2 then raise exception 'anon sees % questions (want 2 published)', n; end if;
  select count(*) into n from public.platform_announcement;
  if n <> 0 then raise exception 'anon sees the bar before it starts'; end if;
  begin
    insert into public.platform_faqs (question, answer) values ('Spam?', 'x');
    raise exception 'anon could add a question';
  exception when insufficient_privilege then null;
  end;
  perform set_config('role', 'postgres', true);

  update public.platform_announcement set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour';
  perform set_config('role', 'anon', true);
  select count(*) into n from public.platform_announcement;
  if n <> 1 then raise exception 'anon does not see the bar inside its window'; end if;
  perform set_config('role', 'postgres', true);

  -- A shop owner: same view as a visitor, and cannot change anything.
  perform set_config('request.jwt.claim.sub', merchant::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.platform_faqs;
  if n <> 2 then raise exception 'merchant sees % questions', n; end if;
  update public.platform_faqs set answer = 'Đổi' where id = first_id;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'merchant changed a question'; end if;
  delete from public.platform_faqs where id = first_id;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'merchant deleted a question'; end if;
  update public.platform_announcement set message = 'Hack';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'merchant changed the bar'; end if;
  ok := false;
  begin
    perform public.admin_move_platform_faq(second_id, 'up');
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'merchant could reorder'; end if;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- Rules of the bar.
  ok := false;
  begin
    update public.platform_announcement set link_url = '//evil.example', link_label = 'Xem';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'a protocol-relative link was accepted'; end if;
  ok := false;
  begin
    update public.platform_announcement set link_url = 'javascript:alert(1)', link_label = 'Xem';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'a javascript: link was accepted'; end if;
  ok := false;
  begin
    update public.platform_announcement set link_url = '/bang-gia', link_label = null;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'a link without a label was accepted'; end if;
  update public.platform_announcement set link_url = '/login?mode=signup', link_label = 'Đăng ký';
  update public.platform_announcement set link_url = 'https://growdesk.vn/#bang-gia', link_label = 'Xem giá';

  -- A full admin (dedicated account, rolled back): reads hidden questions, edits, moves.
  insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  values (admin_id, 'content-admin-' || admin_id::text || '@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}');
  insert into public.platform_admins (user_id) values (admin_id);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.platform_faqs;
  if n <> 3 then raise exception 'admin sees % questions (want 3 with the hidden one)', n; end if;
  update public.platform_faqs set answer = 'Hai, đã sửa.' where id = second_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'admin could not edit a question'; end if;
  if (select updated_by from public.platform_faqs where id = second_id) is distinct from admin_id then raise exception 'updated_by not stamped'; end if;
  perform public.admin_move_platform_faq(second_id, 'up');
  if (select array_agg(id order by sort_order) from public.platform_faqs) <> array[second_id, first_id, hidden_id] then
    raise exception 'move up gave %', (select array_agg(question order by sort_order) from public.platform_faqs);
  end if;
  perform public.admin_move_platform_faq(second_id, 'up'); -- already first: no change
  perform public.admin_move_platform_faq(hidden_id, 'down'); -- already last: no change
  perform public.admin_move_platform_faq(first_id, 'down');
  if (select array_agg(id order by sort_order) from public.platform_faqs) <> array[second_id, hidden_id, first_id] then
    raise exception 'move down gave %', (select array_agg(question order by sort_order) from public.platform_faqs);
  end if;
  update public.platform_announcement set is_enabled = false;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'admin could not change the bar'; end if;
  delete from public.platform_faqs where id = hidden_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'admin could not delete a question'; end if;
  perform set_config('role', 'postgres', true);
  raise notice 'platform_content: all checks passed';
end; $$;
rollback;
