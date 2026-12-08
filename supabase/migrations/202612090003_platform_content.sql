-- Platform content managed from /admin/content (decided 2026-12-08): the homepage FAQ and one
-- announcement bar on the homepage. Both used to be written in src/app/page.tsx (FAQ) or did not exist.
--
--   * Visitors (anon and signed in) read only what is shown: published questions, and the bar while
--     it is switched on and inside its time window.
--   * Staff with content.manage (full admins included) read and change everything.
--   * In an answer, the text {số ngày dùng thử} is replaced on the homepage by the longest trial of the
--     plans on sale; a question that uses it is hidden while no plan offers a trial.
begin;

-- ---------------------------------------------------------------------------
-- FAQ
create table public.platform_faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(btrim(question)) between 3 and 300),
  answer text not null check (char_length(btrim(answer)) between 1 and 2000),
  -- Filled by platform_faqs_defaults when left out: after the last question.
  sort_order integer not null,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create index platform_faqs_order_idx on public.platform_faqs (sort_order, created_at, id);

-- Who changed what and when comes from the session, not from the form.
create function public.platform_content_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
create trigger platform_faqs_stamp before insert or update on public.platform_faqs
  for each row execute function public.platform_content_stamp();

-- A new question without a position goes last.
create function public.platform_faqs_place_last() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.sort_order is null then
    new.sort_order := coalesce((select max(f.sort_order) from public.platform_faqs f), 0) + 10;
  end if;
  return new;
end;
$$;
create trigger platform_faqs_place_last before insert on public.platform_faqs
  for each row execute function public.platform_faqs_place_last();

alter table public.platform_faqs enable row level security;
create policy platform_faqs_public_read on public.platform_faqs for select to anon, authenticated using (is_published);
create policy platform_faqs_staff_read on public.platform_faqs for select to authenticated using (public.has_platform_permission('content.manage'));
create policy platform_faqs_staff_insert on public.platform_faqs for insert to authenticated with check (public.has_platform_permission('content.manage'));
create policy platform_faqs_staff_update on public.platform_faqs for update to authenticated using (public.has_platform_permission('content.manage')) with check (public.has_platform_permission('content.manage'));
create policy platform_faqs_staff_delete on public.platform_faqs for delete to authenticated using (public.has_platform_permission('content.manage'));
revoke all on public.platform_faqs from anon, authenticated;
grant select on public.platform_faqs to anon;
grant select, insert, update, delete on public.platform_faqs to authenticated;

-- Move one question up or down. Orders are first renumbered 10, 20, 30... so equal values never stick.
create function public.admin_move_platform_faq(faq_id uuid, direction text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_pos integer; neighbour uuid; neighbour_pos integer;
begin
  if public.has_platform_permission('content.manage') is not true then raise exception 'not authorized' using errcode = '42501'; end if;
  if faq_id is null or direction is null or direction not in ('up', 'down') then raise exception 'invalid move' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('public.platform_faqs.sort_order'));
  update public.platform_faqs f set sort_order = r.n * 10
  from (select id, row_number() over (order by sort_order, created_at, id) as n from public.platform_faqs) r
  where f.id = r.id and f.sort_order <> r.n * 10;
  select sort_order into current_pos from public.platform_faqs where id = faq_id;
  if current_pos is null then raise exception 'faq not found' using errcode = 'P0002'; end if;
  if direction = 'up' then
    select id, sort_order into neighbour, neighbour_pos from public.platform_faqs where sort_order < current_pos order by sort_order desc limit 1;
  else
    select id, sort_order into neighbour, neighbour_pos from public.platform_faqs where sort_order > current_pos order by sort_order limit 1;
  end if;
  if neighbour is null then return; end if;
  update public.platform_faqs set sort_order = neighbour_pos where id = faq_id;
  update public.platform_faqs set sort_order = current_pos where id = neighbour;
end;
$$;
revoke all on function public.admin_move_platform_faq(uuid, text) from public, anon;
grant execute on function public.admin_move_platform_faq(uuid, text) to authenticated;

