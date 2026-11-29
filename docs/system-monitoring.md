# Giám sát hệ thống GrowDesk

## Chạy trên Supabase Web Test

Kiểm tra tên project Test trong SQL Editor trước khi chạy migration `202611260002_system_monitoring.sql`. Migration dùng bảng cửa hàng có sẵn và chỉ tạo đối tượng giám sát. Tài khoản thuộc `platform_admins` là quản trị toàn quyền theo mô hình hiện tại. Quản trị toàn quyền có thể cấp hoặc thu hồi quyền đọc kỹ thuật cho tài khoản nền tảng chuyên dụng tại Cấu hình cảnh báo. Người được cấp quyền mở /admin/monitoring/api, chỉ xem được các trang kỹ thuật. Quyền ghi, dữ liệu kinh doanh và nhật ký bảo mật dành cho quản trị toàn quyền. Trang, thao tác xử lý và API kiểm tra phiên đăng nhập tại server. Bảng và RPC giám sát dành riêng cho service role.

Trong SQL Editor của Test, chạy `supabase/tests/system_monitoring.sql`. Bộ kiểm thử tự rollback. Trong ứng dụng Test, mở **Giám sát hệ thống → Service Monitoring**, bấm kiểm tra lại rồi mở Database và API Monitoring. Dữ liệu xuất hiện sau khi bộ thu thập xử lý xong phản hồi. Thử cùng URL với tài khoản cửa hàng để kiểm tra luồng từ chối thực tế.

## Thu thập và lưu giữ

Route Handler ghi tên route tĩnh, phương thức, mã kết quả và thời gian. Số đo là thời gian chạy handler. Lỗi do Next bắt ngoài Route Handler được ghi bằng mẫu route. Server Actions nghiệp vụ không có HTTP endpoint riêng trong bảng API. Thời gian database bao gồm lượt đi và về qua Supabase Data API. Các lỗi được nhóm theo nguồn, loại và mã kết quả.

Nếu pg_cron đã bật khi áp dụng migration, lịch đánh giá cảnh báo chạy mỗi phút, lịch xóa mẫu trên 31 ngày chạy mỗi ngày. Kiểm tra hai job `growdesk-monitor-alerts` và `growdesk-monitor-retention` trong Supabase Cron. Nếu hệ thống không có pg_cron, lên lịch gọi RPC `monitor_evaluate()` mỗi phút và chạy câu lệnh dọn mẫu trong migration mỗi ngày bằng tài khoản vận hành. Quy tắc chỉ đánh giá khi có mẫu phù hợp. Tiếp nhận hoặc đóng sự cố tại Cấu hình cảnh báo.

## Nguồn đo tùy chọn

- Scheduler bên ngoài có thể gọi POST `/api/monitoring/collect` mỗi phút với header Authorization Bearer chứa `MONITOR_COLLECTOR_TOKEN` do môi trường Test cấp. Trang dịch vụ cũng chạy kiểm tra khi được mở. Timeout dùng `MONITOR_HEALTH_TIMEOUT_MS` trong khoảng 500–10000 ms.
- Để kiểm tra dịch vụ bổ sung, đặt URL endpoint chỉ đọc và hỗ trợ HEAD trong các biến server `MONITOR_HEALTH_PAYMENT_URL`, `MONITOR_HEALTH_SHIPPING_URL`, `MONITOR_HEALTH_EMAIL_URL`, `MONITOR_HEALTH_AI_URL`, `MONITOR_HEALTH_DOMAIN_URL`. Chọn endpoint health của đúng môi trường. Với Domain / SSL, kết quả là khả năng kết nối HTTPS đến endpoint, không đo số ngày còn lại của chứng chỉ.
- Hạ tầng đọc Prometheus qua `MONITOR_PROMETHEUS_URL`, token server tùy chọn `MONITOR_PROMETHEUS_TOKEN` và các biểu thức `MONITOR_PROMQL_CPU`, `MONITOR_PROMQL_MEMORY`, `MONITOR_PROMQL_DISK`, `MONITOR_PROMQL_NETWORK`, `MONITOR_PROMQL_UPTIME`. Mỗi truy vấn cần trả về một chuỗi của deployment, đơn vị tương ứng là %, %, %, B/s và giây.
- Khi môi trường có SDK Sentry hoặc OpenTelemetry, trong hook register của Next phía Node đăng ký `registerMonitoringAdapter(sentryAdapter(sdk))` hoặc `registerMonitoringAdapter(otelAdapter(meter))` từ `src/lib/monitoring/adapters.ts`. Nhà vận hành cấu hình đích nhận và chính sách xử lý dữ liệu trong SDK.
- Lịch sử Background Jobs đến từ pg_cron. Trang Security đọc nhật ký thay đổi quyền hiện có và mã từ chối API. Các sự kiện đăng nhập trực tiếp tại Supabase Auth cần thêm nguồn nhật ký Auth. Tất cả thời gian trên bảng hiển thị theo giờ Việt Nam hoặc mang múi giờ trong timestamp.

