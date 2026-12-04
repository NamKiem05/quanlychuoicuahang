import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditKindLabels, loadAdminAudit } from "@/lib/admin/audit-log";
import { TimeChart } from "./charts";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";
import "./overview.css";
import "./database.css";
import "./security.css";

/*
 * Security monitoring (platform admins only): requests refused with 401/403 (monitor_samples), and
 * one timeline of what admins changed - staff roles (platform_staff_role_audit), regular accounts
 * (admin_account_audit, 202612040001) and stores (admin_store_security_audit).
 */

const sampleLimit = 5000;

export default async function SecurityPage({ hours }: { hours: number }) {
  await connection();
  const client = await createClient();
  const db = createAdminClient();
  const now = new Date().getTime();
  const since = new Date(now - hours * 3_600_000).toISOString();

  const [audit, rejected] = await Promise.all([
    // 200 entries of the period are enough for the counts below and the 40 shown.
    loadAdminAudit({ client, db, since, limit: 200 }),
    db.from("monitor_samples").select("source, status, created_at").eq("kind", "api").in("status", [401, 403]).gte("created_at", since).order("created_at", { ascending: false }).limit(sampleLimit),
  ]);
  if (rejected.error) throw Error("Không đọc được lịch sử từ chối truy cập");
  const events = audit.events.slice(0, 40);
  const roleChanges = audit.events.filter((e) => e.kind === "role").length;
  const storeChanges = audit.events.filter((e) => e.kind === "store").length;

  // Refused requests per bucket and per route.
  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const s401 = buckets.map(() => 0), s403 = buckets.map(() => 0);
  const routes = new Map<string, { s401: number; s403: number; last: string }>();
  for (const r of rejected.data) {
    const i = index.get(Math.floor(Date.parse(r.created_at) / step) * step);
    if (i !== undefined) (r.status === 401 ? s401 : s403)[i] += 1;
    const route = routes.get(r.source) ?? { s401: 0, s403: 0, last: r.created_at };
    if (r.status === 401) route.s401 += 1; else route.s403 += 1;
    if (r.created_at > route.last) route.last = r.created_at;
    routes.set(r.source, route);
  }
  const totalRejected = rejected.data.length;
  const topRoutes = [...routes].sort((a, b) => b[1].s401 + b[1].s403 - (a[1].s401 + a[1].s403)).slice(0, 8);
  const suspensions = audit.events.filter((e) => e.kind === "account" && e.action === "suspended").length;
  const accountLogMissing = audit.missing.includes("account");

  const banner: { tone: Tone; title: string; detail: string } = totalRejected >= 50
    ? { tone: "serious", title: `${totalRejected.toLocaleString("vi-VN")} yêu cầu bị từ chối trong ${rangeLabel(hours)}`, detail: "Lượng từ chối cao có thể là dò quyền truy cập hoặc một tích hợp đang dùng sai khóa. Xem các route bên dưới." }
    : roleChanges ? { tone: "neutral", title: `${roleChanges} thay đổi quyền quản trị`, detail: "Kiểm tra lại các lần cấp hoặc thu hồi quyền trong nhật ký bên dưới." }
      : { tone: "good", title: "Không có dấu hiệu bất thường", detail: `${totalRejected ? `${totalRejected} yêu cầu bị từ chối` : "Không có yêu cầu bị từ chối"} và không có thay đổi quyền quản trị trong ${rangeLabel(hours)}.` };

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Security Monitoring" title="Security Monitoring" description="Yêu cầu bị từ chối truy cập và các thay đổi do quản trị viên thực hiện: quyền, tài khoản, cửa hàng." />
      <MonitorFilters path="/admin/monitoring/security" hours={hours} />
      <StatusBanner tone={banner.tone} title={banner.title}>{banner.detail}</StatusBanner>

      <section className="mon-tiles mon-tiles-4" aria-label="Chỉ số bảo mật">
        <article className="mon-tile"><span className="mon-tile-label">Yêu cầu bị từ chối</span><strong className="mon-tile-value">{totalRejected.toLocaleString("vi-VN")}{totalRejected >= sampleLimit && "+"}</strong><span className="mon-tile-caption">{s401.reduce((n, v) => n + v, 0)} chưa đăng nhập · {s403.reduce((n, v) => n + v, 0)} không đủ quyền</span></article>
        <article className="mon-tile"><span className="mon-tile-label">Thay đổi quyền quản trị</span><strong className="mon-tile-value">{roleChanges}</strong><span className="mon-tile-caption">cấp, đổi hoặc thu hồi</span></article>
        <article className="mon-tile"><span className="mon-tile-label">Tài khoản bị khóa</span><strong className="mon-tile-value">{accountLogMissing ? "—" : suspensions}</strong><span className="mon-tile-caption">{accountLogMissing ? "cần migration 202612040001" : "do quản trị viên khóa"}</span></article>
        <article className="mon-tile"><span className="mon-tile-label">Thay đổi cửa hàng</span><strong className="mon-tile-value">{audit.failed.includes("store") || audit.missing.includes("store") ? "—" : storeChanges}</strong><span className="mon-tile-caption">do quản trị viên thực hiện</span></article>
      </section>

      <div className="mon-grid">
        <TimeChart title="Yêu cầu bị từ chối" subtitle="401: chưa đăng nhập hoặc chữ ký sai · 403: không đủ quyền" kind="column" stacked format="count"
          granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
          emptyText="Không có yêu cầu nào bị từ chối trong khoảng thời gian này."
          series={[
            { key: "401", label: "401", color: "var(--mon-warning)", values: s401 },
            { key: "403", label: "403", color: "var(--mon-critical)", values: s403 },
          ]} />
        <section className="mon-panel" aria-labelledby="mon-sec-routes">
          <header><h2 id="mon-sec-routes">Route bị từ chối nhiều nhất</h2></header>
          {topRoutes.length ? <ul className="mon-list">{topRoutes.map(([route, r]) => <li key={route}>
            <div><b><code>{route}</code></b><small>Gần nhất {monitorClock.format(new Date(r.last))}</small></div>
            <span className="mon-sec-counts">{r.s401 > 0 && <Pill tone="warning">{r.s401} × 401</Pill>}{r.s403 > 0 && <Pill tone="critical">{r.s403} × 403</Pill>}</span>
          </li>)}</ul> : <p className="mon-db-empty">Không có route nào bị từ chối.</p>}
        </section>
      </div>

      <section className="mon-panel mon-db-queries" aria-labelledby="mon-sec-log">
        <header><h2 id="mon-sec-log">Nhật ký thay đổi quản trị</h2><span className="mon-db-hint">Quyền, tài khoản và cửa hàng · {rangeLabel(hours)}</span></header>
        {accountLogMissing && <p className="mon-db-empty">Chưa có nhật ký tài khoản: chạy migration 202612040001_admin_account_audit.sql.</p>}
        {audit.failed.length > 0 && <p className="mon-db-empty" role="alert">Không đọc được nhật ký: {audit.failed.map((k) => auditKindLabels[k].toLowerCase()).join(", ")}.</p>}
        {events.length ? <ol className="mon-sec-log">{events.map((e) => <li key={e.id} data-tone={e.tone}>
          <span className="mon-sec-kind" data-kind={e.kind}>{auditKindLabels[e.kind]}</span>
          <div className="mon-sec-copy">
            <b>{e.href ? <Link href={e.href}>{e.title}</Link> : e.title}</b>
            <small>{e.detail}</small>
          </div>
          <div className="mon-sec-meta"><span>{e.actor}</span><time dateTime={e.at}>{monitorClock.format(new Date(e.at))}</time></div>
        </li>)}</ol> : <p className="mon-db-empty">Không có thay đổi nào trong {rangeLabel(hours)}.</p>}
      </section>
    </main>
  );
}
