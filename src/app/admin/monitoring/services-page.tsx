import Link from "next/link";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { probeDataApi, probeSupabase } from "@/lib/monitoring/probes";
import { series as loadSeries } from "@/lib/monitoring/service";
import { Sparkline } from "./charts";
import { formatValue } from "./chart-format";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";
import RecheckButton from "./recheck-button";
import "./overview.css";
import "./database.css";
import "./services.css";

/*
 * Service monitoring: every visit (and every live refresh) checks the Supabase Data API, Auth and
 * Storage plus the external services configured with MONITOR_HEALTH_<NAME>_URL. Each check is
 * recorded, which builds the uptime and latency history shown per service.
 */

const external = [
  { name: "SePay", env: "MONITOR_HEALTH_PAYMENT_URL", role: "Thanh toán chuyển khoản" },
  { name: "GHN", env: "MONITOR_HEALTH_SHIPPING_URL", role: "Vận chuyển" },
  { name: "Email", env: "MONITOR_HEALTH_EMAIL_URL", role: "Gửi email" },
  { name: "AI", env: "MONITOR_HEALTH_AI_URL", role: "Trợ lý AI" },
  { name: "Domain / SSL", env: "MONITOR_HEALTH_DOMAIN_URL", role: "Tên miền và chứng chỉ" },
];
const supabase = [
  { name: "Data API", source: "Supabase Data API", role: "Đọc/ghi dữ liệu (PostgREST)" },
  { name: "Auth", source: "Auth", role: "Đăng nhập, phiên" },
  { name: "Storage", source: "Storage", role: "Ảnh và tệp" },
];
const states: Record<string, { tone: Tone; label: string }> = {
  Operational: { tone: "good", label: "Hoạt động" }, Degraded: { tone: "warning", label: "Chậm" },
  "Major Outage": { tone: "critical", label: "Gián đoạn" }, Unknown: { tone: "neutral", label: "Không xác định" },
};
const statusTone = (status: number): Tone => (status >= 500 ? "critical" : status >= 400 ? "warning" : "good");
const fullTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit" });
const pageSize = 25;

