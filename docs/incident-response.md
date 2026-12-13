# Xử lý sự cố bảo mật GrowDesk

Sổ tay này dùng khi nghi ngờ GrowDesk bị tấn công: web bị phá, dữ liệu bị đổi hoặc lộ, tài khoản bị chiếm, khóa bí mật bị lộ, hoặc lượng truy cập bất thường làm web chậm hay sập.

Làm theo thứ tự: **chặn → giữ bằng chứng → tìm nguyên nhân → khắc phục và khôi phục → thông báo → rút kinh nghiệm.** Đừng xóa hay sửa gì trước khi giữ bằng chứng, trừ khi việc đó cần để chặn thiệt hại.

Hệ thống gồm:
- web và API: Vercel (tự triển khai nhánh `main` từ GitHub);
- database, đăng nhập, kho tệp: Supabase project **GrowDesk Production** (`skvmxvhzvytwfuwhsscz`, Singapore);
- tên miền `growdesk.vn` và `*.growdesk.vn`: DNS ở Tenten;
- email: Gmail SMTP;
- chuyển khoản: SePay (khóa webhook riêng cho từng quán).

---

## 1. Nhận biết sự cố

Nghi ngờ có sự cố khi thấy một trong các dấu hiệu sau:

- **Admin › Giám sát** (`/admin/monitoring`) báo lỗi 5xx tăng vọt hoặc thời gian phản hồi tăng bất thường; có email cảnh báo giám sát.
- Có nhiều đơn rác cùng lúc, hoặc chủ quán báo món, giá, mã khuyến mãi, **tài khoản ngân hàng** tự thay đổi.
- Có email lạ báo đăng nhập, đổi mật khẩu hoặc đổi email; trong **Admin › Quản trị viên** xuất hiện tài khoản không ai tạo.
- Vercel hoặc Supabase báo dùng vượt mức, hoặc hóa đơn tăng bất thường.
- Đơn được đánh dấu "đã thanh toán" nhưng quán không nhận được tiền (có thể là thông báo SePay giả).

Ghi lại ngay: **thời điểm phát hiện, ai phát hiện, thấy gì** (chụp màn hình). Các thông tin này cần cho bước 3 và bước 5.

---

## 2. Chặn thiệt hại (15 phút đầu)

Chọn việc làm theo tình huống. Nhiều tình huống có thể xảy ra cùng lúc.

### 2.1 Chưa rõ chuyện gì, nhưng web đang bị phá
Bật **Chế độ bảo trì**: **Admin › Cài đặt chung › Vận hành** (`/admin/settings?tab=operations`), tích "Chế độ bảo trì", ghi nội dung thông báo, bấm **Lưu cấu hình vận hành**.

- Trang công khai và khu vực quản lý cửa hàng trả trang "Hệ thống đang bảo trì".
- Admin, đăng nhập và webhook vẫn chạy, nên vẫn vào xử lý được.
- **Giới hạn:** chế độ bảo trì chỉ chặn ở tầng web. Nó **không chặn** người gọi thẳng API Supabase. Nếu nghi kẻ tấn công đang gọi thẳng database, làm thêm mục 2.4.

Nếu kẻ tấn công đang tạo tài khoản hàng loạt, tắt luôn **Cho phép đăng ký tài khoản mới** ở cùng trang.

### 2.2 Web bị làm nghẽn bằng lượng truy cập lớn (DDoS)
- **Vercel** › Project › **Firewall**: bật **Attack Challenge Mode**. Người truy cập phải qua bước kiểm tra trình duyệt trước khi vào.
- Trong Firewall, xem nguồn truy cập. Chặn theo IP, dải IP hoặc quốc gia nếu tập trung.
- Đặt đơn đã có giới hạn sẵn (theo số điện thoại và theo IP), nên đơn rác chỉ lọt được với số lượng hạn chế.

### 2.3 Tài khoản bị chiếm (admin, chủ quán, nhân viên)
- **Admin › Tài khoản** (`/admin/accounts`) › mở tài khoản › **Khóa**. Phiên đăng nhập được kiểm tra liên tục nên người đang dùng bị đăng xuất ngay.
- Nếu là **nhân viên quán**, chủ quán gỡ người đó ở **Quản lý quán › Nhân viên**.
- Nếu là **tài khoản admin nền tảng**, gỡ quyền ở **Admin › Quản trị viên**, rồi kiểm tra **nhật ký thao tác tài khoản** xem người đó đã làm gì.
- Sau khi kiểm soát lại tài khoản: đổi mật khẩu, đổi email nếu bị đổi, rồi mới mở khóa.

### 2.4 Lộ khóa bí mật
Nhận biết: khóa xuất hiện trong commit, ảnh chụp màn hình, tin nhắn, log, hoặc máy chứa `.env.local` bị nhiễm mã độc.

