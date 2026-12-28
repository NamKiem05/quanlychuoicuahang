import Link from "next/link";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import StatCard from "@/components/ui/stat-card";
import { TimeChart } from "./charts";
import { formatValue, type Granularity } from "./chart-format";
import { MonitorFrame, MonitorPager, Panel, Pill, ago, rangeLabel, type Tone } from "./monitor-ui";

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
export const runStates: Record<string, { label: string; tone: Tone }> = {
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
    ? { tone: "neutral", title: "Chưa có pg_cron trong môi trường này", detail: "Bật extension pg_cron trong Supabase (Database, mục Extensions) để chạy và theo dõi tác vụ nền." }
    : totalFailed ? { tone: "critical", title: `${totalFailed.toLocaleString("vi-VN")} lần chạy thất bại trong ${rangeLabel(hours)}`, detail: failing.length ? `Tác vụ lỗi: ${failing.map((job) => job.jobname ?? `#${job.jobid}`).join(", ")}. Xem thông báo lỗi ở bảng tác vụ bên dưới.` : "Xem các lần chạy có trạng thái Thất bại bên dưới." }
      : totalRuns ? { tone: "good", title: "Tác vụ nền chạy ổn định", detail: `${totalRuns.toLocaleString("vi-VN")} lần chạy trong ${rangeLabel(hours)}, không có lần nào thất bại.` }
        : { tone: "neutral", title: "Chưa có lần chạy nào", detail: `Không có tác vụ nào chạy trong ${rangeLabel(hours)}.` };
  const more = (runs?.length ?? 0) > pageSize;
  const href = (p: number) => `/admin/monitoring/jobs?${new URLSearchParams({ hours: String(hours), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <MonitorFrame title="Tác vụ nền" description="Tác vụ chạy theo lịch trong PostgreSQL (pg_cron): lịch chạy, kết quả và thời gian, theo giờ Việt Nam."
      path="/admin/monitoring/jobs" hours={hours} banner={banner}>
      <section className="ui-stats" data-count="5" aria-label="Chỉ số tác vụ nền">
        <StatCard label="Tác vụ đang bật" value={summary ? `${activeJobs}/${jobs.length}` : "—"} note={summary ? "theo lịch pg_cron" : "cần migration 202612040003"} />
        <StatCard label="Lần chạy" value={totalRuns.toLocaleString("vi-VN")} note={`trong ${rangeLabel(hours)}`} />
        <StatCard label="Thất bại" value={totalFailed.toLocaleString("vi-VN")} tone={totalFailed ? "danger" : undefined} note={totalFailed ? "cần kiểm tra" : "không có lần nào"} />
        <StatCard label="Tỷ lệ thành công" value={successRate == null ? "—" : `${successRate.toLocaleString("vi-VN", { maximumFractionDigits: successRate >= 99.95 ? 0 : 2 })}%`} note="trên tổng số lần chạy" />
        <StatCard label="Thời gian trung bình" value={formatValue(average, "ms")} note="mỗi lần chạy" />
      </section>

      <TimeChart title="Lần chạy theo thời gian" subtitle={seriesResult.error ? "Không đọc được lịch sử pg_cron." : "Số lần chạy theo kết quả"} kind="column" stacked format="count"
        granularity={granularity} buckets={axis.map((t) => new Date(t).toISOString())}
        emptyText="Chưa có lần chạy nào trong khoảng thời gian này."
        series={[
          { key: "done", label: "Thành công", color: "var(--mon-series-1)", values: done },
          { key: "failed", label: "Thất bại", color: "var(--mon-critical)", values: failed },
        ]} />

      {summary && <Panel id="mon-job-list" title="Các tác vụ theo lịch">
        {jobs.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Tác vụ</th><th scope="col">Lịch chạy</th><th scope="col" className="ui-num">Lần chạy</th><th scope="col" className="ui-num">Thất bại</th><th scope="col" className="ui-num">Trung bình</th><th scope="col" className="ui-num">Lâu nhất</th><th scope="col">Lần gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{jobs.map((job) => {
            const last = runStates[job.last_status ?? ""];
            const schedule = describeSchedule(job.schedule);
            return <tr key={job.jobid}>
              <td className="mon-source"><b>{(job.jobname && purposes[job.jobname]) ?? job.jobname ?? `Tác vụ #${job.jobid}`}</b><small>{job.jobname ?? `pg_cron #${job.jobid}`}</small>
                {job.last_error && <small className="mon-error" title={job.last_error}>{job.last_error}</small>}</td>
              <td>{schedule}{schedule !== job.schedule && <small><code>{job.schedule}</code></small>}</td>
              <td className="ui-num">{Number(job.runs).toLocaleString("vi-VN")}</td>
              <td className="ui-num">{Number(job.failed) ? <span className="mon-bad">{Number(job.failed).toLocaleString("vi-VN")}</span> : "0"}</td>
              <td className="ui-num">{formatValue(job.avg_ms, "ms")}</td>
              <td className="ui-num">{formatValue(job.max_ms, "ms")}</td>
              <td>{job.last_start ? ago(job.last_start, now) : "Chưa chạy"}{last && <small>{last.label}</small>}</td>
              <td><Pill tone={job.active ? "good" : "neutral"}>{job.active ? "Đang bật" : "Tạm dừng"}</Pill></td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="ui-empty">Chưa có tác vụ nào được đặt lịch.</p>}
      </Panel>}

      <Panel id="mon-job-runs" title="Các lần chạy" aside={<span>Trong {rangeLabel(hours)}, mới nhất trước</span>}>
        {runs === null ? <p className="ui-empty">Chưa có nguồn lịch sử pg_cron trong môi trường này.</p>
          : runs.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Lần chạy</th><th scope="col">Tác vụ</th><th scope="col">Bắt đầu</th><th scope="col" className="ui-num">Thời gian</th><th scope="col">Kết quả</th></tr></thead>
            <tbody>{runs.slice(0, pageSize).map((run) => {
              const state = runStates[run.status] ?? { label: run.status, tone: "neutral" as Tone };
              return <tr key={run.runid}>
                <td><Link href={`/admin/monitoring/jobs/${run.runid}`}>#{run.runid}</Link></td>
                <td>{nameOf(run.jobid)}</td>
                <td className="al-nowrap">{fullTime.format(new Date(run.start_time))}</td>
                <td className="ui-num">{run.end_time ? formatValue(run.duration_ms, "ms") : "Đang chạy"}</td>
                <td><Pill tone={state.tone}>{state.label}</Pill></td>
              </tr>;
            })}</tbody>
          </table></div> : <p className="ui-empty">Chưa có lần chạy nào trong khoảng thời gian này.</p>}
        <MonitorPager label="Phân trang lần chạy" page={page} more={more} href={href} />
      </Panel>
    </MonitorFrame>
  );
}
