import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { auditKindLabels, loadAdminAudit, type AuditKind } from "@/lib/admin/audit-log";
import { changeLines, operationLabels, tableLabels } from "@/lib/security/data-change-labels";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Change from "./change";
import "../admin-list.css";
import "./security.css";

export const metadata = { title: "Bảo mật | Quản trị" };

const pageSize = 25;
const dayMs = 86_400_000;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

type Task = { tone: "good" | "warning" | "critical"; title: string; detail: string; href: string; action: string };
type Change = { id: number; occurred_at: string; table_name: string; operation: string; store_name: string | null; actor_email: string | null; actor_id: string | null; changes: Record<string, unknown> };

function daysAgo(value: string, now: number) {
  const days = Math.floor((now - Date.parse(value)) / dayMs);
  return days <= 0 ? "Hôm nay" : days === 1 ? "Hôm qua" : `${days} ngày trước`;
}

type Protection = { title: string; detail: string; state: "on" | "provider" | "off"; href?: string; external?: boolean };
/** What protects the platform today, as verified in the code; keep in sync when one is added. */
const protections: Protection[] = [
  { title: "Xác thực hai lớp cho quản trị", detail: "Bắt buộc với mọi tài khoản quản trị và nhân viên nền tảng; chưa nhập mã thì database không cấp quyền quản trị nào.", state: "on", href: "/admin/roles" },
  { title: "Xác thực hai lớp cho cửa hàng", detail: "Chủ quán và nhân viên tự chọn bật ở mục Tài khoản, Xác thực hai lớp.", state: "on" },
  { title: "Phiên đăng nhập tự hết hạn", detail: "Phiên không hoạt động bị chặn ngay trong database (growdesk_session_status), kể cả khi gọi API trực tiếp.", state: "on" },
  { title: "Quản lý phiên đăng nhập", detail: "Xem thiết bị, IP của mọi phiên đang mở và đăng xuất từng phiên; người dùng tự đăng xuất máy khác.", state: "on", href: "/admin/security/sessions" },
  { title: "Đăng xuất mọi thiết bị", detail: "Thu hồi mọi phiên khi quản trị viên đăng xuất trong trang quản trị, khi đặt lại mật khẩu, và khi chủ quán hoặc nhân viên bấm Đăng xuất khỏi mọi thiết bị. Nút Đăng xuất thường của cửa hàng chỉ đăng xuất máy đang dùng.", state: "on" },
  { title: "Phân quyền nhân viên nền tảng", detail: "Nhân viên chỉ thấy các trang theo vai trò được cấp.", state: "on", href: "/admin/roles" },
  { title: "Nhật ký thay đổi dữ liệu", detail: "Ai đã sửa tài khoản ngân hàng, giá món, cấu hình quán, nhân viên, mã khuyến mãi, gói và cấu hình hệ thống, kèm giá trị trước và sau; ghi trong database, lưu 180 ngày.", state: "on", href: "/admin/security/data-log" },
  { title: "Nhật ký thao tác nhân viên", detail: "Mọi thao tác của quản trị viên và nhân viên GrowDesk trong trang quản trị: ai làm, lúc nào, trên cửa hàng hay tài khoản nào, từ thiết bị và IP nào; lưu 365 ngày.", state: "on", href: "/admin/security/staff-activity" },
  { title: "Nhật ký quản trị", detail: "Ghi lại thay đổi quyền, tài khoản và cửa hàng do quản trị viên thực hiện, xem ngay trên trang này.", state: "on" },
  { title: "Theo dõi truy cập bị từ chối", detail: "Yêu cầu 401/403 tới các route được giám sát, theo thời gian và theo route.", state: "on", href: "/admin/monitoring/security" },
  { title: "Giới hạn đăng nhập sai và gửi email", detail: "Do Supabase Auth áp dụng theo tài khoản, dự án và địa chỉ IP.", state: "provider", href: "https://supabase.com/docs/guides/auth/rate-limits", external: true },
  { title: "Nhật ký đăng nhập và địa chỉ IP", detail: "Đăng nhập, đăng nhập sai, mã 2 lớp, đăng xuất và thu hồi phiên, kèm IP và thiết bị; lưu 180 ngày.", state: "on", href: "/admin/security/login-log" },
  { title: "Khóa tạm khi đăng nhập sai nhiều lần", detail: "Sai 10 lần từ một IP, 5 lần vào một email hoặc 5 lần mã 2 lớp trong 15 phút thì phải chờ 15 phút. Áp dụng trên trang đăng nhập GrowDesk.", state: "on", href: "/admin/security/detection" },
  { title: "Trung tâm cảnh báo an ninh", detail: "Đăng nhập sai hàng loạt, sai mã 2 lớp, quản trị đăng nhập từ IP mới, quán đổi tài khoản ngân hàng, thay đổi quyền quản trị; gửi email cho quản trị viên.", state: "on", href: "/admin/security/alerts" },
  { title: "Khóa API cho đối tác", detail: "Chưa có: GrowDesk chưa mở API cho bên thứ ba.", state: "off" },
];
const stateLabels = { on: "Đang bật", provider: "Do Supabase", off: "Chưa có" } as const;
const stateBadges = { on: " ui-badge-success", provider: " ui-badge-info", off: "" } as const;
const toneBadges: Record<string, string> = { good: " ui-badge-success", warning: " ui-badge-warning", critical: " ui-badge-danger" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ page?: string; kind?: string }> }) {
  await connection();
  const [client, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(client, "system.manage");
  const db = createAdminClient();
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const kind = typeof query.kind === "string" && Object.hasOwn(auditKindLabels, query.kind) ? (query.kind as AuditKind) : undefined;
  const now = new Date().getTime();

  const since24h = new Date(now - dayMs).toISOString();
  const [log, twoFactor, failed24, mfaFailed24, alertCounts, lastBackup, bankChanges, sensitive] = await Promise.all([
    loadAdminAudit({ client, db, kind, offset: (page - 1) * pageSize, limit: pageSize }),
    client.rpc("admin_staff_two_factor"),
    db.from("security_events").select("id", { count: "exact", head: true }).eq("event", "login_failed").gte("occurred_at", since24h),
    db.from("security_events").select("id", { count: "exact", head: true }).eq("event", "mfa_failed").gte("occurred_at", since24h),
    client.rpc("admin_security_alert_counts"),
    db.from("backup_records").select("completed_at").eq("result", "success").eq("scope", "database").order("completed_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("data_change_log").select("id", { count: "exact", head: true }).eq("table_name", "store_payment_methods").gte("occurred_at", new Date(now - 7 * dayMs).toISOString()),
    client.rpc("admin_data_changes", { p_group: "sensitive", p_store: null, p_actor: null, p_offset: 0, p_limit: 6 }),
  ]);
  const show = (result: { count: number | null; error: unknown }) => (result.error ? "—" : (result.count ?? 0).toLocaleString("vi-VN"));
  const staffFactors = twoFactor.error ? null : (twoFactor.data ?? []) as { user_id: string; has_factor: boolean }[];
  const without2fa = staffFactors?.filter((row) => !row.has_factor).length ?? null;
  const alerts = (alertCounts.data as { new_count: number; open_count: number }[] | null)?.[0] ?? null;
  const backupAt = lastBackup.error ? undefined : lastBackup.data?.completed_at ?? null;
  const backupDays = backupAt ? (now - Date.parse(backupAt)) / dayMs : null;
  const recentChanges = (sensitive.data ?? []) as Change[];

  const tasks: Task[] = [];
  if (without2fa) tasks.push({ tone: "critical", title: `${without2fa} tài khoản quản trị chưa bật xác thực hai lớp`, detail: "Chưa thiết lập thì không vào được trang quản trị; nếu là tài khoản không còn dùng, hãy gỡ quyền.", href: "/admin/admins", action: "Xem nhân viên" });
  if (alerts?.new_count) tasks.push({ tone: "critical", title: `${alerts.new_count} cảnh báo an ninh mới`, detail: "Chưa ai xem. Kiểm tra và đánh dấu đã xử lý.", href: "/admin/security/alerts?view=new", action: "Mở cảnh báo" });
  if (!mfaFailed24.error && (mfaFailed24.count ?? 0) > 0) tasks.push({ tone: "warning", title: `${mfaFailed24.count} lần nhập sai mã hai lớp trong 24 giờ`, detail: "Đúng mật khẩu nhưng sai mã: mật khẩu của tài khoản đó có thể đã bị lộ.", href: "/admin/security/detection", action: "Xem chi tiết" });
  if (backupAt === null) tasks.push({ tone: "critical", title: "Chưa ghi nhận bản sao lưu database nào", detail: "Chạy npm run db:backup-prod rồi ghi nhận ở trang Sao lưu.", href: "/admin/backups", action: "Sao lưu" });
  else if (backupDays !== null && backupDays > 7) tasks.push({ tone: "critical", title: `Sao lưu database gần nhất đã ${Math.floor(backupDays)} ngày`, detail: "Gói Supabase hiện tại không tự sao lưu. Nên sao lưu ít nhất mỗi tuần.", href: "/admin/backups", action: "Sao lưu" });
  else if (backupDays !== null && backupDays > 1) tasks.push({ tone: "warning", title: `Sao lưu database gần nhất: ${daysAgo(backupAt!, now)}`, detail: "Gói Supabase hiện tại không tự sao lưu.", href: "/admin/backups", action: "Sao lưu" });
  if (!bankChanges.error && (bankChanges.count ?? 0) > 0) tasks.push({ tone: "warning", title: `${bankChanges.count} thay đổi tài khoản ngân hàng trong 7 ngày`, detail: "Đổi số tài khoản là cách chuyển hướng tiền khách trả. Hãy chắc là chủ quán tự đổi.", href: "/admin/security/data-log?group=bank", action: "Xem thay đổi" });
  const href = (next: { kind?: AuditKind; page?: number }) => {
    const params = new URLSearchParams();
    if (next.kind) params.set("kind", next.kind);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/admin/security${q ? `?${q}` : ""}#nhat-ky`;
  };
  const offCount = protections.filter((p) => p.state === "off").length;

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Bảo mật</h1>
          <p className="ui-page-meta">Việc cần làm, các lớp bảo vệ đang có và những gì quản trị viên đã thay đổi.</p>
        </div>
        <div className="ui-page-actions"><Link className="ui-btn" href="/admin/security/alerts"><SidebarIcon name="bell" />Trung tâm cảnh báo</Link></div>
      </header>

      <section className="ui-stats" aria-label="Chỉ số bảo mật">
        <StatCard label="Quản trị chưa bật 2 lớp" value={without2fa == null ? "—" : without2fa.toLocaleString("vi-VN")} tone={without2fa ? "danger" : undefined}
          note={<Link href="/admin/admins">{staffFactors ? `Trên ${staffFactors.length} tài khoản quản trị` : "Chỉ quản trị viên xem được"}</Link>} />
        <StatCard label="Đăng nhập sai" value={show(failed24)} note={<Link href="/admin/security/detection">Trong 24 giờ qua</Link>} />
        <StatCard label="Cảnh báo chưa xử lý" value={alerts ? alerts.open_count.toLocaleString("vi-VN") : "—"} tone={alerts?.new_count ? "danger" : undefined}
          note={<Link href="/admin/security/alerts">{alerts ? `${alerts.new_count} cảnh báo mới` : "Mở trung tâm cảnh báo"}</Link>} />
        <StatCard label="Sao lưu database" value={backupAt === undefined ? "—" : backupAt ? daysAgo(backupAt, now) : "Chưa có"} tone={backupAt === null || (backupDays ?? 0) > 7 ? "danger" : undefined}
          note={<Link href="/admin/backups">Lần thành công gần nhất</Link>} />
      </section>

      <div className="al-columns">
        <div>
          <section className="ui-card" aria-labelledby="security-tasks">
            <header className="ui-card-head"><div><h2 id="security-tasks">Việc cần làm</h2><p>Tính từ dữ liệu hiện tại; xử lý xong thì mục tự biến mất.</p></div></header>
            {tasks.length ? <ul className="al-rows">{tasks.map((task) => <li key={task.title}>
              <div><b>{task.title}</b><small>{task.detail}</small></div>
              <div><span className={`ui-badge${toneBadges[task.tone]}`}>{task.tone === "critical" ? "Cần làm ngay" : "Nên xem"}</span><Link className="ui-btn ui-btn-sm" href={task.href}>{task.action}</Link></div>
            </li>)}</ul> : <div className="ui-empty"><b>Không có việc gì cần làm lúc này</b></div>}
          </section>

          <section className="ui-card" aria-labelledby="security-changes">
            <header className="ui-card-head"><div><h2 id="security-changes">Thay đổi nhạy cảm gần đây</h2><p>Tài khoản ngân hàng, nhân viên, gói, thanh toán gói và cấu hình hệ thống.</p></div><Link href="/admin/security/data-log">Xem tất cả</Link></header>
            {sensitive.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được nhật ký thay đổi. Cần chạy migration 202612140008_data_change_audit.sql.</p>
              : recentChanges.length ? <ul className="al-rows">{recentChanges.map((change) => {
                const first = changeLines(change.operation, change.changes)[0];
                return <li key={change.id}>
                  <div><b>{operationLabels[change.operation] ?? change.operation} {(tableLabels[change.table_name] ?? change.table_name).toLocaleLowerCase("vi-VN")}{change.store_name ? `, ${change.store_name}` : ""}</b>
                    {first && <small><Change line={first} /></small>}
                    <small>{change.actor_email ?? "Hệ thống"}, <time dateTime={change.occurred_at}>{clock.format(new Date(change.occurred_at))}</time></small></div>
                  {change.table_name === "store_payment_methods" && <div><span className="ui-badge ui-badge-warning">Tài khoản nhận tiền</span></div>}
                </li>;
              })}</ul> : <div className="ui-empty"><b>Chưa có thay đổi nhạy cảm nào</b></div>}
          </section>

          <section className="ui-card" id="nhat-ky" aria-labelledby="security-log">
            <header className="ui-card-head"><div><h2 id="security-log">Nhật ký quản trị</h2><p>Mới nhất trước. Chỉ ghi các thao tác qua trang quản trị; thay đổi trực tiếp trong database không có ở đây.</p></div></header>
            <nav className="ui-segmented sc-filter" aria-label="Lọc theo loại">
              <Link href={href({})} aria-current={!kind ? "true" : undefined}>Tất cả</Link>
              {(Object.keys(auditKindLabels) as AuditKind[]).map((k) => <Link key={k} href={href({ kind: k })} aria-current={kind === k ? "true" : undefined}>{auditKindLabels[k]}</Link>)}
            </nav>
            {log.missing.length > 0 && <p className="ui-alert ui-alert-warning">Chưa có nhật ký {log.missing.map((k) => auditKindLabels[k].toLowerCase()).join(", ")}: cần chạy migration tương ứng (nhật ký tài khoản: 202612040001_admin_account_audit.sql).</p>}
            {log.failed.length > 0 && <p className="ui-alert ui-alert-danger" role="alert">Không đọc được nhật ký {log.failed.map((k) => auditKindLabels[k].toLowerCase()).join(", ")}.</p>}
            {log.events.length ? <ul className="al-rows">{log.events.map((e) => <li key={e.id}>
              <div><b>{e.href ? <Link className="sc-link" href={e.href}>{e.title}</Link> : e.title}</b><small>{e.detail.charAt(0).toLocaleUpperCase("vi-VN") + e.detail.slice(1)}</small><small>{e.actor}, <time dateTime={e.at}>{clock.format(new Date(e.at))}</time></small></div>
              <div><span className={`ui-badge${toneBadges[e.tone] ?? ""}`}>{auditKindLabels[e.kind]}</span></div>
            </li>)}</ul> : <div className="ui-empty"><b>{kind ? `Chưa có thay đổi ${auditKindLabels[kind].toLowerCase()} nào` : "Chưa có thay đổi nào được ghi nhận"}</b></div>}
            {(page > 1 || log.more) && <nav className="ui-pager" aria-label="Phân trang nhật ký">
              {page > 1 ? <Link className="ui-btn ui-btn-sm" href={href({ kind, page: page - 1 })}>Mới hơn</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Mới hơn</span>}
              <span>Trang {page}</span>
              {log.more ? <Link className="ui-btn ui-btn-sm" href={href({ kind, page: page + 1 })}>Cũ hơn</Link> : <span className="ui-btn ui-btn-sm" aria-disabled="true">Cũ hơn</span>}
            </nav>}
          </section>
        </div>

        <div>
          <section className="ui-card" aria-labelledby="security-protections">
            <header className="ui-card-head"><div><h2 id="security-protections">Lớp bảo vệ</h2><p>Theo cấu hình trong mã nguồn GrowDesk. {offCount ? `${offCount} mục chưa có.` : "Đã có đủ các mục."}</p></div></header>
            <ul className="al-rows sc-protections">{protections.map((p) => <li key={p.title}>
              <div><b>{p.href ? <a className="sc-link" href={p.href} {...(p.external ? { target: "_blank", rel: "noreferrer" } : {})}>{p.title}</a> : p.title}</b><small>{p.detail}</small></div>
              <div><span className={`ui-badge${stateBadges[p.state]}`}>{stateLabels[p.state]}</span></div>
            </li>)}</ul>
          </section>
        </div>
      </div>
    </main>
  );
}
