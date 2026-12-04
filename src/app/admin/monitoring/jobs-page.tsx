import Link from "next/link";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { TimeChart } from "./charts";
import { formatValue, type Granularity } from "./chart-format";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock, rangeLabel, type Tone } from "./monitor-ui";
import "./overview.css";
import "./database.css";
import "./services.css";
import "./jobs.css";

/*
 * Background jobs (pg_cron): one card per scheduled job (monitor_job_summary, 202612040003; the
 * page falls back to bare job ids before that migration), runs over time (monitor_job_series) and
 * the latest runs (monitor_jobs).
 */

type Summary = { jobid: number; jobname: string | null; schedule: string; active: boolean; runs: number; failed: number; avg_ms: number | null; max_ms: number | null; last_start: string | null; last_status: string | null; last_error: string | null };
type Run = { jobid: number; runid: number; status: string; start_time: string; end_time: string | null; duration_ms: number | null };

/** What the GrowDesk jobs do, by pg_cron job name. */
const purposes: Record<string, string> = {
  "growdesk-monitor-alerts": "Đánh giá quy tắc cảnh báo và mở sự cố",
  "growdesk-monitor-retention": "Dọn dữ liệu giám sát cũ",
  "growdesk-plan-expiry-reminders": "Nhắc chủ quán gia hạn gói dịch vụ",
};
const runStates: Record<string, { label: string; tone: Tone }> = {
  succeeded: { label: "Thành công", tone: "good" }, failed: { label: "Thất bại", tone: "critical" },
  running: { label: "Đang chạy", tone: "warning" }, starting: { label: "Đang khởi động", tone: "warning" },
};
const pageSize = 25;
const fullTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit" });

/** Common pg_cron schedules in words; times are UTC in pg_cron, shown in Vietnam time (UTC+7). */
function describeSchedule(schedule: string) {
  const seconds = /^(\d+) seconds?$/.exec(schedule.trim());
  if (seconds) return `Mỗi ${seconds[1]} giây`;
  const parts = schedule.trim().split(/\s+/);
  if (parts.length !== 5) return schedule;
  const [minute, hour, day, month, weekday] = parts;
  if (day !== "*" || month !== "*" || weekday !== "*") return schedule;
  if (minute === "*" && hour === "*") return "Mỗi phút";
  const everyMinutes = /^\*\/(\d+)$/.exec(minute);
  if (everyMinutes && hour === "*") return `Mỗi ${everyMinutes[1]} phút`;
  if (/^\d+$/.test(minute) && hour === "*") return `Mỗi giờ, phút ${minute}`;
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) return `Hằng ngày lúc ${String((Number(hour) + 7) % 24).padStart(2, "0")}:${minute.padStart(2, "0")}`;
  return schedule;
}

