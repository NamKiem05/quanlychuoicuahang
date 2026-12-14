import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { auditKindLabels, loadAdminAudit, type AuditKind } from "@/lib/admin/audit-log";
import "./security.css";

export const metadata = { title: "Bảo mật | Quản trị" };

const pageSize = 25;
const dayMs = 86_400_000;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

type Protection = { title: string; detail: string; state: "on" | "provider" | "off"; href?: string; external?: boolean };
/** What protects the platform today, as verified in the code; keep in sync when one is added. */
const protections: Protection[] = [
  { title: "Xác thực hai lớp cho quản trị", detail: "Bắt buộc với mọi tài khoản quản trị và nhân viên nền tảng; chưa nhập mã thì database không cấp quyền quản trị nào.", state: "on", href: "/admin/roles" },
  { title: "Xác thực hai lớp cho cửa hàng", detail: "Chủ quán và nhân viên tự chọn bật ở Tài khoản › Xác thực hai lớp.", state: "on" },
  { title: "Phiên đăng nhập tự hết hạn", detail: "Phiên không hoạt động bị chặn ngay trong database (growdesk_session_status), kể cả khi gọi API trực tiếp.", state: "on" },
  { title: "Quản lý phiên đăng nhập", detail: "Xem thiết bị, IP của mọi phiên đang mở và đăng xuất từng phiên; người dùng tự đăng xuất máy khác.", state: "on", href: "/admin/security/sessions" },
  { title: "Đăng xuất mọi thiết bị", detail: "Khi đăng xuất và khi đặt lại mật khẩu, mọi phiên của tài khoản đều bị thu hồi.", state: "on" },
  { title: "Phân quyền nhân viên nền tảng", detail: "Nhân viên chỉ thấy các trang theo vai trò được cấp.", state: "on", href: "/admin/roles" },
  { title: "Nhật ký quản trị", detail: "Ghi lại thay đổi quyền, tài khoản và cửa hàng do quản trị viên thực hiện (bên dưới).", state: "on" },
  { title: "Theo dõi truy cập bị từ chối", detail: "Yêu cầu 401/403 tới các route được giám sát, theo thời gian và theo route.", state: "on", href: "/admin/monitoring/security" },
  { title: "Giới hạn đăng nhập sai và gửi email", detail: "Do Supabase Auth áp dụng theo tài khoản, dự án và địa chỉ IP.", state: "provider", href: "https://supabase.com/docs/guides/auth/rate-limits", external: true },
  { title: "Nhật ký đăng nhập và địa chỉ IP", detail: "Đăng nhập, đăng nhập sai, mã 2 lớp, đăng xuất và thu hồi phiên, kèm IP và thiết bị; lưu 180 ngày.", state: "on", href: "/admin/security/login-log" },
  { title: "Khóa tạm khi đăng nhập sai nhiều lần", detail: "Sai 10 lần từ một IP, 5 lần vào một email hoặc 5 lần mã 2 lớp trong 15 phút thì phải chờ 15 phút. Áp dụng trên trang đăng nhập GrowDesk.", state: "on", href: "/admin/security/detection" },
  { title: "Trung tâm cảnh báo an ninh", detail: "Đăng nhập sai hàng loạt, sai mã 2 lớp, quản trị đăng nhập từ IP mới, quán đổi tài khoản ngân hàng, thay đổi quyền quản trị; gửi email cho quản trị viên.", state: "on", href: "/admin/security/alerts" },
  { title: "Khóa API cho đối tác", detail: "Chưa có: GrowDesk chưa mở API cho bên thứ ba.", state: "off" },
];
const stateLabels = { on: "Đang bật", provider: "Do Supabase quản lý", off: "Chưa có" } as const;

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ page?: string; kind?: string }> }) {
  await connection();
  const [client, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(client, "system.manage");
  const db = createAdminClient();
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const kind = typeof query.kind === "string" && Object.hasOwn(auditKindLabels, query.kind) ? (query.kind as AuditKind) : undefined;
  const now = new Date().getTime();

  const [log, recent, admins, staff, rejected] = await Promise.all([
    loadAdminAudit({ client, db, kind, offset: (page - 1) * pageSize, limit: pageSize }),
    loadAdminAudit({ client, db, since: new Date(now - 30 * dayMs).toISOString(), limit: 500 }),
    db.from("platform_admins").select("user_id", { count: "exact", head: true }),
    client.from("platform_staff_roles").select("user_id", { count: "exact", head: true }),
    db.from("monitor_samples").select("id", { count: "exact", head: true }).eq("kind", "api").in("status", [401, 403]).gte("created_at", new Date(now - 7 * dayMs).toISOString()),
  ]);
  const show = (result: { count: number | null; error: unknown }) => (result.error ? "—" : (result.count ?? 0).toLocaleString("vi-VN"));
  const href = (next: { kind?: AuditKind; page?: number }) => {
    const params = new URLSearchParams();
    if (next.kind) params.set("kind", next.kind);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/admin/security${q ? `?${q}` : ""}#nhat-ky`;
  };
  const offCount = protections.filter((p) => p.state === "off").length;

  return (
    <main className="admin-content security-page">
      <header className="security-heading">
        <div>
          <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT</div>
          <h1 className="admin-page-title">Quản lý bảo mật</h1>
          <p>Các lớp bảo vệ đang có và nhật ký những gì quản trị viên đã thay đổi.</p>
        </div>
        <Link className="security-secondary" href="/admin/monitoring/security">Giám sát bảo mật →</Link>
      </header>

      <section className="security-stats" aria-label="Chỉ số bảo mật">
        <Link href="/admin/admins"><small>Quản trị viên</small><strong>{show(admins)}</strong><span>Toàn quyền nền tảng</span></Link>
        <Link href="/admin/roles"><small>Nhân viên có vai trò</small><strong>{show(staff)}</strong><span>Quyền giới hạn theo vai trò</span></Link>
        <a href="#nhat-ky"><small>Thay đổi quản trị</small><strong>{recent.events.length.toLocaleString("vi-VN")}{recent.more && "+"}</strong><span>30 ngày qua</span></a>
        <Link href="/admin/monitoring/security?hours=168"><small>Truy cập bị từ chối</small><strong>{show(rejected)}</strong><span>401/403 trong 7 ngày</span></Link>
      </section>

      <section className="security-panel" aria-labelledby="security-protections">
        <header><div><h2 id="security-protections">Lớp bảo vệ</h2><p>Theo cấu hình trong mã nguồn GrowDesk. {offCount ? `${offCount} mục chưa có.` : "Đã có đủ các mục."}</p></div></header>
        <ul className="security-protections">{protections.map((p) => <li key={p.title} data-state={p.state}>
          <span className="security-mark" aria-hidden="true">{p.state === "on" ? "✓" : p.state === "provider" ? "S" : "!"}</span>
          <div><b>{p.title}</b><small>{p.detail}</small></div>
          <span className="security-state">{stateLabels[p.state]}</span>
          {p.href ? <a className="security-more" href={p.href} {...(p.external ? { target: "_blank", rel: "noreferrer" } : {})}>{p.external ? "Tài liệu ↗" : "Xem →"}</a> : <span className="security-more" aria-hidden="true" />}
        </li>)}</ul>
      </section>

      <section className="security-panel" id="nhat-ky" aria-labelledby="security-log">
        <header>
          <div><h2 id="security-log">Nhật ký quản trị</h2><p>Mới nhất trước. Chỉ ghi các thao tác qua trang quản trị; thay đổi trực tiếp trong database không có ở đây.</p></div>
        </header>
        <nav className="security-tabs" aria-label="Lọc theo loại">
          <Link href={href({})} aria-current={!kind ? "true" : undefined}>Tất cả</Link>
          {(Object.keys(auditKindLabels) as AuditKind[]).map((k) => <Link key={k} href={href({ kind: k })} aria-current={kind === k ? "true" : undefined}>{auditKindLabels[k]}</Link>)}
        </nav>
        {log.missing.length > 0 && <p className="security-note">Chưa có nhật ký {log.missing.map((k) => auditKindLabels[k].toLowerCase()).join(", ")}: cần chạy migration tương ứng (nhật ký tài khoản: 202612040001_admin_account_audit.sql).</p>}
        {log.failed.length > 0 && <p className="security-note is-error" role="alert">Không đọc được nhật ký {log.failed.map((k) => auditKindLabels[k].toLowerCase()).join(", ")}.</p>}
        {log.events.length ? <ol className="security-log">{log.events.map((e) => <li key={e.id} data-tone={e.tone}>
          <span className="security-kind">{auditKindLabels[e.kind]}</span>
          <div className="security-log-copy"><b>{e.href ? <Link href={e.href}>{e.title}</Link> : e.title}</b><small>{e.detail}</small></div>
          <div className="security-log-meta"><span>{e.actor}</span><time dateTime={e.at}>{clock.format(new Date(e.at))}</time></div>
        </li>)}</ol> : <p className="security-empty">{kind ? `Chưa có thay đổi ${auditKindLabels[kind].toLowerCase()} nào.` : "Chưa có thay đổi nào được ghi nhận."}</p>}
        {(page > 1 || log.more) && <nav className="security-pagination" aria-label="Phân trang nhật ký">
          <span>Trang {page}</span>
          <div>{page > 1 && <Link href={href({ kind, page: page - 1 })}>← Mới hơn</Link>}{log.more && <Link href={href({ kind, page: page + 1 })}>Cũ hơn →</Link>}</div>
        </nav>}
      </section>
    </main>
  );
}
