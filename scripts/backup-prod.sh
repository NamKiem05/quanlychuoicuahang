#!/usr/bin/env bash
# Backs up the production Supabase project to a folder you keep (outside the repository):
#   roles.sql.gz, schema.sql.gz, data.sql.gz  (supabase db dump: public, auth, storage metadata, cron…)
#   storage/<bucket>/…                         (the files themselves: dish photos, logos, attachments)
#   README.txt, SHA256SUMS
# Read-only on production: it never relinks the CLI (uses --remote=<ref>) and writes nothing remotely.
#
# Run from the repository root, in WSL (Supabase CLI logged in, Docker running):
#   npm run db:backup-prod                 (from Windows)
#   bash scripts/backup-prod.sh [ref]      (inside WSL)
# Project: the ref argument, else the project in NEXT_PUBLIC_SUPABASE_URL of .env.local (prod values).
# Options (environment): BACKUP_DIR (default: Windows Documents\GrowDesk-backups), KEEP (default 8 newest),
#   RECORD_RESULT=1: after a verified backup, add a row to Admin › Sao lưu & khôi phục (backup_records) on that
#   project through the Management API (token: ~/.supabase/access-token, never printed). Used by the nightly task.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"

say() { printf '%s\n' "$*"; }
fail() { printf 'LỖI: %s\n' "$*" >&2; exit 1; }

repo="$(cd "$(dirname "$0")/.." && pwd)"
keep="${KEEP:-8}"
[[ "$keep" =~ ^[1-9][0-9]*$ ]] || fail "KEEP phải là số nguyên dương."
command -v supabase >/dev/null || fail "Không tìm thấy Supabase CLI trong WSL."
command -v gzip >/dev/null || fail "Không tìm thấy gzip."
docker info >/dev/null 2>&1 || fail "Docker chưa chạy (db dump cần Docker). Mở Docker rồi chạy lại."

# Project ref: argument, else the host of NEXT_PUBLIC_SUPABASE_URL in .env.local (only that line is read).
ref="${1:-}"
if [ -z "$ref" ] && [ -f "$repo/.env.local" ]; then
  url="$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' "$repo/.env.local" | tail -n 1 | cut -d= -f2- | tr -d '\r"'"'"' ' || true)"
  ref="$(printf '%s' "$url" | sed -nE 's#^https://([a-z0-9]{20})\.supabase\.co/?$#\1#p')"
fi
[[ "$ref" =~ ^[a-z0-9]{20}$ ]] || fail "Không xác định được project. Truyền mã project: bash scripts/backup-prod.sh <ref>"
# Name of the project, from the CLI's project table (columns: org | ref | name | region | created).
project="$(supabase projects list 2>/dev/null | awk -F'|' -v ref="$ref" '{ for (i = 1; i < NF; i++) { f = $i; gsub(/^ +| +$/, "", f); if (f == ref) { n = $(i + 1); gsub(/^ +| +$/, "", n); print n " (" ref ")"; exit } } }' || true)"
[ -n "$project" ] || fail "Tài khoản Supabase CLI không thấy project $ref (chạy: supabase login)."

# Destination: outside the repository, never committed (the dump holds customers' personal data).
if [ -z "${BACKUP_DIR:-}" ]; then
  profile="$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r' || true)"
  if [ -n "$profile" ] && command -v wslpath >/dev/null; then BACKUP_DIR="$(wslpath "$profile")/Documents/GrowDesk-backups"; else BACKUP_DIR="$HOME/growdesk-backups"; fi