export default async function ServicesPage({ hours, page }: { hours: number; page: number }) {
  await connection();
  const db = createAdminClient();
  const now = new Date().getTime();
  const timeout = Math.min(10000, Math.max(500, Number(process.env.MONITOR_HEALTH_TIMEOUT_MS) || 4000));
  const since = new Date(now - hours * 3_600_000).toISOString();
  const start = (page - 1) * pageSize;

  const [dataApi, probes, history, recent] = await Promise.all([
    probeDataApi(timeout),
    probeSupabase(timeout),
    loadSeries(hours),
    db.from("monitor_samples").select("id, source, status, duration_ms, created_at").in("kind", ["service", "database"])
      .gte("created_at", since).order("created_at", { ascending: false }).order("id").range(start, start + pageSize),
  ]);
  const live = new Map([[dataApi.name, dataApi], ...probes.map((p) => [p.name, p] as const)]);

  // Per source: checks, failures and mean latency per bucket of the period.
  const { buckets, step } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const bySource = new Map<string, { checks: number; failures: number; sum: number[]; n: number[] }>();
  for (const row of history.problem === undefined ? history.rows : []) {
    if (row.kind !== "service" && row.kind !== "database") continue;
    const item = bySource.get(row.source) ?? { checks: 0, failures: 0, sum: buckets.map(() => 0), n: buckets.map(() => 0) };
    item.checks += Number(row.requests); item.failures += Number(row.failures);
    const i = index.get(Math.floor(Date.parse(row.bucket) / step) * step);
    if (i !== undefined && row.mean_ms != null) { item.sum[i] += Number(row.mean_ms) * Number(row.requests); item.n[i] += Number(row.requests); }
    bySource.set(row.source, item);
  }

  const cards = [
    ...supabase.map((s) => ({ ...s, configured: true, env: null as string | null })),
    ...external.map((s) => ({ ...s, source: s.name, configured: Boolean(process.env[s.env]) })),
  ].map((s) => {
    const check = live.get(s.name);
    const stats = bySource.get(s.source);
    return { ...s, check, state: states[check?.state ?? "Unknown"] ?? states.Unknown, stats, uptime: stats?.checks ? (100 * (stats.checks - stats.failures)) / stats.checks : null };
  });
  const configured = cards.filter((c) => c.configured);
  const down = configured.filter((c) => c.state.tone === "critical");
  const slow = configured.filter((c) => c.state.tone === "warning");
  const unknown = configured.filter((c) => c.state.tone === "neutral");
  const banner: { tone: Tone; title: string; detail: string } = down.length
    ? { tone: "critical", title: `${down.length} dịch vụ đang gián đoạn`, detail: down.map((c) => c.name).join(", ") + " không phản hồi trong lần kiểm tra vừa rồi." }
    : slow.length || unknown.length ? { tone: "serious", title: slow.length ? `${slow.length} dịch vụ phản hồi chậm` : `${unknown.length} dịch vụ chưa xác định được`, detail: [...slow, ...unknown].map((c) => `${c.name}: ${c.state.label}`).join(" · ") }
      : { tone: "good", title: "Tất cả dịch vụ đang hoạt động", detail: `${configured.length} dịch vụ phản hồi bình thường lúc ${monitorClock.format(new Date(now))}.` };

  const rows = recent.data ?? [];
  const more = rows.length > pageSize;
  const href = (p: number) => `/admin/monitoring/services?${new URLSearchParams({ hours: String(hours), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Service Monitoring" title="Service Monitoring" description="Tình trạng các dịch vụ GrowDesk phụ thuộc: Supabase và các dịch vụ bên ngoài. Giờ hiển thị theo giờ Việt Nam." />
      <MonitorFilters path="/admin/monitoring/services" hours={hours} />
      <StatusBanner tone={banner.tone} title={banner.title} action={<RecheckButton />}>{banner.detail}</StatusBanner>

      <h2 className="mon-section-title">Supabase</h2>
      <section className="mon-svc-grid" aria-label="Dịch vụ Supabase">{cards.filter((c) => !c.env).map((c) => <ServiceCard key={c.name} card={c} hours={hours} />)}</section>

      <h2 className="mon-section-title">Dịch vụ bên ngoài</h2>
      <section className="mon-svc-grid" aria-label="Dịch vụ bên ngoài">{cards.filter((c) => c.env).map((c) => <ServiceCard key={c.name} card={c} hours={hours} />)}</section>
      {cards.some((c) => c.env && !c.configured) && <p className="mon-footnote">Dịch vụ bên ngoài được kiểm tra khi đặt biến môi trường phía máy chủ trỏ tới một địa chỉ kiểm tra (health check) của dịch vụ đó, ví dụ <code>MONITOR_HEALTH_PAYMENT_URL</code>, rồi khởi động lại ứng dụng.</p>}

      <section className="mon-panel mon-db-queries" aria-labelledby="mon-svc-history">
        <header><h2 id="mon-svc-history">Lịch sử kiểm tra</h2><span className="mon-db-hint">{rangeLabel(hours)} · mới nhất trước</span></header>
        {recent.error ? <p className="mon-db-empty" role="alert">Không đọc được lịch sử kiểm tra.</p>
          : rows.length ? <div className="mon-table-scroll"><table className="mon-db-table">
            <thead><tr><th scope="col">Thời điểm</th><th scope="col">Dịch vụ</th><th scope="col">Kết quả</th><th scope="col" className="is-num">Thời gian phản hồi</th></tr></thead>
            <tbody>{rows.slice(0, pageSize).map((row) => <tr key={row.id}>
              <td className="mon-api-time">{fullTime.format(new Date(row.created_at))}</td>
              <td><b>{row.source}</b></td>
              <td><Pill tone={statusTone(row.status)}>{row.status} {row.status >= 500 ? "Lỗi dịch vụ" : row.status >= 400 ? "Từ chối" : "OK"}</Pill></td>
              <td className="is-num">{formatValue(row.duration_ms, "ms")}</td>
            </tr>)}</tbody>
          </table></div> : <p className="mon-db-empty">Chưa có lần kiểm tra nào trong khoảng thời gian này.</p>}
        {(page > 1 || more) && <nav className="mon-svc-pages" aria-label="Phân trang lịch sử">
          <span>Trang {page}</span>
          <div>{page > 1 && <Link href={href(page - 1)}>← Mới hơn</Link>}{more && <Link href={href(page + 1)}>Cũ hơn →</Link>}</div>
        </nav>}
      </section>
    </main>
  );
}

type Card = { name: string; role: string; configured: boolean; env: string | null; check?: { duration: number }; state: { tone: Tone; label: string }; stats?: { checks: number; sum: number[]; n: number[] }; uptime: number | null };

function ServiceCard({ card, hours }: { card: Card; hours: number }) {
  if (!card.configured) return <article className="mon-svc" data-off>
    <header><div><b>{card.name}</b><small>{card.role}</small></div><Pill tone="neutral">Chưa cấu hình</Pill></header>
    <p className="mon-svc-off">Đặt <code>{card.env}</code> để bắt đầu theo dõi.</p>
  </article>;
  const trend = card.stats ? card.stats.sum.map((sum, i) => (card.stats!.n[i] ? sum / card.stats!.n[i] : null)) : [];
  return <article className="mon-svc" data-tone={card.state.tone}>
    <header><div><b>{card.name}</b><small>{card.role}</small></div><Pill tone={card.state.tone}>{card.state.label}</Pill></header>
    <dl>
      <div><dt>Vừa đo</dt><dd>{formatValue(card.check?.duration ?? null, "ms")}</dd></div>
      <div><dt>Hoạt động {rangeLabel(hours)}</dt><dd>{card.uptime == null ? "—" : `${card.uptime.toLocaleString("vi-VN", { maximumFractionDigits: card.uptime >= 99.95 || card.uptime < 99 ? 1 : 2 })}%`}</dd></div>
      <div><dt>Số lần đo</dt><dd>{(card.stats?.checks ?? 0).toLocaleString("vi-VN")}</dd></div>
    </dl>
    <Sparkline values={trend} label={`Độ trễ ${card.name} trong ${rangeLabel(hours)}`} />
  </article>;
}