Đổi khóa ở trang gốc, cập nhật vào **Vercel › Settings › Environment Variables**, rồi **Redeploy**:

| Khóa | Đổi ở đâu | Hậu quả nếu lộ |
|---|---|---|
| Khóa bí mật của Supabase (service role / secret key) | Supabase › Project Settings › API Keys | **Nghiêm trọng nhất**: đọc, sửa, xóa toàn bộ database, bỏ qua mọi quy tắc phân quyền |
| Khóa công khai của Supabase (anon / publishable key) | Supabase › Project Settings › API Keys | Không nguy hiểm. Khóa này vốn nằm sẵn trong trình duyệt; dữ liệu được bảo vệ bằng quy tắc phân quyền |
| Mật khẩu ứng dụng Gmail (SMTP) | Tài khoản Google › Bảo mật › Mật khẩu ứng dụng. Cập nhật cả Vercel và Supabase › Authentication › SMTP | Kẻ gian gửi email mạo danh GrowDesk |
| Khóa webhook SePay **của một quán** | Quản lý quán › Thanh toán (tạo khóa mới), rồi cập nhật bên SePay | Kẻ gian giả thông báo "đã nhận tiền" cho đơn của quán đó |
| Khóa SePay của nền tảng (thu tiền gói dịch vụ) | Admin › Cài đặt chung › Thanh toán và SePay | Giả thông báo đã thanh toán gói |
| Token giám sát (`MONITOR_COLLECTOR_TOKEN`) | Tạo chuỗi ngẫu nhiên mới, cập nhật cả Vercel lẫn Supabase Vault (`monitor_collector_token`) | Gửi số liệu giám sát giả |
| Khóa VAPID (thông báo đẩy) | **Chỉ đổi khi chắc chắn bị lộ** | Đổi khóa làm **mọi máy đã bật thông báo mất thông báo**, phải bật lại từng máy |

Lộ khóa bí mật Supabase hoặc mật khẩu database thì làm thêm: đổi **mật khẩu database** (Supabase › Database Settings), xem **API logs** ở bước 3, và coi như dữ liệu có thể đã bị đọc (xem mục 5.2).

### 2.5 Dữ liệu của quán bị sửa sai (giá, món, tài khoản ngân hàng)
- Báo ngay cho chủ quán. Nếu **tài khoản ngân hàng** bị đổi, tắt chuyển khoản QR của quán (Quản lý quán › Thanh toán) cho đến khi sửa xong, để khách không chuyển tiền vào tài khoản lạ.
- Nếu quán đang nhận đơn với giá sai, chủ quán tắt **Nhận đơn**.
- Chỉ chủ quán và người có quyền của quán mới sửa được món, giá, tài khoản ngân hàng; admin nền tảng không sửa được (migration `202612130011`). Vì vậy nếu dữ liệu bị đổi, gần như chắc chắn một **tài khoản của quán** đã bị chiếm: làm tiếp mục 2.3.

---

## 3. Giữ bằng chứng và tìm nguyên nhân

### 3.1 Chụp lại trạng thái trước khi sửa
1. Sao lưu database ngay: `npm run db:backup-prod` (xem [database-backup.md](database-backup.md)). Bản sao lưu này là bằng chứng, **không dùng để khôi phục**.
2. Xuất hoặc chụp log **trước khi bị ghi đè**:
   - **Vercel:** Logs của Functions, và Firewall. Lọc theo khoảng thời gian sự cố.
   - **Supabase:** Logs › **Auth** (đăng nhập, đổi mật khẩu, IP) và **API** (ai gọi bảng hoặc hàm nào). Gói Free giữ log ngắn ngày, nên xuất sớm.
   - **GitHub:** lịch sử commit và push của `main`, xem có commit lạ không.

### 3.2 Đối chiếu trong hệ thống
- **Lịch sử trạng thái đơn** (`store_order_events`): ai đổi trạng thái đơn nào, lúc nào.
- **Nhật ký tài khoản admin** (`admin_account_audit`): ai tạo, khóa, đổi quyền tài khoản.
- **Trang Giám sát:** lỗi và lượng truy cập theo thời gian.
- **Đơn của quán bị ảnh hưởng:** người nhận tiền (`payment_confirmed_by`), người gọi món (`placed_by`).

### 3.3 Trả lời 4 câu hỏi
1. Kẻ tấn công vào **bằng cách nào**? (lộ mật khẩu, lộ khóa, lỗi code, lỗi phân quyền)
2. Đã **làm được gì**? Đọc, sửa hay xóa dữ liệu nào?
3. **Bao nhiêu quán và khách** bị ảnh hưởng?
4. Kẻ tấn công **còn quyền truy cập không**?

Gửi log và ảnh chụp cho người phụ trách kỹ thuật (hoặc AI hỗ trợ) để tìm lỗ hổng trong code và database.

