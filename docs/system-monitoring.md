# Giám sát hệ thống GrowDesk

## Chạy trên Supabase Web Test

Kiểm tra tên project Test trong SQL Editor trước khi chạy migration `202611260002_system_monitoring.sql`. Migration dùng bảng cửa hàng có sẵn và chỉ tạo đối tượng giám sát. Tài khoản thuộc `platform_admins` là quản trị toàn quyền theo mô hình hiện tại. Quản trị toàn quyền có thể cấp hoặc thu hồi quyền đọc kỹ thuật cho tài khoản nền tảng chuyên dụng tại Cấu hình cảnh báo. Người được cấp quyền mở /admin/monitoring/api, chỉ xem được các trang kỹ thuật. Quyền ghi, dữ liệu kinh doanh và nhật ký bảo mật dành cho quản trị toàn quyền. Trang, thao tác xử lý và API kiểm tra phiên đăng nhập tại server. Bảng và RPC giám sát dành riêng cho service role.

Trong SQL Editor của Test, chạy `supabase/tests/system_monitoring.sql`. Bộ kiểm thử tự rollback. Trong ứng dụng Test, mở **Giám sát hệ thống → Dịch vụ kết nối**, bấm kiểm tra lại rồi mở Cơ sở dữ liệu và Yêu cầu API. Dữ liệu xuất hiện sau khi bộ thu thập xử lý xong phản hồi. Thử cùng URL với tài khoản cửa hàng để kiểm tra luồng từ chối thực tế.

## Thu thập và lưu giữ

Route Handler ghi tên route tĩnh, phương thức, mã kết quả và thời gian. Số đo là thời gian chạy handler. Lỗi do Next bắt ngoài Route Handler được ghi bằng mẫu route. Server Actions nghiệp vụ không có HTTP endpoint riêng trong bảng API. Thời gian database bao gồm lượt đi và về qua Supabase Data API. Các lỗi được nhóm theo nguồn, loại và mã kết quả.

Nếu pg_cron đã bật khi áp dụng migration, lịch đánh giá cảnh báo chạy mỗi phút, lịch xóa mẫu trên 31 ngày chạy mỗi ngày. Kiểm tra hai job `growdesk-monitor-alerts` và `growdesk-monitor-retention` trong Supabase Cron. Nếu hệ thống không có pg_cron, lên lịch gọi RPC `monitor_evaluate()` mỗi phút và chạy câu lệnh dọn mẫu trong migration mỗi ngày bằng tài khoản vận hành. Quy tắc chỉ đánh giá khi có mẫu phù hợp. Tiếp nhận hoặc đóng sự cố tại Cấu hình cảnh báo.

## Nguồn đo tùy chọn

- Scheduler bên ngoài có thể gọi POST `/api/monitoring/collect` mỗi phút với header Authorization Bearer chứa `MONITOR_COLLECTOR_TOKEN` do môi trường Test cấp. Trang dịch vụ cũng chạy kiểm tra khi được mở. Timeout dùng `MONITOR_HEALTH_TIMEOUT_MS` trong khoảng 500–10000 ms.
- Để kiểm tra dịch vụ bổ sung, đặt URL endpoint chỉ đọc và hỗ trợ HEAD trong các biến server `MONITOR_HEALTH_PAYMENT_URL`, `MONITOR_HEALTH_SHIPPING_URL`, `MONITOR_HEALTH_EMAIL_URL`, `MONITOR_HEALTH_AI_URL`, `MONITOR_HEALTH_DOMAIN_URL`. Chọn endpoint health của đúng môi trường. Với Domain / SSL, kết quả là khả năng kết nối HTTPS đến endpoint, không đo số ngày còn lại của chứng chỉ.
- Hạ tầng đọc Prometheus qua `MONITOR_PROMETHEUS_URL`, token server tùy chọn `MONITOR_PROMETHEUS_TOKEN` và các biểu thức `MONITOR_PROMQL_CPU`, `MONITOR_PROMQL_MEMORY`, `MONITOR_PROMQL_DISK`, `MONITOR_PROMQL_NETWORK`, `MONITOR_PROMQL_UPTIME`. Mỗi truy vấn cần trả về một chuỗi của deployment, đơn vị tương ứng là %, %, %, B/s và giây.
- Khi môi trường có SDK Sentry hoặc OpenTelemetry, trong hook register của Next phía Node đăng ký `registerMonitoringAdapter(sentryAdapter(sdk))` hoặc `registerMonitoringAdapter(otelAdapter(meter))` từ `src/lib/monitoring/adapters.ts`. Nhà vận hành cấu hình đích nhận và chính sách xử lý dữ liệu trong SDK.
- Lịch sử Tác vụ nền đến từ pg_cron. Trang Từ chối truy cập đọc nhật ký thay đổi quyền hiện có và mã từ chối API. Các sự kiện đăng nhập trực tiếp tại Supabase Auth cần thêm nguồn nhật ký Auth. Tất cả thời gian trên bảng hiển thị theo giờ Việt Nam hoặc mang múi giờ trong timestamp.


## Email cảnh báo (migration `202612020008_monitor_alert_notifications.sql`)

