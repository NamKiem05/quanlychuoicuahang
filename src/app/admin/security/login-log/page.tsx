import Link from "next/link";
import { connection } from "next/server";
import { isIP } from "node:net";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { deviceLabel } from "@/lib/security/device";
import "../security.css";

export const metadata = { title: "Nhật ký đăng nhập | Quản trị" };

const pageSize = 50;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const eventLabels: Record<string, { label: string; tone: "good" | "warning" | "critical" | "neutral" }> = {
  login_success: { label: "Đăng nhập", tone: "good" },
  login_failed: { label: "Đăng nhập sai", tone: "critical" },
  mfa_success: { label: "Nhập mã 2 lớp", tone: "good" },
  mfa_failed: { label: "Sai mã 2 lớp", tone: "critical" },
  logout: { label: "Đăng xuất", tone: "neutral" },
  session_revoked: { label: "Bị đăng xuất phiên", tone: "warning" },
  other_sessions_revoked: { label: "Đăng xuất máy khác", tone: "warning" },
  login_blocked: { label: "Bị chặn tạm", tone: "warning" },
  mfa_blocked: { label: "Bị chặn nhập mã", tone: "warning" },
};
const methodLabels: Record<string, string> = { password: "Mật khẩu", email_code: "Mã qua email", google: "Google", facebook: "Facebook", email_link: "Link email", totp: "Ứng dụng xác thực" };
const reasonLabels: Record<string, string> = {
  all_devices: "Mọi thiết bị",
  invalid_credentials: "Sai email hoặc mật khẩu", email_not_confirmed: "Email chưa xác minh", rate_limited: "Thử quá nhiều lần",
  user_banned: "Tài khoản đang bị khóa", unavailable: "Dịch vụ không phản hồi", wrong_code: "Sai mã", admin: "Do quản trị viên", too_many_failures: "Sai quá nhiều lần, chờ 15 phút", other: "Lý do khác",
};
const filters = { "": "Tất cả", failed: "Thất bại", blocked: "Bị chặn", login_success: "Đăng nhập", logout: "Đăng xuất", sessions: "Thu hồi phiên" } as const;
type Filter = keyof typeof filters;
function currentTime() { return Date.now(); }

type Row = { id: number; occurred_at: string; event: string; method: string | null; user_id: string | null; email: string | null; ip: string | null; user_agent: string | null; reason: string | null; actor_id: string | null };