-- The questions that were written in src/app/page.tsx until now, so the homepage stays the same.
insert into public.platform_faqs (question, answer, sort_order) values
  ('Nền tảng phù hợp với loại cửa hàng nào?', 'Hiện nền tảng dành cho quán ăn và quán đồ uống: thực đơn có ảnh, tùy chọn món (size, topping), giờ nhận đơn, giao hàng hoặc nhận tại quán.', 10),
  ('Tôi có cần biết thiết kế hay lập trình không?', 'Không. Bạn chọn mẫu giao diện và màu sắc, thêm logo và món ăn, rồi chia sẻ đường dẫn cho khách. Mọi thứ đều chỉnh trong trang quản lý.', 20),
  ('Có được dùng thử miễn phí không?', 'Có. Mỗi tài khoản được dùng thử miễn phí tối đa {số ngày dùng thử} ngày với gói có ưu đãi dùng thử. Trước khi hết hạn, hệ thống sẽ nhắc bạn chọn gói.', 30),
  ('Khách thanh toán thế nào? Tiền về đâu?', 'Khách trả tiền mặt khi nhận món hoặc chuyển khoản bằng mã QR. Tiền chuyển khoản về thẳng tài khoản ngân hàng của quán, nền tảng không giữ tiền. Khi kết nối SePay, đơn chuyển khoản được tự xác nhận.', 40),
  ('Khách có cần tạo tài khoản để đặt món không?', 'Không. Khách chỉ cần nhập tên, số điện thoại và email. Sau khi đặt, khách nhận mã đơn để tra cứu trạng thái bằng mã đơn và số điện thoại.', 50),
  ('Quán có giao hàng được không?', 'Có. Bạn bật giao hàng, đặt bán kính và phí giao; khách ngoài bán kính có thể chọn nhận tại quán. Bạn cũng đặt được giờ nhận đơn theo từng ngày, tối đa 3 khung giờ.', 60),
  ('Tôi đổi hoặc nâng cấp gói được không?', 'Được. Nâng cấp có hiệu lực ngay và bạn chỉ trả phần chênh lệch cho thời gian còn lại. Chuyển sang gói thấp hơn sẽ áp dụng từ kỳ tiếp theo.', 70),
  ('Hết hạn gói thì cửa hàng có bị xóa không?', 'Không. Cửa hàng chỉ tạm ngưng nhận đơn mới và các tính năng của gói bị khóa; thực đơn, đơn hàng và khách hàng vẫn được giữ nguyên. Gia hạn là hoạt động lại ngay.', 80);

-- ---------------------------------------------------------------------------
-- Announcement bar: a single row, switched off until an admin writes it.
create table public.platform_announcement (
  id boolean primary key default true check (id),
  is_enabled boolean not null default false,
  message text not null default '' check (char_length(message) <= 200),
  tone text not null default 'info' check (tone in ('info', 'promo', 'warning')),
  -- A site path ("/..." but not "//...") or an https address; the label goes with it.
  link_url text check (link_url is null or (char_length(link_url) <= 500 and link_url ~ '^(/([^/\\]|$)|https://)' and link_url !~ '\s')),
  link_label text check (link_label is null or char_length(btrim(link_label)) between 1 and 40),
  starts_at timestamptz,
  ends_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  check ((link_url is null) = (link_label is null)),
  check (starts_at is null or ends_at is null or ends_at > starts_at),
  check (not is_enabled or char_length(btrim(message)) >= 3)
);
insert into public.platform_announcement (id) values (true);
create trigger platform_announcement_stamp before update on public.platform_announcement
  for each row execute function public.platform_content_stamp();

alter table public.platform_announcement enable row level security;
create policy platform_announcement_public_read on public.platform_announcement for select to anon, authenticated
  using (is_enabled and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
create policy platform_announcement_staff_read on public.platform_announcement for select to authenticated using (public.has_platform_permission('content.manage'));
create policy platform_announcement_staff_update on public.platform_announcement for update to authenticated using (public.has_platform_permission('content.manage')) with check (public.has_platform_permission('content.manage'));
revoke all on public.platform_announcement from anon, authenticated;
grant select on public.platform_announcement to anon;
grant select, update on public.platform_announcement to authenticated;

commit;
