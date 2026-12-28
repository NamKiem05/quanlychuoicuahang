import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { deviceLabel } from "@/lib/security/device";
import Toast from "@/components/ui/toast";
import { endSession } from "./actions";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import "../../admin-list.css";
import "../security.css";

export const metadata = { title: "Phiên đăng nhập | Quản trị" };

const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  ended: { text: "Đã đăng xuất phiên đó.", variant: "success" },
  gone: { text: "Phiên đã kết thúc từ trước.", variant: "success" },
  own: { text: "Đây là phiên của bạn: hãy dùng nút Đăng xuất.", variant: "error" },
  invalid: { text: "Phiên không hợp lệ.", variant: "error" },
  failed: { text: "Chưa đăng xuất được phiên. Hãy thử lại.", variant: "error" },
};

type Row = { session_id: string; user_id: string; email: string | null; display_name: string | null; is_staff: boolean; created_at: string; last_active_at: string; ip: string | null; user_agent: string | null; aal: string | null; is_current: boolean };

function ago(value: string) {
  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60_000);
  if (minutes < 2) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} giờ trước` : `${Math.floor(hours / 24)} ngày trước`;
}

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ message?: string; who?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const who = query.who === "staff" ? "staff" : query.who === "stores" ? "stores" : "";
  const { data, error } = await supabase.rpc("admin_list_sessions", { max_rows: 500 });
  const all = (data ?? []) as Row[];
  const rows = all.filter((row) => who === "staff" ? row.is_staff : who === "stores" ? !row.is_staff : true);
  const message = query.message ? messages[query.message] : undefined;
  const tab = (value: string, label: string) => <Link href={`/admin/security/sessions${value ? `?who=${value}` : ""}`} aria-current={who === value ? "true" : undefined}>{label}</Link>;

  return <main className="admin-content ui-page">
    <Toast message={message?.text} variant={message?.variant} />
    <header className="ui-page-head">
      <div>
        <h1>Phiên đăng nhập</h1>
        <p className="ui-page-meta">Những thiết bị đang đăng nhập GrowDesk. Thấy phiên lạ thì đăng xuất phiên đó, rồi khóa hoặc đổi mật khẩu tài khoản.</p>
      </div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/security/login-log">Nhật ký đăng nhập</Link></div>
    </header>
    <section className="ui-card" aria-labelledby="sessions-title">
      <header className="ui-card-head"><div><h2 id="sessions-title">Đang mở</h2><p>{error ? "Không tải được danh sách phiên." : `${rows.length.toLocaleString("vi-VN")} phiên, hoạt động gần nhất ở trên.`}</p></div></header>
      <nav className="ui-segmented sc-filter" aria-label="Lọc theo loại tài khoản">{tab("", "Tất cả")}{tab("staff", "Quản trị")}{tab("stores", "Cửa hàng và khách")}</nav>
      {error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách phiên. Cần chạy migration 202612140006_security_phase1.sql.</p>
        : rows.length === 0 ? <div className="ui-empty"><b>Không có phiên nào</b></div>
          : <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Tài khoản</th><th scope="col">Thiết bị</th><th scope="col">IP</th><th scope="col">Đăng nhập lúc</th><th scope="col">Hoạt động</th><th scope="col">2 lớp</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.session_id}>
              <td><Link href={row.is_staff ? "/admin/admins" : `/admin/accounts/${row.user_id}`}><b>{row.display_name || row.email || "Tài khoản"}</b></Link><small>{row.email}{row.is_staff ? ", quản trị" : ""}</small></td>
              <td className="al-nowrap">{deviceLabel(row.user_agent)}</td>
              <td><code className="al-code">{row.ip ?? "—"}</code></td>
              <td className="al-nowrap">{clock.format(new Date(row.created_at))}</td>
              <td className="al-nowrap">{ago(row.last_active_at)}</td>
              <td>{row.aal === "aal2" ? <span className="ui-badge ui-badge-success">Đã nhập mã</span> : <span className="ui-badge">Mật khẩu</span>}</td>
              <td className="al-end">{row.is_current ? <span className="ui-badge ui-badge-info">Phiên của bạn</span>
                : <form action={endSession}><input type="hidden" name="session_id" value={row.session_id} /><ConfirmSubmit className="ui-btn ui-btn-danger-quiet ui-btn-sm" danger confirmLabel="Đăng xuất phiên" label={`Đăng xuất phiên của ${row.display_name || row.email || "tài khoản"}`}
                  message={`Đăng xuất phiên này? ${row.email ?? "Tài khoản"} trên ${deviceLabel(row.user_agent)} phải đăng nhập lại.`}>Đăng xuất</ConfirmSubmit></form>}</td>
            </tr>)}</tbody>
          </table></div>}
    </section>
  </main>;
}
