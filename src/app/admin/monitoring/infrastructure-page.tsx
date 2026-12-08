import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { infrastructure } from "@/lib/monitoring/infrastructure";
import { serverlessHost, supabaseDashboardLinks } from "@/lib/monitoring/hosting";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { probeDataApi, probeSupabase } from "@/lib/monitoring/probes";
import { series as loadSeries } from "@/lib/monitoring/service";
import { Sparkline, TimeChart } from "./charts";
import { formatBytes, formatDuration, formatValue, type ValueFormat } from "./chart-format";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock, timeAxis, type Tone } from "./monitor-ui";
import "./overview.css";

/*
 * Infrastructure monitoring. Two kinds of sources:
 *  - the application server's CPU, RAM, disk, network and uptime, read from Prometheus when the
 *    operator configured it (MONITOR_PROMETHEUS_URL + MONITOR_PROMQL_*); otherwise a setup guide, or on
 *    Vercel (no fixed server to measure) links to the Vercel and Supabase dashboards;
 *  - Supabase, measured directly: database size and connections (monitor_db_stats), and a live
 *    check of the Data API, Auth and Storage on every visit (recorded, so history builds up).
 */

const serverMetrics: { key: string; label: string; format: ValueFormat | "duration"; promql: string }[] = [
  { key: "CPU", label: "CPU", format: "percent", promql: '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))' },
  { key: "RAM", label: "RAM", format: "percent", promql: "100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)" },
  { key: "Ổ đĩa", label: "Ổ đĩa", format: "percent", promql: '100 * (1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"})' },
  { key: "Lưu lượng mạng", label: "Mạng (vào + ra)", format: "bytesPerSecond", promql: "sum(rate(node_network_receive_bytes_total[5m]) + rate(node_network_transmit_bytes_total[5m]))" },
  { key: "Uptime", label: "Thời gian chạy liên tục", format: "duration", promql: "time() - node_boot_time_seconds" },
];
const envNames = ["CPU", "MEMORY", "DISK", "NETWORK", "UPTIME"];
const serviceStates: Record<string, { tone: Tone; label: string }> = {
  Operational: { tone: "good", label: "Hoạt động" }, Degraded: { tone: "warning", label: "Chậm" },
  "Major Outage": { tone: "critical", label: "Gián đoạn" }, Unknown: { tone: "neutral", label: "Không xác định" },
};
const supabaseSeries = [
  { source: "Supabase Data API", label: "Data API", color: "var(--mon-series-1)" },
  { source: "Auth", label: "Auth", color: "var(--mon-series-2)" },
  { source: "Storage", label: "Storage", color: "var(--mon-series-3)" },
];

const show = (value: number | null, format: ValueFormat | "duration") => format === "duration" ? formatDuration(value) : formatValue(value, format);

