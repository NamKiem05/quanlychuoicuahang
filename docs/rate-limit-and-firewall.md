# Giới hạn tần suất và Vercel Firewall

Tài liệu cho người vận hành GrowDesk. Bảo vệ chống dồn request gồm hai lớp:

1. **Vercel Firewall (WAF)** ở biên mạng: chặn trước khi request tới ứng dụng, không tốn tài nguyên máy chủ. Cấu hình bằng tay trên Dashboard (mục 3).
2. **Giới hạn tần suất trong ứng dụng** (`src/lib/security/`): đếm trên Upstash Redis dùng chung, chạy trong proxy trước mọi thao tác với phiên đăng nhập và database.

## 1. Giới hạn trong ứng dụng

| Nhóm | Request | Giới hạn | Khi Redis lỗi |
|---|---|---|---|
| `page` | GET/HEAD trang, RSC, prefetch | 600/phút mỗi IP | Cho qua |
| `api` | `/api/*` (trừ webhook) | 120/phút mỗi IP | Cho qua |
| `auth` | POST tới `/login`, `/forgot-password`, `/reset-password`, `/auth/*`, trang lời mời | 20/phút và 200/giờ mỗi IP | Đếm tạm trong bộ nhớ |
| `write` | POST khác (server action dashboard, admin, tài khoản khách) | 120/phút mỗi IP, 120/phút mỗi tài khoản | Đếm tạm trong bộ nhớ |
| `webhook` | `/api/webhooks/*` | 600/phút mỗi IP | Cho qua |
| Mỗi website cửa hàng | Mọi request tới một subdomain hoặc tên miền riêng | 6000/phút | Theo nhóm |

- Cấu hình nằm ở `src/lib/security/rate-limit-config.ts`. Giới hạn cố ý rộng vì nhà mạng di động dùng chung một IP cho nhiều khách (CGNAT).
- IP chỉ lấy từ `x-vercel-forwarded-for`, do Vercel tự đặt. Không đọc `x-forwarded-for` hay `x-real-ip`. Tài khoản lấy từ JWT đã xác minh. Cửa hàng lấy từ tên miền. Không dùng `userId` hay `storeId` client gửi lên.
- Redis chỉ lưu mã băm SHA-256 (có khóa bí mật), không lưu IP hay id tài khoản thô.
- Vượt ngưỡng trả **429** kèm `Retry-After`: JSON cho API, server action, RSC; trang HTML ngắn cho trình duyệt.
- Không bị đếm ở đây: **tạo đơn và đăng nhập** gửi thẳng từ trình duyệt tới Supabase. Đăng nhập do giới hạn của Supabase Auth bảo vệ (Dashboard → Authentication → Rate Limits). Tạo đơn được bảo vệ trong database (giai đoạn chống trùng đơn).
- Số request bị chặn theo nhóm và phút lưu ở key `rl:v1:blocked:<nhóm>:<phút>` trong 2 ngày, cho trang giám sát.

### Khi chưa có Redis

Không đặt biến môi trường thì bộ giới hạn **tắt hoàn toàn**: ứng dụng chạy y như trước. Có thể deploy code trước, tạo Redis sau.

### Biến môi trường (chỉ phía server)

| Biến | Nguồn |
|---|---|
| `UPSTASH_REDIS_REST_URL` hoặc `KV_REST_API_URL` | Upstash, hoặc do Vercel Marketplace tự thêm |
| `UPSTASH_REDIS_REST_TOKEN` hoặc `KV_REST_API_TOKEN` | Như trên. Không đặt tiền tố `NEXT_PUBLIC_` |

### Tạo Redis

1. Vercel → Project → **Storage** (hoặc **Marketplace**) → **Upstash for Redis** → Create. Chọn vùng **Singapore (ap-southeast-1)**, cùng vùng `sin1` của ứng dụng.
2. Kết nối database với project cho môi trường **Preview** trước. Vercel tự thêm biến `KV_REST_API_URL`, `KV_REST_API_TOKEN`.
3. Deploy lại một bản preview, kiểm tra (mục 2). Đạt thì bật thêm cho **Production** và deploy lại.