function ago(value: string | null, now: number) {
  if (!value) return "Chưa chạy";
  const minutes = Math.floor((now - Date.parse(value)) / 60000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`;
  return `${Math.floor(minutes / 1440)} ngày trước`;
}

export default async function JobsPage({ hours, page }: { hours: number; page: number }) {
  await connection();
  const db = createAdminClient();
  const now = new Date().getTime();
  const since = new Date(now - hours * 3_600_000).toISOString();
  const start = (page - 1) * pageSize;

  const [summaryResult, seriesResult, runsResult] = await Promise.all([
    db.rpc("monitor_job_summary", { since_time: since }),
    db.rpc("monitor_job_series", { since_time: since }),
    db.rpc("monitor_jobs", { since_time: since, page_offset: start }),
  ]);
  if (runsResult.error) throw Error("Không đọc được lịch sử pg_cron");
  const runs = runsResult.data as Run[] | null;
  const summary = summaryResult.error ? null : (summaryResult.data as Summary[] | null);
  const names = new Map((summary ?? []).map((job) => [job.jobid, job.jobname ?? `Tác vụ #${job.jobid}`]));
  const nameOf = (jobid: number) => names.get(jobid) ?? `Tác vụ #${jobid}`;

  // Runs per hour (per day beyond 24 h), as on the overview.
  const rows = (seriesResult.data ?? []) as { bucket: string; total: number; failed: number; completed: number }[];
  const step = hours <= 24 ? 3_600_000 : 86_400_000;
  const granularity: Granularity = hours <= 24 ? "hour" : "day";
  const axis: number[] = [];
  for (let t = Math.floor((now - hours * 3_600_000) / step) * step; t <= now; t += step) axis.push(t);
  const slot = new Map(axis.map((t, i) => [t, i]));
  const done = axis.map(() => 0), failed = axis.map(() => 0);
  for (const row of rows) {
    const i = slot.get(Math.floor(Date.parse(row.bucket) / step) * step);
    if (i === undefined) continue;
    done[i] += Number(row.completed); failed[i] += Number(row.failed);
  }
  const totalRuns = rows.reduce((n, r) => n + Number(r.total), 0);
  const totalFailed = rows.reduce((n, r) => n + Number(r.failed), 0);
  const successRate = totalRuns ? (100 * (totalRuns - totalFailed)) / totalRuns : null;
  const jobs = summary ?? [];
  const activeJobs = jobs.filter((job) => job.active).length;
  const weighted = jobs.reduce((n, job) => n + Number(job.avg_ms ?? 0) * Number(job.runs), 0);
  const average = totalRuns && summary ? weighted / Math.max(1, jobs.reduce((n, job) => n + Number(job.runs), 0)) : null;
  const failing = jobs.filter((job) => Number(job.failed) > 0);

  const banner: { tone: Tone; title: string; detail: string } = runs === null
    ? { tone: "neutral", title: "Chưa có pg_cron trong môi trường này", detail: "Bật extension pg_cron trong Supabase (Database → Extensions) để chạy và theo dõi tác vụ nền." }
    : totalFailed ? { tone: "critical", title: `${totalFailed.toLocaleString("vi-VN")} lần chạy thất bại trong ${rangeLabel(hours)}`, detail: failing.length ? `Tác vụ lỗi: ${failing.map((job) => job.jobname ?? `#${job.jobid}`).join(", ")}. Xem thông báo lỗi ở thẻ tác vụ bên dưới.` : "Xem các lần chạy có trạng thái Thất bại bên dưới." }
      : totalRuns ? { tone: "good", title: "Tác vụ nền chạy ổn định", detail: `${totalRuns.toLocaleString("vi-VN")} lần chạy trong ${rangeLabel(hours)}, không có lần nào thất bại.` }
        : { tone: "neutral", title: "Chưa có lần chạy nào", detail: `Không có tác vụ nào chạy trong ${rangeLabel(hours)}.` };
  const more = (runs?.length ?? 0) > pageSize;
  const href = (p: number) => `/admin/monitoring/jobs?${new URLSearchParams({ hours: String(hours), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Background Jobs" title="Background Jobs" description="Tác vụ chạy theo lịch trong PostgreSQL (pg_cron): lịch chạy, kết quả và thời gian từng lần chạy. Giờ hiển thị theo giờ Việt Nam." />
      <MonitorFilters path="/admin/monitoring/jobs" hours={hours} />
      <StatusBanner tone={banner.tone} title={banner.title}>{banner.detail}</StatusBanner>

      <section className="mon-tiles mon-tiles-5" aria-label="Chỉ số tác vụ nền">
        <article className="mon-tile"><span className="mon-tile-label">Tác vụ đang bật</span><strong className="mon-tile-value">{summary ? `${activeJobs}/${jobs.length}` : "—"}</strong><span className="mon-tile-caption">{summary ? "theo lịch pg_cron" : "cần migration 202612040003"}</span></article>
        <article className="mon-tile"><span className="mon-tile-label">Lần chạy</span><strong className="mon-tile-value">{totalRuns.toLocaleString("vi-VN")}</strong><span className="mon-tile-caption">{rangeLabel(hours)}</span></article>
        <article className="mon-tile"><span className="mon-tile-label">Thất bại</span><strong className="mon-tile-value">{totalFailed.toLocaleString("vi-VN")}</strong><span className="mon-tile-caption"><Pill tone={totalFailed ? "critical" : "good"}>{totalFailed ? "Cần kiểm tra" : "Không có"}</Pill></span></article>
        <article className="mon-tile"><span className="mon-tile-label">Tỷ lệ thành công</span><strong className="mon-tile-value">{successRate == null ? "—" : `${successRate.toLocaleString("vi-VN", { maximumFractionDigits: successRate >= 99.95 ? 0 : 2 })}%`}</strong><span className="mon-tile-caption">trên tổng số lần chạy</span></article>
        <article className="mon-tile"><span className="mon-tile-label">Thời gian chạy TB</span><strong className="mon-tile-value">{formatValue(average, "ms")}</strong><span className="mon-tile-caption">mỗi lần chạy</span></article>
      </section>

      <div className="mon-grid">
        <div className="mon-wide">
          <TimeChart title="Lần chạy theo thời gian" subtitle={seriesResult.error ? "Không đọc được lịch sử pg_cron." : "Số lần chạy theo kết quả"} kind="column" stacked format="count"
            granularity={granularity} buckets={axis.map((t) => new Date(t).toISOString())}
            emptyText="Chưa có lần chạy nào trong khoảng thời gian này."
            series={[
              { key: "done", label: "Thành công", color: "var(--mon-series-3)", values: done },
              { key: "failed", label: "Thất bại", color: "var(--mon-critical)", values: failed },
            ]} />
        </div>
      </div>

      {summary && <>
        <h2 className="mon-section-title">Tác vụ</h2>
        <section className="mon-svc-grid mon-job-grid" aria-label="Các tác vụ theo lịch">
          {jobs.map((job) => {
            const last = runStates[job.last_status ?? ""];
            const tone: Tone = !job.active ? "neutral" : Number(job.failed) ? "critical" : "good";
            return <article key={job.jobid} className="mon-svc" data-tone={tone} data-off={!job.active || undefined}>
              <header>
                <div><b>{job.jobname ?? `Tác vụ #${job.jobid}`}</b><small>{(job.jobname && purposes[job.jobname]) ?? `pg_cron #${job.jobid}`}</small></div>
                <Pill tone={job.active ? "good" : "neutral"}>{job.active ? "Đang bật" : "Tạm dừng"}</Pill>
              </header>
              <p className="mon-job-schedule"><span aria-hidden="true">◷</span>{describeSchedule(job.schedule)}<code>{job.schedule}</code></p>
              <dl>
                <div><dt>Lần chạy</dt><dd>{Number(job.runs).toLocaleString("vi-VN")}</dd></div>
                <div><dt>Thất bại</dt><dd className={Number(job.failed) ? "is-bad" : undefined}>{Number(job.failed).toLocaleString("vi-VN")}</dd></div>
                <div><dt>TB / lâu nhất</dt><dd>{formatValue(job.avg_ms, "ms")}<small> / {formatValue(job.max_ms, "ms")}</small></dd></div>
              </dl>
              <p className="mon-job-last">Gần nhất: {ago(job.last_start, now)}{last && <> · <Pill tone={last.tone}>{last.label}</Pill></>}</p>
              {job.last_error && <p className="mon-job-error" title={job.last_error}>{job.last_error}</p>}
            </article>;
          })}
        </section>
      </>}

      <section className="mon-panel mon-db-queries" aria-labelledby="mon-job-runs">
        <header><h2 id="mon-job-runs">Các lần chạy gần nhất</h2><span className="mon-db-hint">{rangeLabel(hours)} · mới nhất trước</span></header>
        {runs === null ? <p className="mon-db-empty">Chưa có nguồn lịch sử pg_cron trong môi trường này.</p>
          : runs.length ? <div className="mon-table-scroll"><table className="mon-db-table">
            <thead><tr><th scope="col">Tác vụ</th><th scope="col">Lần chạy</th><th scope="col">Kết quả</th><th scope="col">Bắt đầu</th><th scope="col" className="is-num">Thời gian</th></tr></thead>
            <tbody>{runs.slice(0, pageSize).map((run) => {
              const state = runStates[run.status] ?? { label: run.status, tone: "neutral" as Tone };
              return <tr key={run.runid} className={run.status === "failed" ? "is-failed" : undefined}>
                <td><b>{nameOf(run.jobid)}</b></td>
                <td><Link className="mon-job-run" href={`/admin/monitoring/jobs/${run.runid}`}>#{run.runid}</Link></td>
                <td><Pill tone={state.tone}>{state.label}</Pill></td>
                <td className="mon-api-time" title={fullTime.format(new Date(run.start_time))}>{monitorClock.format(new Date(run.start_time))}</td>
                <td className="is-num">{run.end_time ? formatValue(run.duration_ms, "ms") : "Đang chạy"}</td>
              </tr>;
            })}</tbody>
          </table></div> : <p className="mon-db-empty">Chưa có lần chạy nào trong khoảng thời gian này.</p>}
        {(page > 1 || more) && <nav className="mon-svc-pages" aria-label="Phân trang lần chạy">
          <span>Trang {page}</span>
          <div>{page > 1 && <Link href={href(page - 1)}>← Mới hơn</Link>}{more && <Link href={href(page + 1)}>Cũ hơn →</Link>}</div>
        </nav>}
      </section>
    </main>
  );
}
