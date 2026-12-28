import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditKindLabels, loadAdminAudit } from "@/lib/admin/audit-log";
import StatCard from "@/components/ui/stat-card";
import { TimeChart } from "./charts";
import { MonitorFrame, Panel, Pill, monitorClock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";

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
    <MonitorFrame title="Từ chối truy cập" description="Yêu cầu bị từ chối truy cập và các thay đổi do quản trị viên thực hiện: quyền, tài khoản, cửa hàng."
      path="/admin/monitoring/security" hours={hours} banner={banner}>
      <section className="ui-stats" aria-label="Chỉ số bảo mật">
        <StatCard label="Yêu cầu bị từ chối" value={`${totalRejected.toLocaleString("vi-VN")}${totalRejected >= sampleLimit ? "+" : ""}`} note={`${s401.reduce((n, v) => n + v, 0)} chưa đăng nhập, ${s403.reduce((n, v) => n + v, 0)} không đủ quyền`} />
        <StatCard label="Thay đổi quyền quản trị" value={roleChanges} note="cấp, đổi hoặc thu hồi" />
        <StatCard label="Tài khoản bị khóa" value={accountLogMissing ? "—" : suspensions} note={accountLogMissing ? "cần migration 202612040001" : "do quản trị viên khóa"} />
        <StatCard label="Thay đổi cửa hàng" value={audit.failed.includes("store") || audit.missing.includes("store") ? "—" : storeChanges} note="do quản trị viên thực hiện" />
      </section>

      <div className="mon-grid">
        <TimeChart title="Yêu cầu bị từ chối" subtitle="401: chưa đăng nhập hoặc chữ ký sai. 403: không đủ quyền." kind="column" stacked format="count"
          granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
          emptyText="Không có yêu cầu nào bị từ chối trong khoảng thời gian này."
          series={[
            { key: "401", label: "401", color: "var(--mon-warning)", values: s401 },
            { key: "403", label: "403", color: "var(--mon-critical)", values: s403 },
          ]} />
        <Panel id="mon-sec-routes" title="Route bị từ chối nhiều nhất">
          {topRoutes.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Route</th><th scope="col" className="ui-num">401</th><th scope="col" className="ui-num">403</th><th scope="col">Gần nhất</th></tr></thead>
            <tbody>{topRoutes.map(([route, r]) => <tr key={route}>
              <td><code>{route}</code></td><td className="ui-num">{r.s401}</td><td className="ui-num">{r.s403}</td><td className="al-nowrap">{monitorClock.format(new Date(r.last))}</td>
            </tr>)}</tbody>
          </table></div> : <p className="ui-empty">Không có route nào bị từ chối.</p>}
        </Panel>
      </div>

      <Panel id="mon-sec-log" title="Nhật ký thay đổi quản trị" aside={<span>Quyền, tài khoản và cửa hàng trong {rangeLabel(hours)}</span>}>
        {accountLogMissing && <p className="ui-note">Chưa có nhật ký tài khoản: chạy migration 202612040001_admin_account_audit.sql.</p>}
        {audit.failed.length > 0 && <p className="ui-empty" role="alert">Không đọc được nhật ký: {audit.failed.map((k) => auditKindLabels[k].toLowerCase()).join(", ")}.</p>}
        {events.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Thời điểm</th><th scope="col">Loại</th><th scope="col">Thay đổi</th><th scope="col">Người thực hiện</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}>
            <td className="al-nowrap"><time dateTime={e.at}>{monitorClock.format(new Date(e.at))}</time></td>
            <td><Pill tone={e.tone}>{auditKindLabels[e.kind]}</Pill></td>
            <td>{e.href ? <Link href={e.href}>{e.title}</Link> : e.title}<small>{e.detail}</small></td>
            <td>{e.actor}</td>
          </tr>)}</tbody>
        </table></div> : <p className="ui-empty">Không có thay đổi nào trong {rangeLabel(hours)}.</p>}
      </Panel>
    </MonitorFrame>
  );
}
