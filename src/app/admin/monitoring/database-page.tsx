import Link from "next/link";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { probeDataApi } from "@/lib/monitoring/probes";
import { series as loadSeries } from "@/lib/monitoring/service";
import { TimeChart } from "./charts";
import { formatBytes, formatValue } from "./chart-format";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";
import "./overview.css";
import "./database.css";

/*
 * Database monitoring:
 *  - PostgreSQL itself: size and active connections (monitor_db_stats), slowest statements by
 *    mean time (monitor_slow_queries, from pg_stat_statements since its last reset);
 *  - the Supabase Data API as the app sees it: one live check on every visit (recorded) plus the
 *    recorded history of those checks (monitor_series, kind "database").
 */

type SlowQuery = { identifier: string; calls: number; mean_ms: number };

/** Mean execution time of one statement: under 100 ms is fine, a second or more needs a look. */
function queryTone(ms: number): Tone {
  return ms >= 1000 ? "critical" : ms >= 300 ? "warning" : "good";
}
const queryToneLabel: Record<Tone, string> = { critical: "Rất chậm", serious: "Chậm", warning: "Cần theo dõi", good: "Ổn", neutral: "—" };
/** Data API round trip as seen from the server. */
function latencyTone(ms: number | null): Tone {
  return ms == null ? "neutral" : ms >= 1500 ? "critical" : ms >= 500 ? "warning" : "good";
}

