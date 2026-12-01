-- Legal documents, part 2: notifications, admin reporting and the first drafts.
--
-- * platform_notifications gets the category 'legal'. admin_notify_legal_version() tells every store
--   about a published (or scheduled) version, once per version (logged as a 'notified' event).
-- * admin_legal_acceptance_summary(): for each document that requires acceptance and has a version in
--   effect, how many dashboard users (store owners and staff) have accepted or declined it.
-- * admin_legal_acceptances(): the acceptance log with each user's email, filtered and paged.
-- * Drafts of the terms of service and the privacy policy, converted from the former hard-coded
--   pages. They are drafts for legal review: sections marked "[Cần bổ sung: …]" still need content.
--   Nothing is published, so nobody is asked to accept anything yet.
begin;

-- The category check was declared inline without a name, so find it by its definition.
do $$
declare constraint_name text;
begin
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.platform_notifications'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%maintenance%'
  loop
    execute format('alter table public.platform_notifications drop constraint %I', constraint_name);
  end loop;
end $$;
alter table public.platform_notifications add constraint platform_notifications_category_check
  check (category in ('general', 'maintenance', 'feature', 'payment', 'expiry', 'legal'));

alter table public.legal_document_events drop constraint legal_document_events_action_check;
alter table public.legal_document_events add constraint legal_document_events_action_check
  check (action in ('draft_created', 'draft_discarded', 'draft_restored', 'published', 'notified',
    'document_updated', 'document_archived', 'document_reactivated'));