export default async function InfrastructurePage({ hours }: { hours: number }) {
  await connection();
  const db = createAdminClient();
  const now = new Date().getTime();
  const timeout = Math.min(10000, Math.max(500, Number(process.env.MONITOR_HEALTH_TIMEOUT_MS) || 4000));

  const [metrics, probes, dataApiCheck, stats, history] = await Promise.all([
    infrastructure(hours),
    probeSupabase(timeout),
    probeDataApi(timeout),
    db.rpc("monitor_db_stats").maybeSingle<{ bytes: number; active_connections: number }>(),
    loadSeries(hours),
  ]);

  const configured = Boolean(process.env.MONITOR_PROMETHEUS_URL);
  // On Vercel without Prometheus the server tiles can never fill: show where to look instead.
  const serverless = !configured && serverlessHost(process.env) === "vercel";
  const supabaseLinks = supabaseDashboardLinks(getSupabaseEnv().url);
  const missingQueries = envNames.filter((name) => !process.env[`MONITOR_PROMQL_${name}`]);
  const available = metrics.filter((m) => m.latest);
  const unavailable = metrics.filter((m) => !m.latest);
  const banner: { tone: Tone; title: string; detail: string } = serverless
    ? { tone: "neutral", title: "Ứng dụng chạy trên Vercel (serverless)", detail: "Không có máy chủ ứng dụng cố định để đo CPU, RAM, ổ đĩa: Vercel tự cấp và thu hồi tài nguyên cho từng yêu cầu. Xem tài nguyên tại bảng điều khiển của Vercel và Supabase (liên kết bên dưới). Database và dịch vụ Supabase vẫn được đo trực tiếp trên trang này." }
    : !configured
    ? { tone: "neutral", title: "Chưa kết nối nguồn đo máy chủ", detail: "CPU, RAM, ổ đĩa và mạng của máy chủ ứng dụng cần Prometheus (hướng dẫn bên dưới). Database và dịch vụ Supabase vẫn được đo trực tiếp." }
    : unavailable.length ? { tone: "warning", title: `${available.length}/${metrics.length} chỉ số có dữ liệu`, detail: unavailable.map((m) => `${m.label}: ${m.state}`).join(" · ") }
      : { tone: "good", title: "Đang nhận số liệu máy chủ từ Prometheus", detail: "Có dữ liệu cho tất cả chỉ số trong khoảng thời gian đã chọn." };

  // Supabase latency history on the same continuous axis as the overview.
  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const latency = supabaseSeries.map((s) => ({ ...s, sum: buckets.map(() => 0), n: buckets.map(() => 0) }));
  for (const row of history.problem === undefined ? history.rows : []) {
    const target = latency.find((s) => s.source === row.source && (row.kind === "service" || row.kind === "database"));
    const i = index.get(Math.floor(Date.parse(row.bucket) / step) * step);
    if (!target || i === undefined || row.mean_ms == null) continue;
    target.sum[i] += Number(row.mean_ms) * Number(row.requests); target.n[i] += Number(row.requests);
  }
  const checks = [dataApiCheck, ...probes.filter((p) => p.name === "Auth" || p.name === "Storage")];
  const otherProbes = probes.filter((p) => p.name !== "Auth" && p.name !== "Storage");

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Hạ tầng" title="Hạ tầng" description="Tài nguyên máy chủ ứng dụng, database và các dịch vụ Supabase. Giờ hiển thị theo giờ Việt Nam." />
      <MonitorFilters path="/admin/monitoring/infrastructure" hours={hours} />
      <StatusBanner tone={banner.tone} title={banner.title}>{banner.detail}</StatusBanner>

      <h2 className="mon-section-title">Máy chủ ứng dụng</h2>
      {serverless ? <section className="mon-panel mon-sources mon-hosting" aria-labelledby="mon-hosting">
        <header><h2 id="mon-hosting">Xem tài nguyên ở đâu</h2></header>
        <ul className="mon-list">
          <li><div><b>Vercel · ứng dụng web</b><small>Thời gian phản hồi, lỗi, nhật ký và mức dùng của các hàm: mở dự án → Observability, Logs, Usage.</small></div>
            <a className="mon-hosting-link" href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">Mở Vercel ↗</a></li>
          <li><div><b>Supabase · máy chủ database</b><small>CPU, RAM, ổ đĩa và số kết nối của database: mục Reports của project{supabaseLinks.found ? "" : " (chọn project trong danh sách)"}.</small></div>
            <a className="mon-hosting-link" href={supabaseLinks.reports} target="_blank" rel="noreferrer">Mở Supabase Reports ↗</a></li>
        </ul>
      </section> : <section className="mon-tiles mon-tiles-5" aria-label="Tài nguyên máy chủ">
        {serverMetrics.map((def) => {
          const metric = metrics.find((m) => m.label === def.key);
          const points = metric?.points ?? [];
          const latest = metric?.latest;
          const value = latest?.value ?? null;
          const angle = Math.min(100, Math.max(0, value ?? 0)) * 1.8;
          return <article key={def.key} className="mon-tile" data-empty={!latest || undefined}>
            <span className="mon-tile-label">{def.label}</span>
            {def.format === "percent" ? (
              <div className="mon-resource-gauge">
                <span className="mon-resource-gauge-arc" aria-hidden="true"
                  style={{ background: `conic-gradient(from 270deg, var(--mon-series-1) ${angle}deg, var(--mon-line) ${angle}deg 180deg, transparent 180deg)` }} />
                <strong className="mon-tile-value">{show(value, def.format)}</strong>
              </div>
            ) : <strong className="mon-tile-value">{show(value, def.format)}</strong>}
            <span className="mon-tile-caption">{!configured ? "Chưa kết nối Prometheus" : latest ? `Mẫu gần nhất lúc ${monitorClock.format(new Date(latest.time))}` : metric?.state}</span>
            {def.format !== "percent" && points.length > 1 && <Sparkline values={points.map((p) => p.value)} label={`Xu hướng ${def.label}`} />}
          </article>;
        })}
      </section>}

      {available.length > 0 && <><div className="mon-grid">
        {serverMetrics.filter((def) => def.format !== "duration").map((def) => {
          const metric = metrics.find((m) => m.label === def.key);
          const points = metric?.points ?? [];
          return <TimeChart key={def.key} title={def.label} subtitle={def.format === "percent" ? "Phần trăm sử dụng" : "Byte mỗi giây"} kind="line"
            format={def.format as ValueFormat} granularity={hours <= 24 ? "hour" : "day"} buckets={points.map((p) => p.time)}
            emptyText={metric?.state}
            series={[{ key: def.key, label: def.label, color: "var(--mon-series-1)", values: points.map((p) => p.value) }]} />;
        })}
      </div><p className="mon-footnote">Đường biểu đồ ngắt ở những mốc Prometheus không trả về số đo.</p></>}

      {(!configured || missingQueries.length > 0) && <details className="mon-panel mon-setup" open={!configured && !serverless}>
        <summary>{configured ? `Còn thiếu ${missingQueries.length} truy vấn Prometheus` : serverless ? "Khi tự thuê máy chủ (VPS): cách kết nối Prometheus" : "Cách kết nối số liệu máy chủ"}</summary>
        <p>Cần một máy chủ Prometheus (hoặc dịch vụ tương thích, ví dụ Grafana Cloud) đang thu số liệu của máy chạy ứng dụng, thường qua <code>node_exporter</code>. Khi ứng dụng chạy trên nền tảng serverless (như Vercel) thì không có một máy chủ cố định để đo CPU/RAM; khi đó theo dõi qua bảng điều khiển của nền tảng.</p>
        <p>Đặt các biến môi trường phía máy chủ rồi khởi động lại ứng dụng. Mỗi truy vấn phải trả về đúng một chuỗi dữ liệu:</p>
        <div className="mon-table-scroll"><table>
          <thead><tr><th scope="col">Biến môi trường</th><th scope="col">Ví dụ (node_exporter)</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>
            <tr><th scope="row"><code>MONITOR_PROMETHEUS_URL</code></th><td>Địa chỉ HTTP API, ví dụ <code>https://prometheus.example.com/</code></td><td><Pill tone={configured ? "good" : "neutral"}>{configured ? "Đã đặt" : "Chưa đặt"}</Pill></td></tr>
            <tr><th scope="row"><code>MONITOR_PROMETHEUS_TOKEN</code></th><td>Bearer token nếu Prometheus yêu cầu (không bắt buộc)</td><td><Pill tone={process.env.MONITOR_PROMETHEUS_TOKEN ? "good" : "neutral"}>{process.env.MONITOR_PROMETHEUS_TOKEN ? "Đã đặt" : "Chưa đặt"}</Pill></td></tr>
            {serverMetrics.map((def, i) => <tr key={def.key}>
              <th scope="row"><code>MONITOR_PROMQL_{envNames[i]}</code></th>
              <td><code className="mon-code">{def.promql}</code></td>
              <td><Pill tone={missingQueries.includes(envNames[i]) ? "neutral" : "good"}>{missingQueries.includes(envNames[i]) ? "Chưa đặt" : "Đã đặt"}</Pill></td>
            </tr>)}
          </tbody>
        </table></div>
      </details>}

      <h2 className="mon-section-title">Database & dịch vụ Supabase</h2>
      <section className="mon-tiles mon-tiles-5" aria-label="Database và dịch vụ Supabase">
        <article className="mon-tile">
          <span className="mon-tile-label">Dung lượng database</span>
          <strong className="mon-tile-value">{stats.data ? formatBytes(Number(stats.data.bytes)) : "—"}</strong>
          <span className="mon-tile-caption">{stats.error ? "chưa đọc được (monitor_db_stats)" : "pg_database_size"}</span>
        </article>
        <article className="mon-tile">
          <span className="mon-tile-label">Kết nối đang hoạt động</span>
          <strong className="mon-tile-value">{stats.data ? Number(stats.data.active_connections).toLocaleString("vi-VN") : "—"}</strong>
          <span className="mon-tile-caption">truy vấn đang chạy lúc này</span>
        </article>
        {checks.map((check) => {
          const state = serviceStates[check.state] ?? serviceStates.Unknown;
          return <article key={check.name} className="mon-tile">
            <span className="mon-tile-label">{check.name}</span>
            <strong className="mon-tile-value">{formatValue(check.duration, "ms")}</strong>
            <span className="mon-tile-caption"><Pill tone={state.tone}>{state.label}</Pill></span>
          </article>;
        })}
      </section>
      <p className="mon-footnote">Độ trễ ở trên là lần đo vừa thực hiện khi mở trang ({monitorClock.format(new Date(now))}). Mỗi lần đo được lưu vào lịch sử; lịch sử dày hơn khi đặt lịch gọi <code>/api/monitoring/collect</code>.</p>

      <div className="mon-grid">
        <div className="mon-wide">
          <TimeChart title="Độ trễ dịch vụ Supabase" subtitle="Thời gian phản hồi trung bình của các lần đo trong từng mốc" kind="line" format="ms"
            granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
            emptyText={history.problem ?? "Chưa có lần đo nào trong khoảng thời gian này."}
            series={latency.map((s) => ({ key: s.source, label: s.label, color: s.color, values: s.sum.map((sum, i) => (s.n[i] ? sum / s.n[i] : null)) }))} />
        </div>
      </div>

      {otherProbes.length > 0 && <section className="mon-panel mon-sources" aria-labelledby="mon-other">
        <header><h2 id="mon-other">Dịch vụ bên ngoài</h2></header>
        <ul className="mon-list">{otherProbes.map((p) => {
          const state = serviceStates[p.state] ?? serviceStates.Unknown;
          return <li key={p.name}><div><b>{p.name}</b><small>{formatValue(p.duration, "ms")}</small></div><Pill tone={state.tone}>{state.label}</Pill></li>;
        })}</ul>
      </section>}
    </main>
  );
}
