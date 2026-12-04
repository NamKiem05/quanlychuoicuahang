import Link from "next/link";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { series as loadSeries, type Series } from "@/lib/monitoring/service";
import { Sparkline, TimeChart } from "./charts";
import { formatValue, type Granularity } from "./chart-format";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock as clock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";
import "./overview.css";

/*
 * Monitoring overview (platform admins). Reads the same sources as before - monitor_series,
 * monitor_incidents, monitor_job_series and the latest probe samples - and lays them out as a
 * status banner, stat tiles and time charts on a continuous time axis.
 */

const severityLabels: Record<string, { label: string; tone: Tone }> = {
  critical: { label: "Nghiêm trọng", tone: "critical" }, high: { label: "Cao", tone: "serious" },
  medium: { label: "Trung bình", tone: "warning" }, low: { label: "Thấp", tone: "neutral" },
};
const incidentStatus: Record<string, string> = { open: "Đang mở", acknowledged: "Đã tiếp nhận", resolved: "Đã xử lý" };
export default async function MonitoringOverview({ hours, q }: { hours: number; q: string }) {
  // Per-request page: it reads the current time and live monitoring data.
  await connection();
  const db = createAdminClient();
  // One clock reading per render: every figure on the page uses the same "now".
  const now = new Date().getTime();
  const since = new Date(now - hours * 3_600_000).toISOString();
  const [history, active, recent, jobs, probes] = await Promise.all([
    loadSeries(hours),
    db.from("monitor_incidents").select("id", { count: "exact", head: true }).neq("status", "resolved"),
    db.from("monitor_incidents").select("id, status, created_at, observed, monitor_rules(name, severity)").order("created_at", { ascending: false }).limit(6),
    db.rpc("monitor_job_series", { since_time: since }),
    db.from("monitor_samples").select("source, status, duration_ms, created_at").in("kind", ["database", "service"]).order("created_at", { ascending: false }).limit(120),
  ]);

  const rows: Series[] = history.problem === undefined ? history.rows.filter((r) => r.source.includes(q)) : [];
  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const slot = (iso: string) => index.get(Math.floor(Date.parse(iso) / step) * step) ?? index.get(Date.parse(iso));

  // Per-bucket API and database figures.
  const api = buckets.map(() => ({ requests: 0, failures: 0, weighted: 0, p95: null as number | null }));
  const database = buckets.map(() => ({ requests: 0, weighted: 0 }));
  for (const row of rows) {
    const i = slot(row.bucket);
    if (i === undefined) continue;
    if (row.kind === "api") {
      const b = api[i];
      b.requests += Number(row.requests); b.failures += Number(row.failures); b.weighted += Number(row.mean_ms ?? 0) * Number(row.requests);
      if (row.p95_ms != null) b.p95 = Math.max(b.p95 ?? 0, Number(row.p95_ms));
    } else if (row.kind === "database") {
      database[i].requests += Number(row.requests); database[i].weighted += Number(row.mean_ms ?? 0) * Number(row.requests);
    }
  }
  const requests = api.map((b) => b.requests);
  const errorRate = api.map((b) => (b.requests ? (100 * b.failures) / b.requests : null));
  const apiMean = api.map((b) => (b.requests ? b.weighted / b.requests : null));
  const apiP95 = api.map((b) => (b.requests ? b.p95 : null));
  const dbMean = database.map((b) => (b.requests ? b.weighted / b.requests : null));
  const totalRequests = requests.reduce((n, v) => n + v, 0);
  const totalFailures = api.reduce((n, b) => n + b.failures, 0);
  const meanApi = totalRequests ? api.reduce((n, b) => n + b.weighted, 0) / totalRequests : null;

  // pg_cron runs: hourly from the database, by day for long periods.
  const jobRows = (jobs.data ?? []) as { bucket: string; total: number; failed: number; completed: number }[];
  const jobStep = hours <= 24 ? 3_600_000 : 86_400_000;
  const jobAxis = { buckets: [] as number[], granularity: (hours <= 24 ? "hour" : "day") as Granularity };
  for (let t = Math.floor((now - hours * 3_600_000) / jobStep) * jobStep; t <= now; t += jobStep) jobAxis.buckets.push(t);
  const jobIndex = new Map(jobAxis.buckets.map((t, i) => [t, i]));
  const jobDone = jobAxis.buckets.map(() => 0), jobFailed = jobAxis.buckets.map(() => 0);
  for (const row of jobRows) {
    const i = jobIndex.get(Math.floor(Date.parse(row.bucket) / jobStep) * jobStep);
    if (i === undefined) continue;
    jobDone[i] += Number(row.completed); jobFailed[i] += Number(row.failed);
  }
  const jobsTotal = jobRows.reduce((n, r) => n + Number(r.total), 0);
  const jobsFailed = jobRows.reduce((n, r) => n + Number(r.failed), 0);

  // Latest probe per source (database / external services); fresh = within 3 minutes.
  const latest = new Map<string, { status: number; duration_ms: number | null; created_at: string }>();
  for (const p of probes.data ?? []) if (!latest.has(p.source)) latest.set(p.source, p);
  const fresh = (at: string) => now - Date.parse(at) < 180_000;
  const services = [...latest].map(([source, p]) => ({ source, ...p, tone: (!fresh(p.created_at) ? "neutral" : p.status >= 500 ? "critical" : p.status >= 400 ? "warning" : "good") as Tone }));
  const failingServices = services.filter((s) => s.tone === "critical").length;
  const lastDb = [...rows].filter((r) => r.kind === "database").sort((a, b) => b.last_seen.localeCompare(a.last_seen))[0];

  const openIncidents = active.count ?? null;
  const status: { tone: Tone; title: string; detail: string } = active.error
    ? { tone: "neutral", title: "Chưa xác định được trạng thái", detail: "Không đọc được danh sách sự cố. Hãy tải lại trang." }
    : openIncidents ? { tone: "critical", title: `Có ${openIncidents} sự cố chưa đóng`, detail: "Xem và xử lý tại Cấu hình cảnh báo." }
      : failingServices ? { tone: "serious", title: `${failingServices} dịch vụ đang lỗi`, detail: "Theo lần kiểm tra trong 3 phút gần nhất." }
        : !totalRequests && !services.some((s) => fresh(s.created_at)) ? { tone: "neutral", title: "Chưa đủ dữ liệu để đánh giá", detail: "Chưa có mẫu đo trong khoảng thời gian này. Dữ liệu xuất hiện khi có yêu cầu API hoặc lần kiểm tra dịch vụ." }
          : { tone: "good", title: "Hệ thống hoạt động bình thường", detail: services.some((s) => fresh(s.created_at))
            ? "Không có sự cố mở và không có dịch vụ lỗi trong lần kiểm tra 3 phút gần nhất."
            : "Không có sự cố mở. Chưa có lần kiểm tra dịch vụ trong 3 phút gần nhất (mở Service Monitoring để kiểm tra ngay)." };

  // Per-source totals for the period.
  const bySource = new Map<string, { kind: string; source: string; method: string | null; requests: number; failures: number; serverErrors: number; weighted: number; p95: number | null; last: string }>();
  for (const r of rows) {
    const key = `${r.kind}|${r.method ?? ""}|${r.source}`;
    const item = bySource.get(key) ?? { kind: r.kind, source: r.source, method: r.method, requests: 0, failures: 0, serverErrors: 0, weighted: 0, p95: null, last: r.last_seen };
    item.requests += Number(r.requests); item.failures += Number(r.failures); item.serverErrors += Number(r.server_errors);
    item.weighted += Number(r.mean_ms ?? 0) * Number(r.requests);
    if (r.p95_ms != null) item.p95 = Math.max(item.p95 ?? 0, Number(r.p95_ms));
    if (r.last_seen > item.last) item.last = r.last_seen;
    bySource.set(key, item);
  }
  const sources = [...bySource.values()].sort((a, b) => b.requests - a.requests).slice(0, 30);
  const axisIso = buckets.map((t) => new Date(t).toISOString());

  const tiles = [
    { label: "Yêu cầu API", value: formatValue(totalRequests, "count"), caption: `trong ${rangeLabel(hours)}`, spark: requests as (number | null)[] },
    { label: "Tỷ lệ lỗi HTTP", value: totalRequests ? formatValue((100 * totalFailures) / totalRequests, "percent") : "—", caption: totalRequests ? `${totalFailures.toLocaleString("vi-VN")} lỗi 4xx/5xx` : "chưa có yêu cầu", spark: errorRate },
    { label: "Phản hồi API trung bình", value: formatValue(meanApi, "ms"), caption: "thời gian chạy route", spark: apiMean },
    { label: "Database", value: formatValue(lastDb?.mean_ms ?? null, "ms"), caption: lastDb ? `đo lúc ${clock.format(new Date(lastDb.last_seen))}` : "chưa có mẫu", spark: dbMean },
    { label: "Sự cố chưa đóng", value: openIncidents == null ? "—" : String(openIncidents), caption: "tất cả quy tắc", spark: null, href: "/admin/monitoring/alerts" },
    { label: "Tác vụ nền thất bại", value: jobs.error ? "—" : jobsFailed.toLocaleString("vi-VN"), caption: jobs.error ? "chưa đọc được pg_cron" : `trên ${jobsTotal.toLocaleString("vi-VN")} lần chạy`, spark: null, href: "/admin/monitoring/jobs" },
  ];

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Giám sát hệ thống" title="Tổng quan giám sát" description="Lưu lượng, độ trễ, lỗi và sự cố trên toàn nền tảng. Giờ hiển thị theo giờ Việt Nam." />
      <MonitorFilters path="/admin/monitoring" hours={hours} q={q} search />

      {history.problem !== undefined && <p className="mon-alert" role="alert">{history.problem}</p>}

      <StatusBanner tone={status.tone} title={status.title} action={status.tone === "critical" ? <Link href="/admin/monitoring/alerts">Xem sự cố →</Link> : undefined}>{status.detail}</StatusBanner>

      <section className="mon-tiles" aria-label="Chỉ số chính">
        {tiles.map((tile) => {
          const content = <>
            <span className="mon-tile-label">{tile.label}</span>
            <strong className="mon-tile-value">{tile.value}</strong>
            <span className="mon-tile-caption">{tile.caption}</span>
            {tile.spark && <Sparkline values={tile.spark} label={`Xu hướng ${tile.label.toLowerCase()}`} />}
          </>;
          return tile.href ? <Link key={tile.label} className="mon-tile is-link" href={tile.href}>{content}</Link> : <article key={tile.label} className="mon-tile">{content}</article>;
        })}
      </section>

      <div className="mon-grid">
        <TimeChart title="Lượng yêu cầu API" subtitle="Số yêu cầu đã ghi nhận theo từng mốc" kind="column" format="count" granularity={granularity} buckets={axisIso}
          series={[{ key: "requests", label: "Yêu cầu", color: "var(--mon-series-1)", values: requests }]} />
        <TimeChart title="Tỷ lệ lỗi HTTP" subtitle="Phần trăm phản hồi 4xx/5xx; mốc không có yêu cầu để trống" kind="line" format="percent" granularity={granularity} buckets={axisIso}
          series={[{ key: "errors", label: "Tỷ lệ lỗi", color: "var(--mon-series-1)", values: errorRate }]} />
        <TimeChart title="Độ trễ API" subtitle="Trung bình theo lượt gọi, và P95 của nguồn chậm nhất" kind="line" format="ms" granularity={granularity} buckets={axisIso}
          series={[{ key: "mean", label: "Trung bình", color: "var(--mon-series-1)", values: apiMean }, { key: "p95", label: "P95", color: "var(--mon-series-2)", values: apiP95 }]} />
        <TimeChart title="Độ trễ database" subtitle="Thời gian truy vấn qua Supabase Data API" kind="line" format="ms" granularity={granularity} buckets={axisIso}
          series={[{ key: "db", label: "Database", color: "var(--mon-series-1)", values: dbMean }]} />
        <div className="mon-wide">
          <TimeChart title="Tác vụ nền (pg_cron)" subtitle={jobs.error ? "Không đọc được lịch sử pg_cron." : "Số lần chạy theo kết quả"} kind="column" stacked format="count"
            granularity={jobAxis.granularity} buckets={jobAxis.buckets.map((t) => new Date(t).toISOString())}
            emptyText={jobs.error ? "Không đọc được lịch sử pg_cron." : "Chưa có lần chạy trong khoảng thời gian này."}
            series={[{ key: "done", label: "Thành công", color: "var(--mon-series-1)", values: jobDone }, { key: "failed", label: "Thất bại", color: "var(--mon-series-2)", values: jobFailed }]} />
        </div>
      </div>

      <div className="mon-panels">
        <section className="mon-panel" aria-labelledby="mon-services">
          <header><h2 id="mon-services">Sức khỏe dịch vụ</h2><Link href="/admin/monitoring/services">Chi tiết →</Link></header>
          {services.length === 0 ? <p className="mon-muted">Chưa có lần kiểm tra dịch vụ nào.</p> : <ul className="mon-list">
            {services.map((s) => <li key={s.source}>
              <div><b>{s.source}</b><small>{clock.format(new Date(s.created_at))}{s.duration_ms != null && ` · ${formatValue(s.duration_ms, "ms")}`}</small></div>
              <Pill tone={s.tone}>{s.tone === "good" ? "Hoạt động" : s.tone === "critical" ? `Lỗi ${s.status}` : s.tone === "warning" ? `Cảnh báo ${s.status}` : "Chưa kiểm tra lại"}</Pill>
            </li>)}
          </ul>}
        </section>
        <section className="mon-panel" aria-labelledby="mon-incidents">
          <header><h2 id="mon-incidents">Sự cố gần đây</h2><Link href="/admin/monitoring/alerts">Cấu hình cảnh báo →</Link></header>
          {recent.error ? <p className="mon-muted">Không đọc được sự cố.</p> : !recent.data?.length ? <p className="mon-muted">Chưa có sự cố nào được ghi nhận.</p> : <ul className="mon-list">
            {recent.data.map((incident) => {
              const rule = (Array.isArray(incident.monitor_rules) ? incident.monitor_rules[0] : incident.monitor_rules) as { name?: string; severity?: string } | null;
              const severity = severityLabels[rule?.severity ?? ""] ?? { label: rule?.severity ?? "—", tone: "neutral" as Tone };
              return <li key={incident.id}>
                <div><b>{rule?.name ?? "Quy tắc đã xóa"}</b><small>{clock.format(new Date(incident.created_at))} · {incidentStatus[incident.status] ?? incident.status}</small></div>
                <Pill tone={incident.status === "resolved" ? "neutral" : severity.tone}>{severity.label}</Pill>
              </li>;
            })}
          </ul>}
        </section>
      </div>

      <section className="mon-panel mon-sources" aria-labelledby="mon-sources">
        <header><h2 id="mon-sources">Chi tiết theo nguồn</h2><span className="mon-muted">{sources.length ? `${sources.length} nguồn, nhiều yêu cầu nhất trước` : ""}</span></header>
        {sources.length === 0 ? <p className="mon-muted">Chưa có mẫu đo trong khoảng thời gian này.</p> : <div className="mon-table-scroll"><table>
          <thead><tr><th scope="col">Nguồn</th><th scope="col">Loại</th><th scope="col" className="num">Yêu cầu</th><th scope="col" className="num">Lỗi</th><th scope="col" className="num">Tỷ lệ lỗi</th><th scope="col" className="num">Trung bình</th><th scope="col" className="num">P95</th><th scope="col">Gần nhất</th></tr></thead>
          <tbody>{sources.map((s) => <tr key={`${s.kind}|${s.method}|${s.source}`}>
            <th scope="row"><code>{s.method ? `${s.method} ` : ""}{s.source}</code></th>
            <td>{s.kind === "api" ? "API" : s.kind === "database" ? "Database" : s.kind === "service" ? "Dịch vụ" : "Ứng dụng"}</td>
            <td className="num">{s.requests.toLocaleString("vi-VN")}</td>
            <td className="num">{s.failures.toLocaleString("vi-VN")}{s.serverErrors > 0 && <small> ({s.serverErrors} × 5xx)</small>}</td>
            <td className="num">{formatValue(s.requests ? (100 * s.failures) / s.requests : null, "percent")}</td>
            <td className="num">{formatValue(s.requests ? s.weighted / s.requests : null, "ms")}</td>
            <td className="num">{formatValue(s.p95, "ms")}</td>
            <td>{clock.format(new Date(s.last))}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
    </main>
  );
}