Migration tạo 5 quy tắc mặc định nếu bảng `monitor_rules` đang trống: tỷ lệ lỗi API trên 25 %, API chậm hơn 3 giây, database chậm hơn 1,5 giây, có tác vụ pg_cron thất bại, kiểm tra dịch vụ ngoài thất bại quá 2 lần. Các ngưỡng đo trong 15 phút (tác vụ nền: 10 phút) và chỉnh được tại Cấu hình cảnh báo.

Từ migration `202612090007`: tỷ lệ lỗi API chỉ tính lỗi 5xx (4xx như webhook sai khóa, form không hợp lệ, giới hạn tần suất là hệ thống từ chối đúng; 401 vẫn có ở chỉ số từ chối đăng nhập). Tỷ lệ lỗi và thời gian phản hồi API chỉ được đánh giá khi có ít nhất 5 yêu cầu trong khung thời gian, để một yêu cầu đơn lẻ không mở sự cố; riêng từ 3 lỗi 5xx trở lên vẫn báo dù ít yêu cầu.

pg_cron tạo sự cố mỗi phút. Khi có tiến trình gọi `POST /api/monitoring/collect`, endpoint chờ ghi các mẫu vừa đo, đánh giá quy tắc rồi gửi cảnh báo tới email của các tài khoản trong `platform_admins`. Hệ thống dùng SMTP của nền tảng hoặc cấu hình `GMAIL_USER` / `GMAIL_APP_PASSWORD`. Lỗi gửi có thể được thử lại vào lượt sau, tối đa 5 lần. Khi lưu kết quả gửi lỗi, collector thử lại thao tác ghi mà không gửi email lần nữa trong cùng lượt. Nếu vẫn không ghi được, API trả `alerts.unconfirmed`. Lượt sau có thể gửi lại sau khi hết thời gian giữ quyền xử lý.

### Thử trên máy

1. Thêm vào `.env.local` một chuỗi ngẫu nhiên dài: `MONITOR_COLLECTOR_TOKEN=...` (ví dụ tạo bằng `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`), rồi khởi động lại `npm run dev`.
2. Gọi `curl -X POST -H "Authorization: Bearer <token>" http://localhost:3000/api/monitoring/collect`. Một lượt thành công khi chưa có sự cố trả về `{"samplesStored":true,"evaluated":true,"alerts":{"sent":0,"failed":0,"unconfirmed":0,"error":null}}`.
3. Để có sự cố thử, tạm hạ ngưỡng một quy tắc (ví dụ "API phản hồi chậm" còn 1 ms), gọi lại lệnh trên, kiểm tra hộp thư rồi đặt lại ngưỡng và đóng sự cố.

### Đặt lịch khi ứng dụng có địa chỉ HTTPS công khai

Cách 1, dùng pg_cron và pg_net của Supabase (bật extension `pg_net` trong Database → Extensions). Token chỉ lưu trong Vault, không đưa vào migration hay repository:

```sql
select vault.create_secret('<MONITOR_COLLECTOR_TOKEN>', 'monitor_collector_token');
select cron.schedule('growdesk-monitor-collect', '* * * * *', $job$
  select net.http_post(
    url := 'https://<tên miền ứng dụng>/api/monitoring/collect',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'monitor_collector_token')),
    timeout_milliseconds := 15000);
$job$);
```

Cách 2, một dịch vụ cron bên ngoài gửi POST mỗi phút với header `Authorization: Bearer <token>`.

Giám sát bên trong không báo được khi chính ứng dụng ngừng chạy. Nên thêm một dịch vụ kiểm tra uptime bên ngoài (ví dụ UptimeRobot, Better Stack) gọi trang chủ mỗi phút. Không dùng `/api/admin/health`: route này yêu cầu đăng nhập quản trị nên luôn trả 401 với dịch vụ bên ngoài.

## Cập nhật trực tiếp (Realtime)

Các trang Giám sát mặc định ở chế độ **Trực tiếp**: trình duyệt đăng ký Supabase Realtime và làm mới trang khi có yêu cầu API hoặc lỗi mới (`monitor_samples` loại `api`/`application`) hoặc khi sự cố thay đổi (`monitor_incidents`), tối đa một lần mỗi 5 giây, kèm một lần làm mới dự phòng mỗi phút. Người xem có thể đổi sang chu kỳ cố định hoặc tắt; lựa chọn được nhớ trong trình duyệt.

- Cần migration `202612040002_monitor_realtime.sql` (chính sách đọc theo `monitor_can_read()` và publication `supabase_realtime`). Kiểm tra bằng `supabase/tests/monitor_realtime.sql`.
- Realtime kiểm tra RLS cho từng người đăng ký: chỉ quản trị viên nền tảng và nhân viên được cấp quyền đọc giám sát nhận sự kiện.
- Mẫu đo loại `database`/`service` không được nghe, vì trang Database và Hạ tầng tự ghi một mẫu mỗi lần hiển thị (tránh vòng lặp làm mới).
- Chưa chạy migration thì không có sự kiện nào đến (hoặc kênh báo lỗi và trang hiện "Mất kết nối trực tiếp"); trang vẫn tự làm mới dự phòng mỗi phút.
