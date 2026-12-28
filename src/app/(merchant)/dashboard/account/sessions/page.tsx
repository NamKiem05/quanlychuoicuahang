import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import SidebarIcon from "@/components/ui/sidebar-icon";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import Toast from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";
import { deviceLabel } from "@/lib/security/device";
import { endMySessions } from "./actions";
import "../account.css";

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

  return <main className="admin-content ui-page ac-page">
    <Toast message={message?.text} variant={message?.variant} />
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/dashboard/account/profile"><SidebarIcon name="arrowLeft" />Tài khoản</Link>
    <header className="ui-page-head">
      <div>
        <h1>Thiết bị đã đăng nhập</h1>
        <p className="ui-page-meta">Thấy máy lạ thì đăng xuất máy đó và đổi mật khẩu ngay.</p>
      </div>
      {others > 0 && <form className="ui-page-actions" action={endMySessions}>
        <ConfirmSubmit className="ui-btn ui-btn-danger-quiet" danger confirmLabel="Đăng xuất" message={`Đăng xuất ${others} thiết bị khác? Các máy đó, kể cả máy ở quầy hoặc bếp, sẽ phải đăng nhập lại.`}>Đăng xuất mọi thiết bị khác</ConfirmSubmit>
      </form>}
    </header>
    <section className="ui-card" aria-label="Danh sách thiết bị">
      {error ? <p className="ui-empty" role="alert">Chưa tải được danh sách thiết bị. Hãy tải lại trang.</p>
        : <ul className="ac-rows">{rows.map((row) => <li key={row.session_id}>
          <span className="ui-icon" aria-hidden="true"><SidebarIcon name={/iPhone|Android|Mobile/i.test(row.user_agent ?? "") ? "mobile" : "desktop"} /></span>
          <span className="ac-row-text">
            <b>{deviceLabel(row.user_agent)}{row.is_current && <span className="ui-badge ui-badge-info">Máy này</span>}</b>
            <small>{ago(row.last_active_at)} · đăng nhập {clock.format(new Date(row.created_at))} · IP {row.ip ?? "không rõ"}</small>
          </span>
          {!row.is_current && <form action={endMySessions}><input type="hidden" name="session_id" value={row.session_id} />
            <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger label={`Đăng xuất ${deviceLabel(row.user_agent)}`} confirmLabel="Đăng xuất" message={`Đăng xuất ${deviceLabel(row.user_agent)}? Máy đó sẽ phải đăng nhập lại.`}>Đăng xuất</ConfirmSubmit>
          </form>}
        </li>)}</ul>}
    </section>
    <p className="ui-note">Máy ở quầy hoặc bếp dùng chung tài khoản cũng hiện ở đây.</p>
  </main>;
}