## 2. Kiểm tra trên bản preview

```bash
# 1) Trang vẫn mở bình thường
curl -s -o /dev/null -w "%{http_code}\n" https://<preview>/login

# 2) Nhóm auth: 25 lần POST trong một phút, từ lần 21 phải là 429
for i in $(seq 1 25); do curl -s -o /dev/null -w "%{http_code} " -X POST https://<preview>/forgot-password; done; echo

# 3) Retry-After có mặt
curl -s -D - -o /dev/null -X POST https://<preview>/forgot-password | grep -i "retry-after"
```

Trong Upstash Console → Data Browser phải thấy các key `rl:v1:auth-ip:…` (có TTL) và `rl:v1:blocked:auth:…`.

Preview có thể đang bật Vercel Authentication. Nếu vậy, dùng link chia sẻ của Vercel hoặc kiểm tra bằng trình duyệt đã đăng nhập Vercel.

## 3. Rule đề xuất cho Vercel Firewall (cấu hình tay)

Vercel → Project → **Firewall**. Rule áp dụng ngay, không cần deploy. Tạo ở chế độ **Log** trước 1–2 ngày, xem tab Traffic, rồi mới chuyển sang **Deny** hoặc **Rate Limit**. Rate limit và một số điều kiện cần gói Pro.

| # | Tên | Điều kiện | Hành động | Ghi chú |
|---|---|---|---|---|
| 1 | Chặn quét lỗ hổng | Path bắt đầu bằng `/wp-`, `/.env`, `/.git`, `/phpmyadmin`, `/xmlrpc.php`, `/cgi-bin` | Deny | Ứng dụng không có các đường dẫn này |
| 2 | Bảo vệ đăng nhập | Path `/login`, `/forgot-password`, `/reset-password`, method POST | Rate limit 30 request/60 giây mỗi IP, vượt thì Deny | Lớp ngoài cho nhóm `auth` |
| 3 | API công khai | Path bắt đầu bằng `/api/` và không bắt đầu bằng `/api/webhooks/` | Rate limit 200/60 giây mỗi IP | Rộng hơn mức trong ứng dụng |
| 4 | Trang | Mọi path, method GET | Rate limit 1000/60 giây mỗi IP | Chặn flood cỡ sự cố 22/12 ngay ở biên |
| 5 | Bot | Bot Protection (Managed rule) | Challenge | Bật **Bot Protection**; bot tìm kiếm đã xác minh vẫn qua |
| 6 | Webhook | Path bắt đầu bằng `/api/webhooks/` | **Bypass** rule 3–5 | Để SePay, VNPay, GHN không bị Challenge |
| 7 | Chặn IP | IP hoặc dải IP xấu thấy trong Traffic | Deny | Thêm khi có sự cố |
| 8 | Quốc gia (tùy chọn) | Country không phải VN và path `/login` | Challenge | Chỉ nếu không có quản trị viên ở nước ngoài |

**Khi bị tấn công:** Firewall → bật **Attack Challenge Mode**. Mọi khách phải qua thử thách trình duyệt; webhook của nhà cung cấp có thể bị chặn trong lúc này. Tắt sau khi đã thêm rule chặn nguồn tấn công.

**Giới hạn chi phí:** Settings → Billing → **Spend Management**: đặt ngưỡng để bị tấn công không làm hóa đơn tăng vọt.

## 4. Rollback

- Tắt nhanh không cần deploy: xóa hai biến Redis trên Vercel rồi Redeploy. Bộ giới hạn tự tắt.
- Gỡ hẳn: revert PR. Không có migration database.
- Rule Firewall: tắt từng rule trên Dashboard.