export default async function LoginLogPage({ searchParams }: { searchParams: Promise<{ type?: string; q?: string; page?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const type: Filter = typeof query.type === "string" && Object.hasOwn(filters, query.type) ? query.type as Filter : "";
  const term = typeof query.q === "string" ? query.q.trim().toLowerCase().slice(0, 120) : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const db = createAdminClient();
  let request = db.from("security_events").select("id, occurred_at, event, method, user_id, email, ip, user_agent, reason, actor_id", { count: "exact" })
    .order("occurred_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  if (type === "failed") request = request.in("event", ["login_failed", "mfa_failed"]);
  else if (type === "blocked") request = request.in("event", ["login_blocked", "mfa_blocked"]);
  else if (type === "sessions") request = request.in("event", ["session_revoked", "other_sessions_revoked"]);
  else if (type) request = request.eq("event", type);
  // An IP address searches the IP column; anything else searches the email (letters, digits, @ . _ + - only).
  if (term && isIP(term)) request = request.eq("ip", term);
  else if (term) { const safe = term.replace(/[^a-z0-9@._+-]/g, ""); if (safe) request = request.ilike("email", `%${safe}%`); }
  const since = new Date(currentTime() - 86_400_000).toISOString();
  const [{ data, error, count }, failed24, success24] = await Promise.all([
    request,
    db.from("security_events").select("id", { count: "exact", head: true }).in("event", ["login_failed", "mfa_failed"]).gte("occurred_at", since),
    db.from("security_events").select("id", { count: "exact", head: true }).eq("event", "login_success").gte("occurred_at", since),
  ]);
  const rows = (data ?? []) as Row[];
  const total = count ?? 0;
  const href = (next: { type?: Filter; page?: number }) => {
    const params = new URLSearchParams();
    const t = next.type ?? type;
    if (t) params.set("type", t);
    if (term) params.set("q", term);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/admin/security/login-log${q ? `?${q}` : ""}`;
  };
  const num = (result: { count: number | null; error: unknown }) => result.error ? "—" : (result.count ?? 0).toLocaleString("vi-VN");

  return <main className="admin-content security-page">
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT / NHẬT KÝ ĐĂNG NHẬP</div>
        <h1 className="admin-page-title">Nhật ký đăng nhập</h1>
        <p>Đăng nhập, đăng nhập sai, mã 2 lớp, đăng xuất và thu hồi phiên, kèm IP và thiết bị. Lưu 180 ngày.</p>
      </div>
      <Link className="security-secondary" href="/admin/security/detection">Phát hiện tấn công →</Link>
    </header>
    <section className="security-stats security-stats-2" aria-label="24 giờ qua">
      <Link href={href({ type: "login_success" })}><small>Đăng nhập thành công</small><strong>{num(success24)}</strong><span>24 giờ qua</span></Link>
      <Link href={href({ type: "failed" })}><small>Đăng nhập hoặc mã sai</small><strong>{num(failed24)}</strong><span>24 giờ qua</span></Link>
    </section>
    <section className="security-panel" aria-labelledby="login-log-title">
      <header><div><h2 id="login-log-title">Sự kiện</h2><p>{error ? "Không tải được nhật ký." : `${total.toLocaleString("vi-VN")} sự kiện${type || term ? " phù hợp" : ""} · mới nhất trước.`}</p></div></header>
      <form className="security-search" action="/admin/security/login-log" role="search">
        {type && <input type="hidden" name="type" value={type} />}
        <input name="q" defaultValue={term} maxLength={120} placeholder="Email hoặc địa chỉ IP" aria-label="Tìm theo email hoặc IP" />
        <button type="submit">Tìm</button>{term && <Link href={type ? `/admin/security/login-log?type=${type}` : "/admin/security/login-log"}>Xóa tìm kiếm</Link>}
      </form>
      <nav className="security-tabs" aria-label="Lọc theo loại">{(Object.keys(filters) as Filter[]).map((key) => <Link key={key || "all"} href={href({ type: key, page: 1 })} aria-current={type === key ? "true" : undefined}>{filters[key]}</Link>)}</nav>
      <p className="security-note">Đăng nhập do trình duyệt báo về sau khi Supabase trả lời. Lần thử gọi thẳng vào Supabase (không qua trang GrowDesk) không có ở đây; Supabase tự giới hạn số lần thử theo IP.</p>
      {error ? <p className="security-note is-error" role="alert">Không tải được nhật ký. Cần chạy migration 202612140006_security_phase1.sql.</p>
        : rows.length === 0 ? <p className="security-empty">Chưa có sự kiện nào{type || term ? " phù hợp" : ""}.</p>
          : <div className="security-table-wrap"><table className="security-table">
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Sự kiện</th><th scope="col">Tài khoản</th><th scope="col">Cách</th><th scope="col">IP</th><th scope="col">Thiết bị</th></tr></thead>
            <tbody>{rows.map((row) => {
              const kind = eventLabels[row.event] ?? { label: row.event, tone: "neutral" as const };
              return <tr key={row.id}>
                <td><time dateTime={row.occurred_at}>{clock.format(new Date(row.occurred_at))}</time></td>
                <td><span className={`security-pill is-${kind.tone}`}>{kind.label}</span>{row.reason && <small>{reasonLabels[row.reason] ?? row.reason}</small>}</td>
                <td>{row.user_id ? <Link href={`/admin/accounts/${row.user_id}`}>{row.email ?? "Tài khoản"}</Link> : row.email ?? "—"}</td>
                <td>{row.method ? methodLabels[row.method] ?? row.method : "—"}</td>
                <td>{row.ip ? <Link href={`/admin/security/login-log?q=${encodeURIComponent(row.ip)}`}><code>{row.ip}</code></Link> : "—"}</td>
                <td>{deviceLabel(row.user_agent)}</td>
              </tr>;
            })}</tbody>
          </table></div>}
      {(page > 1 || page * pageSize < total) && <nav className="security-pagination" aria-label="Phân trang nhật ký">
        <span>Trang {page}</span>
        <div>{page > 1 && <Link href={href({ page: page - 1 })}>← Mới hơn</Link>}{page * pageSize < total && <Link href={href({ page: page + 1 })}>Cũ hơn →</Link>}</div>
      </nav>}
    </section>
  </main>;
}
