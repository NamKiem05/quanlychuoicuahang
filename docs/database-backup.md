# Sao lưu database production

Ngoài bản sao lưu tự động của Supabase (gói Pro: hằng ngày, giữ 7 ngày), nên tự giữ thêm một bản ở nơi của mình, ví dụ mỗi tuần một lần.

## Chạy

Từ thư mục dự án trên Windows:

```
npm run db:backup-prod
```

Cần có:
- WSL Ubuntu có Supabase CLI đã đăng nhập (`supabase login`);
- Docker đang chạy (`supabase db dump` dùng ảnh `supabase/postgres`).

Script chỉ **đọc** từ production. Nó dùng `--remote=<ref>` nên không đổi project mà CLI đang liên kết (bản test).

Project được lấy từ `NEXT_PUBLIC_SUPABASE_URL` trong `.env.local` (giá trị prod); script chỉ đọc dòng đó. Muốn chọn project khác thì chạy trong WSL: `bash scripts/backup-prod.sh <ref>`.

## Kết quả

Mỗi lần chạy tạo một thư mục `Documents\GrowDesk-backups\<YYYY-MM-DD_HHMM>`, nằm ngoài mã nguồn:

| Tệp | Nội dung |
|---|---|
| `roles.sql.gz` | Cấu hình vai trò database |
| `schema.sql.gz` | Cấu trúc: bảng, hàm, RLS, trigger |
| `data.sql.gz` | Dữ liệu: `public`, `auth` (tài khoản), `storage` (danh sách tệp), `cron`… |
| `storage/<bucket>/` | Các tệp trong Storage: ảnh món, logo, tệp đính kèm |
| `README.txt` | Thông tin bản sao lưu và cách khôi phục |
| `SHA256SUMS` | Mã kiểm tra toàn vẹn: `sha256sum -c SHA256SUMS` |

Trước khi giữ bản sao lưu, script kiểm tra:
- bản dump có `public.stores` và `auth.users`;
- tệp nén không hỏng;
- bản chép sang thư mục đích khớp mã kiểm tra.

Script giữ 8 bản mới nhất; muốn đổi số bản giữ lại thì đặt `KEEP`, muốn đổi nơi lưu thì đặt `BACKUP_DIR`.

Lịch sử migration (`supabase_migrations`) không nằm trong bản dump: các migration đã có trong `supabase/migrations`.

**Bản sao lưu chứa dữ liệu cá nhân** (tên, số điện thoại, email, mã băm mật khẩu):
- chỉ lưu ở nơi riêng tư, ví dụ ổ máy hoặc Google Drive không chia sẻ;
- không gửi qua chat;
- không đưa vào Git.

## Khôi phục

Chỉ khôi phục vào một project Supabase **mới**, không chạy lên project đang dùng. Làm theo `README.txt` trong thư mục sao lưu:
1. Nạp lần lượt `roles.sql`, `schema.sql`, rồi `data.sql`. Trước `data.sql` phải có `SET session_replication_role = replica`, để trigger không chạy lại khi nạp dữ liệu.
2. Tải lại thư mục `storage/<bucket>` lên các bucket cùng tên.
3. Đổi biến môi trường của ứng dụng sang project mới.

Đã thử ngày 2026-12-09 với một PostgreSQL `supabase/postgres` tạm:
- cấu trúc và dữ liệu `public` khôi phục đủ, số dòng khớp prod;
- các bảng `auth` chỉ có trên project Supabase thật (do dịch vụ Auth tạo), nên phần này cần khôi phục vào project Supabase mới.