create function public.admin_notify_legal_version(target_version uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.legal_admin_guard();
  published public.legal_document_versions%rowtype;
  doc public.legal_documents%rowtype;
  max_length integer;
  notice_body text;
  notice uuid;
  store_count integer;
begin
  select * into published from public.legal_document_versions v where v.id = target_version and v.status = 'published';
  if not found then raise exception 'legal_version_not_found' using errcode = 'P0002'; end if;
  select * into doc from public.legal_documents d where d.id = published.document_id and d.scope = 'platform' for update;
  if not found or doc.status <> 'active' then raise exception 'legal_document_archived' using errcode = 'P0001'; end if;
  if exists (select 1 from public.legal_document_events e where e.version_id = published.id and e.action = 'notified') then
    raise exception 'legal_already_notified' using errcode = 'P0001';
  end if;

  -- The essentials first, the change summary last, so a short length limit only trims the summary.
  notice_body := 'Phiên bản ' || published.version_number || ' có hiệu lực từ '
    || to_char(published.effective_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI "ngày" DD/MM/YYYY') || '.'
    || case when published.requires_reacceptance then ' Bạn cần đọc và đồng ý với phiên bản mới để tiếp tục sử dụng trang quản lý.' else '' end
    || ' Xem văn bản tại /phap-ly/' || doc.slug || '.'
    || case when btrim(published.change_summary) <> '' then ' Nội dung thay đổi: ' || btrim(published.change_summary) else '' end;
  select o.max_notification_length into max_length from public.platform_operations_settings o where o.id = true;
  if char_length(notice_body) > coalesce(max_length, 4000) then
    notice_body := left(notice_body, coalesce(max_length, 4000) - 1) || '…';
  end if;

  insert into public.platform_notifications (title, body, category, audience, created_by)
    values (left('Cập nhật ' || published.title, 160), notice_body, 'legal', 'all', actor) returning id into notice;
  insert into public.platform_notification_recipients (notification_id, store_id)
    select notice, s.id from public.stores s;
  get diagnostics store_count = row_count;
  insert into public.legal_document_events (document_id, version_id, action, actor_id, detail)
    values (doc.id, published.id, 'notified', actor, jsonb_build_object('notification_id', notice, 'stores', store_count));
  return notice;
end;
$$;

create function public.admin_legal_acceptance_summary()
returns table (document_id uuid, version_id uuid, version_number integer, required_version_number integer,
  subject_count bigint, accepted_count bigint, declined_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.legal_admin_guard();
  return query
  with subjects as (
    select distinct m.user_id from public.store_members m where m.role in ('owner', 'staff')
  ), docs as (
    select d.id, public.legal_current_version_id(d.id) as current_id, public.legal_required_version_number(d.id) as required
    from public.legal_documents d
    where d.scope = 'platform' and d.status = 'active' and d.requires_acceptance
  )
  select docs.id, docs.current_id, v.version_number, docs.required,
    (select count(*) from subjects),
    (select count(*) from subjects s where exists (
      select 1 from public.legal_acceptances a join public.legal_document_versions av on av.id = a.version_id
      where a.user_id = s.user_id and a.document_id = docs.id and a.decision = 'accepted' and av.version_number >= docs.required)),
    (select count(distinct a.user_id) from public.legal_acceptances a
      where a.version_id = docs.current_id and a.decision = 'declined' and a.user_id in (select s.user_id from subjects s))
  from docs
  join public.legal_document_versions v on v.id = docs.current_id
  where docs.required is not null;
end;
$$;

create function public.admin_legal_acceptances(filter_document uuid default null, filter_decision text default null,
  filter_email text default null, filter_from timestamptz default null, filter_to timestamptz default null,
  page_size integer default 50, page_offset integer default 0)
returns table (id uuid, user_id uuid, email text, document_id uuid, document_title text, version_number integer,
  decision text, method text, source text, session_id uuid, evidence jsonb, created_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  pattern text;
begin
  perform public.legal_admin_guard();
  if page_size is null or page_size not between 1 and 1000 or page_offset is null or page_offset < 0 then
    raise exception 'legal_invalid_page' using errcode = '22023';
  end if;
  if filter_decision is not null and filter_decision not in ('accepted', 'declined') then
    raise exception 'legal_invalid_decision' using errcode = '22023';
  end if;
  if nullif(btrim(filter_email), '') is not null then
    pattern := '%' || replace(replace(replace(btrim(filter_email), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
  select a.id, a.user_id, u.email::text, a.document_id, d.title, v.version_number, a.decision, a.method, a.source,
    a.session_id, a.evidence, a.created_at, count(*) over ()
  from public.legal_acceptances a
  join auth.users u on u.id = a.user_id
  join public.legal_documents d on d.id = a.document_id
  join public.legal_document_versions v on v.id = a.version_id
  where (filter_document is null or a.document_id = filter_document)
    and (filter_decision is null or a.decision = filter_decision)
    and (pattern is null or u.email ilike pattern)
    and (filter_from is null or a.created_at >= filter_from)
    and (filter_to is null or a.created_at < filter_to)
  order by a.created_at desc, a.id
  limit page_size offset page_offset;
end;
$$;

revoke all on function public.admin_notify_legal_version(uuid), public.admin_legal_acceptance_summary(),
  public.admin_legal_acceptances(uuid, text, text, timestamptz, timestamptz, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_notify_legal_version(uuid), public.admin_legal_acceptance_summary(),
  public.admin_legal_acceptances(uuid, text, text, timestamptz, timestamptz, integer, integer) to authenticated;

-- First drafts, written by the earliest platform admin. Skipped when the document already has a
-- version (e.g. an admin started writing before this migration ran) or when there is no admin yet.
with seed (document_type, content) as (
  values
    ('terms_of_service', $terms${"intro":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Điều khoản này là thỏa thuận giữa GrowDesk và người dùng khi sử dụng nền tảng. Bằng việc đăng ký tài khoản hoặc sử dụng nền tảng, bạn đồng ý với các điều khoản dưới đây và "},{"type":"text","text":"Chính sách bảo mật","marks":[{"type":"link","attrs":{"href":"/phap-ly/chinh-sach-bao-mat"}}]},{"type":"text","text":"."}]}]},"sections":[{"id":"pham-vi","title":"Phạm vi áp dụng","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"GrowDesk cung cấp phần mềm giúp cửa hàng tạo website bán hàng, nhận và quản lý đơn hàng, thiết lập thanh toán và giao nhận. Hiện nền tảng phục vụ quán ăn và quán đồ uống."}]},{"type":"paragraph","content":[{"type":"text","text":"GrowDesk là bên cung cấp công cụ. GrowDesk không phải là bên bán món ăn, không tham gia vào giao dịch mua bán giữa cửa hàng và khách, và không giữ tiền khách thanh toán cho cửa hàng."}]}]}},{"id":"dinh-nghia","title":"Định nghĩa","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nền tảng:","marks":[{"type":"bold"}]},{"type":"text","text":" website, trang quản lý và các dịch vụ do GrowDesk vận hành."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Chủ cửa hàng:","marks":[{"type":"bold"}]},{"type":"text","text":" người đăng ký tài khoản, tạo cửa hàng và chịu trách nhiệm về cửa hàng đó."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nhân viên:","marks":[{"type":"bold"}]},{"type":"text","text":" người được chủ cửa hàng mời vào quản lý cửa hàng với quyền hạn do chủ cửa hàng cấp."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khách mua hàng:","marks":[{"type":"bold"}]},{"type":"text","text":" người đặt món trên website của cửa hàng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Gói dịch vụ:","marks":[{"type":"bold"}]},{"type":"text","text":" gói trả phí (hoặc dùng thử) quyết định các tính năng và giới hạn cửa hàng được dùng."}]}]}]}]}},{"id":"tai-khoan","title":"Tài khoản","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Bạn cần cung cấp email hợp lệ và thông tin chính xác khi đăng ký, và cập nhật khi có thay đổi."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Bạn chịu trách nhiệm giữ bí mật mật khẩu và mọi hoạt động diễn ra trong tài khoản của mình, kể cả hoạt động của nhân viên bạn đã mời."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Hãy báo cho chúng tôi ngay khi phát hiện tài khoản bị truy cập trái phép."}]}]}]}]}},{"id":"goi-dich-vu","title":"Gói dịch vụ và phí","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Giá, thời hạn, tính năng và giới hạn của từng gói (số món, số nhân viên, số đơn mỗi tháng) được công bố tại "},{"type":"text","text":"Bảng giá","marks":[{"type":"link","attrs":{"href":"/#bang-gia"}}]},{"type":"text","text":" và trong trang Gói dịch vụ."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Gói có ưu đãi dùng thử được kích hoạt miễn phí; mỗi tài khoản chỉ được dùng thử một lần."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Phí gói được thanh toán bằng chuyển khoản theo thông tin và nội dung chuyển khoản hiển thị khi mua. Gói có hiệu lực sau khi khoản thanh toán được xác nhận."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nâng cấp lên gói cao hơn có hiệu lực ngay; bạn trả phần chênh lệch tương ứng với thời gian còn lại của kỳ hiện tại. Chuyển sang gói thấp hơn áp dụng từ kỳ tiếp theo."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Giá gói có thể thay đổi. Giá mới áp dụng cho lần mua hoặc gia hạn tiếp theo, không ảnh hưởng thời gian bạn đã thanh toán."}]}]}]}]}},{"id":"het-han","title":"Hết hạn, gia hạn và hoàn phí","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Hệ thống nhắc bạn trước khi gói hoặc thời gian dùng thử hết hạn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khi hết hạn, cửa hàng tạm ngưng nhận đơn mới và các tính năng của gói bị khóa. Dữ liệu cửa hàng (thực đơn, đơn hàng, khách hàng) vẫn được giữ; gia hạn là cửa hàng hoạt động lại."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Trừ khi pháp luật có quy định khác hoặc hai bên có thỏa thuận khác, phí gói đã thanh toán không được hoàn lại."}]}]}]}]}},{"id":"trach-nhiem-cua-hang","title":"Trách nhiệm của cửa hàng","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Cung cấp thông tin cửa hàng, món ăn, giá bán và hình ảnh chính xác, không gây nhầm lẫn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tuân thủ pháp luật về kinh doanh, an toàn thực phẩm, thuế và bảo vệ người tiêu dùng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Xác nhận, chuẩn bị và giao (hoặc trao) đơn hàng như đã cam kết; xử lý khiếu nại, đổi trả và hoàn tiền với khách của mình."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Bảo vệ dữ liệu khách mua hàng mà cửa hàng xem được và chỉ dùng dữ liệu đó để phục vụ đơn hàng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Chịu trách nhiệm về tài khoản ngân hàng nhận tiền đã khai báo và các mã khuyến mãi cửa hàng tạo ra."}]}]}]}]}},{"id":"don-hang","title":"Đơn hàng và thanh toán của khách","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Đơn hàng là giao dịch trực tiếp giữa cửa hàng và khách. Cửa hàng quyết định nhận, từ chối hoặc hủy đơn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khách thanh toán tiền mặt khi nhận món hoặc chuyển khoản bằng mã QR về thẳng tài khoản ngân hàng của cửa hàng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khi cửa hàng kết nối dịch vụ đối soát giao dịch (SePay), đơn chuyển khoản được tự xác nhận khi đúng tài khoản, mã đơn và số tiền. Nếu chưa kết nối, cửa hàng tự xác nhận."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Phí giao hàng, bán kính giao và giờ nhận đơn do cửa hàng thiết lập."}]}]}]}]}},{"id":"dich-vu-ben-thu-ba","title":"Dịch vụ bên thứ ba","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"[Cần bổ sung: điều khoản về các dịch vụ bên thứ ba mà nền tảng tích hợp (lưu trữ dữ liệu, email, đối soát chuyển khoản SePay, bản đồ) và giới hạn trách nhiệm khi các dịch vụ này gặp sự cố]","marks":[{"type":"bold"}]}]}]}},{"id":"noi-dung","title":"Nội dung và quyền sở hữu","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Cửa hàng giữ quyền đối với nội dung mình đưa lên (tên, logo, ảnh món, mô tả). Cửa hàng cho phép GrowDesk lưu trữ và hiển thị nội dung này để vận hành website của cửa hàng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Cửa hàng cam kết có quyền sử dụng nội dung đã đăng và không vi phạm quyền của người khác."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Phần mềm, giao diện mẫu và thương hiệu GrowDesk thuộc về GrowDesk."}]}]}]}]}},{"id":"hanh-vi-cam","title":"Hành vi bị cấm","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Bán hàng hóa, dịch vụ bị pháp luật cấm hoặc hạn chế kinh doanh mà không đủ điều kiện."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Đăng nội dung lừa đảo, giả mạo, xúc phạm hoặc vi phạm quyền sở hữu trí tuệ."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tìm cách truy cập dữ liệu của cửa hàng khác, dò quét, tấn công hoặc làm gián đoạn nền tảng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Dùng nền tảng để gửi tin rác hoặc thu thập dữ liệu người khác trái phép."}]}]}]}]}},{"id":"tam-ngung","title":"Tạm ngưng và chấm dứt","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"GrowDesk có thể tạm ngưng hoặc chấm dứt cửa hàng, tài khoản vi phạm điều khoản này hoặc theo yêu cầu của cơ quan có thẩm quyền, và sẽ thông báo lý do khi có thể. Bạn có thể ngừng sử dụng nền tảng bất cứ lúc nào bằng cách liên hệ chúng tôi."}]}]}},{"id":"du-lieu-khi-cham-dut","title":"Xử lý dữ liệu khi chấm dứt","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"[Cần bổ sung: thời hạn giữ dữ liệu cửa hàng sau khi chấm dứt dịch vụ, cách chủ cửa hàng yêu cầu xuất hoặc xóa dữ liệu, và phần dữ liệu phải lưu theo quy định về kế toán, thuế]","marks":[{"type":"bold"}]}]}]}},{"id":"gioi-han","title":"Giới hạn trách nhiệm","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Chúng tôi nỗ lực duy trì nền tảng ổn định nhưng không cam kết hoạt động liên tục, không lỗi; có thể có thời gian bảo trì hoặc sự cố ngoài tầm kiểm soát."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"GrowDesk không chịu trách nhiệm về chất lượng món ăn, việc giao nhận, tranh chấp thanh toán giữa cửa hàng và khách, hoặc sự cố của ngân hàng và dịch vụ bên thứ ba."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Trong phạm vi pháp luật cho phép, trách nhiệm của GrowDesk với mỗi cửa hàng không vượt quá số phí cửa hàng đã trả cho GrowDesk trong 3 tháng gần nhất."}]}]}]}]}},{"id":"thay-doi","title":"Thay đổi điều khoản","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Chúng tôi có thể cập nhật điều khoản này. Mỗi phiên bản ghi rõ ngày có hiệu lực. Khi có thay đổi quan trọng, chúng tôi thông báo trong trang quản lý và bạn cần đọc, bấm đồng ý với phiên bản mới để tiếp tục sử dụng trang quản lý."}]}]}},{"id":"luat-ap-dung","title":"Luật áp dụng và giải quyết tranh chấp","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Điều khoản này được điều chỉnh theo pháp luật Việt Nam. Tranh chấp được ưu tiên giải quyết bằng thương lượng; nếu không thành, các bên có thể đưa ra cơ quan có thẩm quyền tại Việt Nam."}]}]}},{"id":"lien-he","title":"Liên hệ","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Mọi câu hỏi về điều khoản này, vui lòng liên hệ GrowDesk theo thông tin liên hệ bên dưới."}]},{"type":"paragraph","content":[{"type":"text","text":"[Cần bổ sung: tên doanh nghiệp hoặc hộ kinh doanh, mã số thuế, địa chỉ trụ sở và người đại diện]","marks":[{"type":"bold"}]}]}]}}]}$terms$::jsonb),
    ('privacy_policy', $privacy${"intro":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Chính sách này giải thích GrowDesk thu thập dữ liệu cá nhân nào, dùng để làm gì, chia sẻ với ai và bạn có những quyền gì. Chính sách áp dụng cho chủ cửa hàng, nhân viên và khách đặt món trên các website tạo bằng GrowDesk."}]}]},"sections":[{"id":"pham-vi","title":"Phạm vi","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Chính sách áp dụng cho trang giới thiệu, trang quản lý cửa hàng, website của các cửa hàng và trang tra cứu đơn hàng do GrowDesk vận hành. Đọc kèm "},{"type":"text","text":"Điều khoản dịch vụ","marks":[{"type":"link","attrs":{"href":"/phap-ly/dieu-khoan-dich-vu"}}]},{"type":"text","text":"."}]}]}},{"id":"du-lieu","title":"Dữ liệu được thu thập","body":{"type":"doc","content":[{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Chủ cửa hàng và nhân viên"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Thông tin tài khoản: email, mật khẩu (được lưu dưới dạng đã mã hóa một chiều), tên hiển thị, số điện thoại nếu bạn cung cấp."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Thông tin cửa hàng: tên, đường dẫn, địa chỉ, vị trí trên bản đồ, số điện thoại, liên kết Zalo/Facebook, logo, ảnh và mô tả món."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Thông tin nhận tiền: ngân hàng, số tài khoản và tên chủ tài khoản để tạo mã QR cho khách."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Thông tin gói dịch vụ: gói đã mua, số tiền, mã chuyển khoản, thời hạn và hóa đơn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nội dung hỗ trợ: tin nhắn, tệp đính kèm và yêu cầu hỗ trợ bạn gửi cho chúng tôi."}]}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Khách đặt món"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Họ tên, số điện thoại, email nhận mã đơn và ghi chú cho cửa hàng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khi chọn giao hàng: địa chỉ và vị trí giao hàng để tính khoảng cách."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nội dung đơn: món, số lượng, giá, mã khuyến mãi, cách nhận và cách thanh toán."}]}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Dữ liệu kỹ thuật"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Phiên đăng nhập và các thông tin trình duyệt gửi kèm khi truy cập (như địa chỉ IP), cần thiết để giữ bạn đăng nhập và bảo vệ hệ thống."}]}]}]}]}},{"id":"muc-dich","title":"Mục đích sử dụng","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tạo và vận hành tài khoản, cửa hàng và website bán hàng."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tiếp nhận, chuyển đơn đến cửa hàng, gửi email mã đơn và cho phép khách tra cứu trạng thái đơn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tạo mã QR chuyển khoản và xác nhận thanh toán."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Quản lý gói dịch vụ, gửi thông báo và nhắc gia hạn."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Hỗ trợ người dùng, bảo mật, phòng chống gian lận và tuân thủ pháp luật."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Chúng tôi không bán dữ liệu cá nhân và không dùng dữ liệu khách đặt món để quảng cáo."}]}]}},{"id":"vai-tro","title":"Dữ liệu khách của cửa hàng","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Khi khách đặt món, cửa hàng là bên quyết định việc sử dụng thông tin của khách để phục vụ đơn hàng. GrowDesk lưu trữ và xử lý thông tin đó thay mặt cửa hàng để vận hành việc đặt món. Mỗi cửa hàng chỉ xem được dữ liệu đơn hàng của chính mình."}]},{"type":"paragraph","content":[{"type":"text","text":"Nếu bạn là khách và muốn sửa hoặc xóa thông tin trong đơn, hãy liên hệ cửa hàng đã đặt; bạn cũng có thể liên hệ chúng tôi để được hỗ trợ."}]}]}},{"id":"chia-se","title":"Chia sẻ với bên thứ ba","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Chúng tôi chỉ chia sẻ dữ liệu ở mức cần thiết với:"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Cửa hàng","marks":[{"type":"bold"}]},{"type":"text","text":" bạn đặt món: nhận thông tin đơn để chuẩn bị và giao món."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Supabase:","marks":[{"type":"bold"}]},{"type":"text","text":" lưu trữ cơ sở dữ liệu, tệp và xử lý đăng nhập."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Nhà cung cấp email (SMTP):","marks":[{"type":"bold"}]},{"type":"text","text":" gửi email mã đơn, lời mời nhân viên và thông báo tài khoản."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"SePay:","marks":[{"type":"bold"}]},{"type":"text","text":" khi cửa hàng hoặc nền tảng kết nối, SePay gửi thông tin giao dịch chuyển khoản (số tiền, nội dung, tài khoản nhận) để đối soát tự động."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Stadia Maps / OpenStreetMap:","marks":[{"type":"bold"}]},{"type":"text","text":" cung cấp hình nền bản đồ khi bạn ghim vị trí; trình duyệt của bạn tải bản đồ trực tiếp từ dịch vụ này."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Google Fonts:","marks":[{"type":"bold"}]},{"type":"text","text":" cung cấp phông chữ cho trang giới thiệu, các trang pháp lý và một số trang thông báo; trình duyệt tải phông trực tiếp từ Google."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Cơ quan nhà nước có thẩm quyền:","marks":[{"type":"bold"}]},{"type":"text","text":" khi có yêu cầu theo quy định pháp luật."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Liên kết Zalo, Facebook hoặc Google Maps trên website cửa hàng chỉ mở dịch vụ đó khi bạn bấm vào; khi đó chính sách của dịch vụ đó được áp dụng."}]}]}},{"id":"chuyen-du-lieu-ra-nuoc-ngoai","title":"Chuyển dữ liệu ra nước ngoài","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"[Cần bổ sung: khu vực đặt máy chủ của Supabase và các nhà cung cấp khác, dữ liệu nào được lưu hoặc xử lý ngoài Việt Nam, và việc đáp ứng quy định về chuyển dữ liệu cá nhân ra nước ngoài]","marks":[{"type":"bold"}]}]}]}},{"id":"cookie","title":"Cookie và bộ nhớ trình duyệt","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Cookie đăng nhập:","marks":[{"type":"bold"}]},{"type":"text","text":" giữ phiên đăng nhập của chủ cửa hàng, nhân viên và quản trị viên."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Bộ nhớ trình duyệt (localStorage, sessionStorage):","marks":[{"type":"bold"}]},{"type":"text","text":" lưu giỏ hàng đang chọn, chế độ sáng/tối của trang giới thiệu và tùy chọn âm thanh thông báo."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Chúng tôi không dùng cookie quảng cáo hay theo dõi của bên thứ ba."}]}]}},{"id":"bao-ve","title":"Lưu trữ và bảo vệ","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Dữ liệu được truyền qua kết nối mã hóa (HTTPS)."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Quyền truy cập được kiểm soát ở máy chủ: mỗi cửa hàng và nhân viên chỉ truy cập được dữ liệu của cửa hàng mình theo vai trò được cấp."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Mật khẩu được mã hóa một chiều; thông tin bí mật của cấu hình email và kết nối thanh toán được mã hóa khi lưu."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Chỉ người có nhiệm vụ mới được truy cập dữ liệu để vận hành và hỗ trợ."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Không hệ thống nào an toàn tuyệt đối. Nếu xảy ra sự cố ảnh hưởng đến dữ liệu của bạn, chúng tôi sẽ thông báo và phối hợp xử lý theo quy định."}]}]}},{"id":"thoi-gian","title":"Thời gian lưu trữ","body":{"type":"doc","content":[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Dữ liệu tài khoản và cửa hàng được lưu trong thời gian tài khoản còn sử dụng, kể cả khi gói hết hạn, để bạn có thể gia hạn và tiếp tục."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Đơn hàng và chứng từ thanh toán được lưu theo thời hạn pháp luật yêu cầu về kế toán, thuế."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khi bạn yêu cầu xóa, dữ liệu không còn cần thiết sẽ được xóa hoặc ẩn danh, trừ phần pháp luật yêu cầu phải lưu."}]}]}]}]}},{"id":"quyen","title":"Quyền của bạn","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Theo pháp luật Việt Nam về bảo vệ dữ liệu cá nhân, bạn có quyền:"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Được biết và xem dữ liệu cá nhân của mình;"}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Yêu cầu chỉnh sửa dữ liệu chưa chính xác (phần lớn có thể tự sửa trong trang quản lý);"}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Rút lại sự đồng ý, yêu cầu hạn chế xử lý hoặc xóa dữ liệu;"}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Khiếu nại, tố cáo về việc xử lý dữ liệu."}]}]}]},{"type":"paragraph","content":[{"type":"text","text":"Để thực hiện các quyền này, hãy liên hệ chúng tôi theo mục bên dưới. Chúng tôi có thể cần xác minh danh tính trước khi xử lý yêu cầu."}]}]}},{"id":"thay-doi","title":"Thay đổi chính sách","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Chính sách có thể được cập nhật khi nền tảng thay đổi. Ngày cập nhật ở đầu trang cho biết phiên bản hiện hành; thay đổi quan trọng sẽ được thông báo trong trang quản lý hoặc qua email."}]}]}},{"id":"lien-he","title":"Liên hệ","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Mọi câu hỏi hoặc yêu cầu về dữ liệu cá nhân, vui lòng liên hệ GrowDesk theo thông tin liên hệ bên dưới."}]},{"type":"paragraph","content":[{"type":"text","text":"[Cần bổ sung: tên doanh nghiệp hoặc hộ kinh doanh, mã số thuế, địa chỉ trụ sở và đầu mối phụ trách bảo vệ dữ liệu cá nhân]","marks":[{"type":"bold"}]}]}]}}]}$privacy$::jsonb)
), author as (
  select p.user_id from public.platform_admins p order by p.created_at, p.user_id limit 1
), inserted as (
  insert into public.legal_document_versions (document_id, title, content, created_by, updated_by)
  select d.id, d.title, seed.content, author.user_id, author.user_id
  from seed
  join public.legal_documents d on d.scope = 'platform' and d.document_type = seed.document_type
  cross join author
  where not exists (select 1 from public.legal_document_versions v where v.document_id = d.id)
  returning id, document_id, created_by
)
insert into public.legal_document_events (document_id, version_id, action, actor_id, detail)
select inserted.document_id, inserted.id, 'draft_created', inserted.created_by, jsonb_build_object(
  'source', 'migration 202612010005',
  'note', 'Dự thảo chuyển từ trang pháp lý cũ, cần người có chuyên môn rà soát trước khi xuất bản. Các mục ghi [Cần bổ sung] chưa có nội dung.')
from inserted;

commit;

-- Rollback (before any legal notification was sent):
-- begin;
-- drop function public.admin_legal_acceptances(uuid, text, text, timestamptz, timestamptz, integer, integer),
--   public.admin_legal_acceptance_summary(), public.admin_notify_legal_version(uuid);
-- delete from public.legal_document_events where action = 'draft_created' and detail ->> 'source' = 'migration 202612010005';
-- delete from public.legal_document_versions where status = 'draft' and document_id in (
--   select id from public.legal_documents where document_type in ('terms_of_service', 'privacy_policy'));
-- alter table public.legal_document_events drop constraint legal_document_events_action_check;
-- alter table public.legal_document_events add constraint legal_document_events_action_check
--   check (action in ('draft_created', 'draft_discarded', 'draft_restored', 'published',
--     'document_updated', 'document_archived', 'document_reactivated'));
-- alter table public.platform_notifications drop constraint platform_notifications_category_check;
-- alter table public.platform_notifications add constraint platform_notifications_category_check
--   check (category in ('general', 'maintenance', 'feature', 'payment', 'expiry'));
-- commit;