fi
case "$(realpath -m "$BACKUP_DIR")/" in "$repo"/*) fail "BACKUP_DIR không được nằm trong thư mục mã nguồn.";; esac
mkdir -p "$BACKUP_DIR"
stamp="$(TZ=Asia/Ho_Chi_Minh date +%Y-%m-%d_%H%M)"
target="$BACKUP_DIR/$stamp"
[ ! -e "$target" ] || fail "Đã có bản sao lưu $stamp. Đợi sang phút sau rồi chạy lại."

# Work in a private temporary folder (also keeps the CLI's supabase/.temp out of the repository).
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"
cd "$work"

say "Sao lưu project: $project"
say "Thư mục đích:     $target"
say ""
say "1/4 Vai trò (roles)…"
supabase db dump --remote="$ref" --role-only -f roles.sql >/dev/null 2>dump.log || { tail -n 5 dump.log >&2; fail "Không dump được roles."; }
say "2/4 Cấu trúc (schema)…"
supabase db dump --remote="$ref" -f schema.sql >/dev/null 2>dump.log || { tail -n 5 dump.log >&2; fail "Không dump được schema."; }
say "3/4 Dữ liệu (data)…"
supabase db dump --remote="$ref" --data-only --use-copy -f data.sql >/dev/null 2>dump.log || { tail -n 5 dump.log >&2; fail "Không dump được dữ liệu."; }

# Sanity checks before keeping anything: the dump must contain the core tables.
grep -qE '^CREATE TABLE (IF NOT EXISTS )?"?public"?\."?stores"?' schema.sql || fail "Schema không có bảng public.stores: bản dump không đầy đủ."
grep -qE '^COPY "?public"?\."?stores"? ' data.sql || fail "Dữ liệu không có bảng public.stores: bản dump không đầy đủ."
grep -qE '^COPY "?auth"?\."?users"? ' data.sql || fail "Dữ liệu không có auth.users: bản dump không đầy đủ."
tables="$(grep -cE '^COPY ' data.sql || true)"

say "4/4 Tệp trong Storage…"
mkdir -p storage
buckets="$(supabase storage ls ss:/// --remote="$ref" --experimental 2>/dev/null | grep -E '^[a-z0-9._-]+/$' | tr -d '/' || true)"
storage_note=""
for bucket in $buckets; do
  if supabase storage ls "ss:///$bucket/" --remote="$ref" --experimental 2>/dev/null | grep -q .; then
    supabase storage cp -r "ss:///$bucket" storage/ --remote="$ref" --experimental -j 4 >/dev/null 2>storage.log \
      || { storage_note="$storage_note $bucket(lỗi)"; say "   Cảnh báo: không tải hết bucket $bucket"; }
  else
    mkdir -p "storage/$bucket"
  fi
done
files="$(find storage -type f | wc -l | tr -d ' ')"

gzip -9 roles.sql schema.sql data.sql
gzip -t roles.sql.gz schema.sql.gz data.sql.gz
cat > README.txt <<EOF
Bản sao lưu GrowDesk
Project:   $project
Thời điểm: $stamp (giờ Việt Nam)
CLI:       $(supabase --version 2>/dev/null)
Dữ liệu:   $tables bảng (public, auth, storage, cron…)
Storage:   $files tệp trong: ${buckets//$'\n'/, }${storage_note:+ — cảnh báo:$storage_note}

CHỨA DỮ LIỆU CÁ NHÂN (tên, số điện thoại, email, mã băm mật khẩu). Chỉ lưu ở nơi riêng tư; không gửi qua chat, không đưa vào Git.

Khôi phục vào một project Supabase MỚI (không chạy lên project đang dùng):
  gunzip -k roles.sql.gz schema.sql.gz data.sql.gz
  psql "<chuỗi kết nối project mới>" --single-transaction -v ON_ERROR_STOP=1 \\
       -f roles.sql -f schema.sql -c 'SET session_replication_role = replica' -f data.sql
  Sau đó tải lại thư mục storage/<bucket> lên các bucket cùng tên (supabase storage cp -r).
Kiểm tra toàn vẹn: sha256sum -c SHA256SUMS
EOF
rm -f dump.log storage.log
rm -rf supabase
find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS

mkdir -p "$target"
cp -r ./* "$target"/
( cd "$target" && sha256sum -c --quiet SHA256SUMS ) || fail "Bản chép sang thư mục đích bị sai lệch."

# Keep the newest $keep backups; only folders named like a backup are ever removed.
mapfile -t old < <(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}' -printf '%f\n' | sort -r | tail -n +"$((keep + 1))")
for name in "${old[@]}"; do rm -rf "${BACKUP_DIR:?}/$name"; say "Đã xóa bản cũ: $name"; done

say ""
say "Xong. $(du -sh "$target" | cut -f1) · $tables bảng · $files tệp Storage"
say "Bản sao lưu: $target"
say "Lưu ý: chứa dữ liệu cá nhân của khách và quán, chỉ lưu ở nơi riêng tư."

# Optional: record the backup in the admin backup log, credited to the first platform admin (no secrets sent).
if [ "${RECORD_RESULT:-}" = "1" ]; then
  token_file="$HOME/.supabase/access-token"
  [ -r "$token_file" ] || fail "Thiếu ~/.supabase/access-token để ghi nhận bản sao lưu (chạy: supabase login)."
  size="$(du -sh "$target" | cut -f1)"
  sql="insert into public.backup_records (scope, result, integrity_result, completed_at, reference, notes, recorded_by)
select 'database', 'success', 'passed', now(), 'GrowDesk-backups/$stamp', 'Tự động hằng đêm: $tables bảng, $files tệp Storage, $size. Đã kiểm tra SHA256.', user_id
from public.platform_admins order by created_at limit 1 returning id;"
  body="$(SQL="$sql" python3 -c 'import json, os; print(json.dumps({"query": os.environ["SQL"]}))')"
  answer="$(curl -sS -m 60 -X POST "https://api.supabase.com/v1/projects/$ref/database/query" \
    -H "Authorization: Bearer $(cat "$token_file")" -H "Content-Type: application/json" --data "$body" -w '\n%{http_code}')" \
    || fail "Không gửi được ghi nhận sao lưu (bản sao lưu vẫn đã lưu ở $target)."
  code="$(printf '%s' "$answer" | tail -n 1)"
  case "$code" in 2??) printf '%s' "$answer" | grep -q '"id"' && say "Đã ghi nhận vào Admin › Sao lưu & khôi phục." || fail "Chưa ghi nhận được: không có quản trị viên nền tảng.";;
    *) fail "Ghi nhận sao lưu bị từ chối (HTTP $code); bản sao lưu vẫn đã lưu ở $target.";; esac
fi
