import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";
import { deviceLabel } from "@/lib/security/device";
import { endMySessions } from "./actions";
import "../change-password.css";
import "./sessions.css";

export const metadata = { title: "Thiết bị đã đăng nhập" };

const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  "ended-one": { text: "Đã đăng xuất thiết bị đó.", variant: "success" },
  "ended-all": { text: "Đã đăng xuất mọi thiết bị khác.", variant: "success" },
  none: { text: "Không còn thiết bị nào khác đang đăng nhập.", variant: "success" },
  failed: { text: "Chưa đăng xuất được. Hãy thử lại.", variant: "error" },
};
type Row = { session_id: string; created_at: string; last_active_at: string; ip: string | null; user_agent: string | null; is_current: boolean };

function ago(value: string) {
  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60_000);
  if (minutes < 2) return "Đang hoạt động";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} giờ trước` : `${Math.floor(hours / 24)} ngày trước`;
}

/** The signed-in account's open sessions: device, address, when; end one or all the others. */
export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) redirect("/login");
  const { data, error } = await supabase.rpc("my_sessions");
  const rows = (data ?? []) as Row[];
  const others = rows.filter((row) => !row.is_current).length;
  const message = query.message ? messages[query.message] : undefined;

  return <main className="admin-content pw-page sessions-page">
    <Toast message={message?.text} variant={message?.variant} />
    <Link className="pw-back" href="/dashboard/account/profile">← Về tài khoản</Link>
    <nav className="pw-crumbs" aria-label="Đường dẫn">
      <Link href="/dashboard" aria-label="Tổng quan"><SidebarIcon name="overview" /></Link>
      <span aria-hidden="true">›</span>
      <Link href="/dashboard/account/profile">Tài khoản</Link>
      <span aria-hidden="true">›</span>
      <b aria-current="page">Thiết bị đã đăng nhập</b>
    </nav>
    <header className="pw-head">
      <span className="pw-head-icon"><SidebarIcon name="desktop" /></span>
      <div>
        <h1>Thiết bị đã đăng nhập</h1>
        <p>Những máy đang đăng nhập tài khoản của bạn. Thấy máy lạ thì đăng xuất máy đó và đổi mật khẩu ngay.</p>
      </div>
    </header>
    <section className="sessions-card" aria-labelledby="sessions-list-title">
      <div className="sessions-card-head">
        <h2 id="sessions-list-title">{error ? "Thiết bị" : `${rows.length} thiết bị`}</h2>
        {others > 0 && <form action={endMySessions}><button className="sessions-end-all" type="submit">Đăng xuất mọi thiết bị khác</button></form>}
      </div>
      {error ? <p className="pw-message is-error" role="alert">Chưa tải được danh sách thiết bị. Hãy tải lại trang.</p>
        : <ul className="sessions-list">{rows.map((row) => <li key={row.session_id} data-current={row.is_current || undefined}>
          <span className="sessions-icon" aria-hidden="true"><SidebarIcon name={/iPhone|Android|Mobile/i.test(row.user_agent ?? "") ? "mobile" : "desktop"} /></span>
          <div className="sessions-copy">
            <b>{deviceLabel(row.user_agent)}{row.is_current && <span className="sessions-current">Máy này</span>}</b>
            <small>IP {row.ip ?? "không rõ"} · đăng nhập {clock.format(new Date(row.created_at))} · {ago(row.last_active_at)}</small>
          </div>
          {!row.is_current && <form action={endMySessions}><input type="hidden" name="session_id" value={row.session_id} /><button className="sessions-end" type="submit">Đăng xuất</button></form>}
        </li>)}</ul>}
      <p className="sessions-note">Thiết bị bếp hoặc quầy dùng chung tài khoản cũng hiện ở đây. Đăng xuất máy nào thì máy đó phải đăng nhập lại.</p>
    </section>
  </main>;
}