---

## 4. Khắc phục và khôi phục

1. **Sửa lỗ hổng** theo quy trình thường lệ: nhánh riêng, chạy migration trên database test `mtje`, kiểm tra, rồi mới chạy trên prod và push `main`.
2. **Khôi phục dữ liệu bị phá**:
   - Dữ liệu sai ít: sửa tay từng dòng, dựa trên bản sao lưu gần nhất trước sự cố.
   - Dữ liệu sai nhiều hoặc bị xóa: khôi phục từ bản sao lưu theo mục **Khôi phục** trong [database-backup.md](database-backup.md). Dữ liệu phát sinh **sau** bản sao lưu đó (đơn mới, quán mới) sẽ mất, nên ghi lại trước để nhập lại.
3. **Mở lại dịch vụ:** tắt Chế độ bảo trì và Attack Challenge Mode, mở lại đăng ký nếu đã tắt.
4. **Theo dõi 24–48 giờ:** trang Giám sát, Auth logs, phản hồi của chủ quán.

> ⚠️ Supabase prod đang ở **gói Free, không có sao lưu tự động**. Chỉ khôi phục được tới **lần chạy `db:backup-prod` gần nhất**. Xem mục 7.

---

## 5. Thông báo

### 5.1 Chủ quán bị ảnh hưởng
Gửi qua thông báo nền tảng (Admin › Thông báo) và gọi trực tiếp nếu nghiêm trọng. Nội dung gồm:
- chuyện gì đã xảy ra, vào lúc nào;
- dữ liệu nào của quán bị ảnh hưởng;
- GrowDesk đã làm gì;
- quán cần làm gì (đổi mật khẩu, kiểm tra món và giá, kiểm tra tài khoản ngân hàng, đối chiếu tiền chuyển khoản).

### 5.2 Khi lộ dữ liệu cá nhân của khách
Dữ liệu cá nhân trong GrowDesk gồm: tên, số điện thoại, email, địa chỉ giao hàng của khách; tài khoản của chủ quán và nhân viên.

Theo quy định về bảo vệ dữ liệu cá nhân của Việt Nam, khi dữ liệu cá nhân bị lộ phải **thông báo cho cơ quan chức năng (Cục An ninh mạng và phòng, chống tội phạm sử dụng công nghệ cao – A05, Bộ Công an)**, thường **trong 72 giờ** kể từ khi phát hiện. Quy định có thể đã thay đổi: **kiểm tra lại với người có chuyên môn pháp lý** trước khi gửi. Ghi lại thời điểm phát hiện, phạm vi dữ liệu và các biện pháp đã làm.

---

## 6. Rút kinh nghiệm (trong 1 tuần)

Viết vài dòng vào `docs/WORK_SESSION.md` hoặc một tệp riêng:
- dòng thời gian: phát hiện, chặn, khắc phục, mở lại;
- nguyên nhân gốc;
- đã sửa gì để không lặp lại;
- sổ tay này cần bổ sung gì.

---

## 7. Chuẩn bị trước khi có sự cố

| Việc | Vì sao | Trạng thái |
|---|---|---|
| Nâng Supabase prod lên **gói Pro** (sao lưu tự động hằng ngày; có thể mua thêm khôi phục về một thời điểm bất kỳ) | Gói Free không có sao lưu tự động | Chưa làm |
| Chạy `npm run db:backup-prod` **mỗi tuần** khi còn ở gói Free | Đây là bản sao lưu duy nhất | Làm định kỳ |
| Bật **xác thực 2 lớp (2FA)** cho GitHub, Vercel, Supabase, Tenten, Google (Gmail gửi thư) | Chiếm một trong các tài khoản này là kiểm soát được toàn bộ hệ thống | Kiểm tra lại |
| Hạn chế số người có quyền admin nền tảng và quyền vào Vercel, Supabase | Ít người giữ quyền thì ít chỗ bị lộ | Định kỳ rà soát |
| Không gửi khóa bí mật qua chat hay email; không commit `.env*` | Lộ khóa là con đường tấn công phổ biến nhất | Luôn tuân thủ |
| Thêm 2 bản ghi NS `_acme-challenge` ở Tenten | Để Vercel tự gia hạn chứng chỉ `*.growdesk.vn`; quá hạn thì trang quán báo lỗi bảo mật | Chưa làm |
| Thử khôi phục từ bản sao lưu vào database test mỗi vài tháng | Biết chắc bản sao lưu dùng được trước khi cần đến | Định kỳ |

## Liên hệ hỗ trợ của nhà cung cấp

- Vercel: vercel.com/help
- Supabase: supabase.com/dashboard/support/new
- SePay: kênh hỗ trợ trong trang quản lý SePay
- Tenten: tổng đài và kênh hỗ trợ trong trang quản lý tên miền