export default async function DatabasePage({ hours, q }: { hours: number; q: string }) {
  await connection();
  const db = createAdminClient();
  const now = new Date().getTime();
  const timeout = Math.min(10000, Math.max(500, Number(process.env.MONITOR_HEALTH_TIMEOUT_MS) || 4000));

  const [stats, slow, live, history] = await Promise.all([
    db.rpc("monitor_db_stats").maybeSingle<{ bytes: number; active_connections: number }>(),
    db.rpc("monitor_slow_queries"),
    probeDataApi(timeout),
    loadSeries(hours),
  ]);

  // Recorded Data API checks in the period (optionally filtered by source).
  const rows = history.problem === undefined ? history.rows.filter((r) => r.kind === "database" && r.source.toLowerCase().includes(q.toLowerCase())) : [];
  const checks = rows.reduce((n, r) => n + Number(r.requests), 0);
  const failures = rows.reduce((n, r) => n + Number(r.failures), 0);
  const weighted = rows.reduce((n, r) => n + Number(r.mean_ms ?? 0) * Number(r.requests), 0);
  const average = checks ? weighted / checks : null;
  const worstP95 = rows.reduce<number | null>((max, r) => (r.p95_ms == null ? max : Math.max(max ?? 0, Number(r.p95_ms))), null);

  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const sum = buckets.map(() => 0), n = buckets.map(() => 0), p95 = buckets.map<number | null>(() => null);
  for (const row of rows) {
    const i = index.get(Math.floor(Date.parse(row.bucket) / step) * step);
    if (i === undefined || row.mean_ms == null) continue;
    sum[i] += Number(row.mean_ms) * Number(row.requests); n[i] += Number(row.requests);
    if (row.p95_ms != null) p95[i] = Math.max(p95[i] ?? 0, Number(row.p95_ms));
  }

  const filledBuckets = n.filter((count) => count > 0).length;
  const queries = Array.isArray(slow.data) ? (slow.data as SlowQuery[]).map((query) => ({ ...query, calls: Number(query.calls), mean_ms: Number(query.mean_ms) })) : null;
  const slowest = queries?.[0]?.mean_ms ?? 0;
  const verySlow = queries?.filter((query) => query.mean_ms >= 1000).length ?? 0;
  const liveTone = live.state === "Operational" ? latencyTone(live.duration) : live.state === "Unknown" ? "neutral" : "critical";

  const banner: { tone: Tone; title: string; detail: string } = live.state === "Major Outage"
    ? { tone: "critical", title: "Supabase Data API không phản hồi", detail: "Lần kiểm tra vừa rồi thất bại. Ứng dụng có thể không đọc/ghi được dữ liệu; kiểm tra trang trạng thái của Supabase." }
    : verySlow > 0 ? { tone: "serious", title: `${verySlow} truy vấn có thời gian trung bình từ 1 giây trở lên`, detail: "Xem bảng truy vấn chậm bên dưới: thường cần thêm chỉ mục (index) hoặc giới hạn dữ liệu trả về." }
      : liveTone === "warning" || liveTone === "critical" ? { tone: "serious", title: "Data API đang phản hồi chậm", detail: `Lần kiểm tra vừa rồi mất ${formatValue(live.duration, "ms")}.` }
        : { tone: "good", title: "Database hoạt động bình thường", detail: `Data API phản hồi trong ${formatValue(live.duration, "ms")}; chưa có truy vấn nào chậm từ 1 giây.` };

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Database" title="Database" description="Sức khỏe PostgreSQL, truy vấn chậm và độ trễ Supabase Data API. Giờ hiển thị theo giờ Việt Nam." />
      <MonitorFilters path="/admin/monitoring/database" hours={hours} q={q} search />
      <StatusBanner tone={banner.tone} title={banner.title}>{banner.detail}</StatusBanner>

      <section className="mon-tiles mon-tiles-5" aria-label="Chỉ số database">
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
        <article className="mon-tile">
          <span className="mon-tile-label">Data API · vừa đo</span>
          <strong className="mon-tile-value">{formatValue(live.duration, "ms")}</strong>
          <span className="mon-tile-caption"><Pill tone={liveTone}>{live.state === "Operational" ? (liveTone === "good" ? "Bình thường" : "Chậm") : live.state === "Unknown" ? "Không xác định" : "Gián đoạn"}</Pill></span>
        </article>
        <article className="mon-tile" data-empty={!checks || undefined}>
          <span className="mon-tile-label">Trung bình {rangeLabel(hours)}</span>
          <strong className="mon-tile-value">{formatValue(average, "ms")}</strong>
          <span className="mon-tile-caption">{checks ? `${checks.toLocaleString("vi-VN")} lần đo · P95 cao nhất ${formatValue(worstP95, "ms")}` : "chưa có lần đo trong khoảng này"}</span>
        </article>
        <article className="mon-tile">
          <span className="mon-tile-label">Truy vấn chậm nhất</span>
          <strong className="mon-tile-value">{queries?.length ? formatValue(slowest, "ms") : "—"}</strong>
          <span className="mon-tile-caption">{queries === null ? "chưa bật pg_stat_statements" : failures ? `${failures.toLocaleString("vi-VN")} lần đo Data API lỗi` : "thời gian trung bình mỗi lần gọi"}</span>
        </article>
      </section>

      {history.problem !== undefined && <p className="mon-footnote" role="alert">{history.problem}</p>}
      <div className="mon-grid">
        <div className="mon-wide">
          <TimeChart title="Độ trễ Supabase Data API" subtitle="Trung bình và P95 của các lần đo trong từng mốc" kind="line" format="ms"
            granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
            emptyText={q ? `Không có lần đo nào khớp nguồn “${q}”.` : "Chưa có lần đo nào trong khoảng thời gian này."}
            series={[
              { key: "mean", label: "Trung bình", color: "var(--mon-series-1)", values: sum.map((total, i) => (n[i] ? total / n[i] : null)) },
              { key: "p95", label: "P95", color: "var(--mon-series-2)", values: p95 },
            ]} />
        </div>
      </div>
      {filledBuckets > 0 && filledBuckets < 3 && <p className="mon-sparse" role="note">
        Mới có số liệu ở {filledBuckets} mốc trong {rangeLabel(hours)} nên biểu đồ chỉ hiện {filledBuckets === 1 ? "một điểm" : "vài điểm"}: Data API hiện chỉ được đo khi có người mở trang này.
        {hours > 1 && <> Xem <Link href={`/admin/monitoring/database?hours=${hours > 6 ? 6 : 1}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>{hours > 6 ? "6 giờ" : "1 giờ"}</Link> để thấy chi tiết theo từng 5 phút, hoặc đặt lịch đo định kỳ (bên dưới).</>}
      </p>}
      <p className="mon-footnote">Mỗi lần mở trang này đo Data API một lần ({monitorClock.format(new Date(now))}) và lưu vào lịch sử. Để có số liệu liên tục, đặt lịch gọi <code>/api/monitoring/collect</code> mỗi phút (xem <code>docs/system-monitoring.md</code>).</p>

      <section className="mon-panel mon-db-queries" aria-labelledby="mon-db-slow">
        <header>
          <h2 id="mon-db-slow">Truy vấn chậm nhất</h2>
          <span className="mon-db-hint">10 câu lệnh có thời gian trung bình cao nhất</span>
        </header>
        {queries === null ? <p className="mon-db-empty">Chưa có nguồn <code>pg_stat_statements</code>. Bật extension này trong Supabase (Database → Extensions) để xem truy vấn chậm.</p>
          : !queries.length ? <p className="mon-db-empty">Chưa có thống kê truy vấn nào.</p>
            : <div className="mon-table-scroll"><table className="mon-db-table">
              <thead><tr><th scope="col">#</th><th scope="col">Mã truy vấn</th><th scope="col">Trung bình</th><th scope="col" className="is-num">Lượt gọi</th><th scope="col" className="is-num">Tổng thời gian</th><th scope="col">Đánh giá</th></tr></thead>
              <tbody>{queries.map((query, i) => {
                const tone = queryTone(query.mean_ms);
                return <tr key={query.identifier}>
                  <td className="mon-db-rank">{i + 1}</td>
                  <td><code className="mon-db-id" title={query.identifier}>{query.identifier}</code></td>
                  <td><span className="mon-db-bar" data-tone={tone}><i style={{ width: `${Math.max(4, (query.mean_ms / Math.max(slowest, 1)) * 100)}%` }} /></span><b className="mon-db-ms">{formatValue(query.mean_ms, "ms")}</b></td>
                  <td className="is-num">{query.calls.toLocaleString("vi-VN")}</td>
                  <td className="is-num">{formatValue(query.calls * query.mean_ms, "ms")}</td>
                  <td><Pill tone={tone}>{queryToneLabel[tone]}</Pill></td>
                </tr>;
              })}</tbody>
            </table></div>}
        <p className="mon-footnote">Số liệu cộng dồn từ lần đặt lại <code>pg_stat_statements</code> gần nhất, không theo khoảng thời gian đã chọn. Xem nội dung câu lệnh trong Supabase SQL Editor: <code>select query from pg_stat_statements where queryid = &lt;mã truy vấn&gt;;</code></p>
      </section>
    </main>
  );
}
