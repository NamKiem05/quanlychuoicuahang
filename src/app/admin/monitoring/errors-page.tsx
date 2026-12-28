import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { series as loadSeries } from "@/lib/monitoring/service";
import { TimeChart } from "./charts";
import { MonitorFrame, MonitorPager, Panel, Pill, ago, monitorClock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";
import { triageError } from "./actions";

/*
 * Error monitoring: error groups (monitor_errors, one per source + kind + HTTP status) seen in the
 * period, filtered by triage status, plus failed requests over time (monitor_series).
 */

export const errorStatuses: Record<string, { label: string; tone: Tone }> = {
  new: { label: "Mới", tone: "critical" },
  investigating: { label: "Đang điều tra", tone: "warning" },
  resolved: { label: "Đã xử lý", tone: "good" },
  ignored: { label: "Bỏ qua", tone: "neutral" },
};
export const errorKinds: Record<string, string> = { api: "API", application: "Trang", database: "Cơ sở dữ liệu", service: "Dịch vụ" };
const httpTone = (status: number): Tone => (status >= 500 ? "critical" : "warning");
const pageSize = 25;

export default async function ErrorsPage({ hours, q, page, status }: { hours: number; q: string; page: number; status: string }) {
  await connection();
  const client = await createClient();
  const db = createAdminClient();
  const now = new Date().getTime();
  const since = new Date(now - hours * 3_600_000).toISOString();
  const filter = Object.hasOwn(errorStatuses, status) ? status : "";
  const start = (page - 1) * pageSize;

  const scoped = (columns: string, options?: { count: "exact"; head: true }) => {
    let query = db.from("monitor_errors").select(columns, options).gte("last_seen", since);
    if (q) query = query.ilike("source", `%${q.replace(/[%_\\]/g, "\\$&")}%`);
    return query;
  };
  let list = scoped("id, last_seen, first_seen, source, kind, http_status, occurrences, status");
  if (filter) list = list.eq("status", filter);
  const [admin, groups, history, ...counts] = await Promise.all([
    client.rpc("is_platform_admin"),
    list.order("last_seen", { ascending: false }).order("id").range(start, start + pageSize),
    loadSeries(hours),
    scoped("id", { count: "exact", head: true }),
    ...Object.keys(errorStatuses).map((key) => scoped("id", { count: "exact", head: true }).eq("status", key)),
    scoped("id", { count: "exact", head: true }).gte("http_status", 500).in("status", ["new", "investigating"]),
  ]);
  if (groups.error) throw Error("Không đọc được danh sách lỗi");
  const canManage = admin.data === true;
  const rows = (groups.data ?? []) as unknown as { id: string; last_seen: string; first_seen: string; source: string; kind: string; http_status: number; occurrences: number; status: string }[];
  const more = rows.length > pageSize;
  const count = (i: number) => (counts[i] && !counts[i].error ? counts[i].count ?? 0 : null);
  const total = count(0), fresh = count(1), openServer = count(5);

  // Failed requests per bucket (API routes and page renders).
  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const client4xx = buckets.map(() => 0), server5xx = buckets.map(() => 0);
  for (const row of history.problem === undefined ? history.rows : []) {
    if ((row.kind !== "api" && row.kind !== "application") || !row.source.toLowerCase().includes(q.toLowerCase())) continue;
    const i = index.get(Math.floor(Date.parse(row.bucket) / step) * step);
    if (i === undefined) continue;
    server5xx[i] += Number(row.server_errors); client4xx[i] += Number(row.failures) - Number(row.server_errors);
  }

  const banner: { tone: Tone; title: string; detail: string } = openServer
    ? { tone: "critical", title: `${openServer} nhóm lỗi máy chủ (5xx) chưa xử lý`, detail: "Lỗi 5xx là lỗi phía GrowDesk: mở từng nhóm để xem mẫu gần nhất và stack trace." }
    : fresh ? { tone: "serious", title: `${fresh} nhóm lỗi mới cần xem`, detail: "Đánh dấu Đang điều tra, Đã xử lý hoặc Bỏ qua để theo dõi tiến độ." }
      : total ? { tone: "good", title: "Không có lỗi mới cần xử lý", detail: `${total} nhóm lỗi trong ${rangeLabel(hours)} đều đã được xem.` }
        : { tone: "good", title: "Không có lỗi nào", detail: `Không ghi nhận lỗi trong ${rangeLabel(hours)}${q ? ` khớp “${q}”` : ""}.` };
  const href = (next: { status?: string; page?: number }) => `/admin/monitoring/errors?${new URLSearchParams({ hours: String(hours), ...(q ? { q } : {}), ...(next.status ? { status: next.status } : {}), ...(next.page && next.page > 1 ? { page: String(next.page) } : {}) })}`;

  return (
    <MonitorFrame title="Lỗi hệ thống" description="Lỗi được nhóm theo nguồn, loại và mã HTTP. Mở một nhóm để xem mẫu, stack trace và lịch sử xử lý."
      path="/admin/monitoring/errors" hours={hours} q={q} search banner={banner}>
      <TimeChart title="Lỗi theo thời gian" subtitle="Số phản hồi lỗi của route API và trang, theo từng mốc" kind="column" stacked format="count"
        granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
        emptyText="Không có phản hồi lỗi nào trong khoảng thời gian này."
        series={[
          { key: "4xx", label: "Lỗi phía gọi (4xx)", color: "var(--mon-warning)", values: client4xx },
          { key: "5xx", label: "Lỗi máy chủ (5xx)", color: "var(--mon-critical)", values: server5xx },
        ]} />

      <Panel id="mon-err-list" title="Nhóm lỗi" aside={<span>Gặp trong {rangeLabel(hours)}, gần nhất trước</span>}>
        <nav className="ui-segmented" aria-label="Lọc theo trạng thái xử lý">
          <Link href={href({})} aria-current={!filter ? "true" : undefined}>Tất cả <span className="ui-count">{total ?? "—"}</span></Link>
          {Object.entries(errorStatuses).map(([key, s], i) => <Link key={key} href={href({ status: key })} aria-current={filter === key ? "true" : undefined}>{s.label} <span className="ui-count">{count(i + 1) ?? "—"}</span></Link>)}
        </nav>
        {rows.length ? <div className="ui-table-wrap al-wrap mon-after"><table className="ui-table">
          <thead><tr><th scope="col">Nguồn</th><th scope="col">Mã HTTP</th><th scope="col">Loại</th><th scope="col" className="ui-num">Số lần</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th>{canManage && <th scope="col"><span className="sr-only">Thao tác</span></th>}</tr></thead>
          <tbody>{rows.slice(0, pageSize).map((r) => {
            const s = errorStatuses[r.status] ?? { label: r.status, tone: "neutral" as Tone };
            return <tr key={r.id}>
              <td className="mon-source"><Link href={`/admin/monitoring/errors/${r.id}`}><code>{r.source}</code></Link><small>Lần đầu {monitorClock.format(new Date(r.first_seen))}</small></td>
              <td><Pill tone={httpTone(r.http_status)}>{r.http_status}</Pill></td>
              <td>{errorKinds[r.kind] ?? r.kind}</td>
              <td className="ui-num">{Number(r.occurrences).toLocaleString("vi-VN")}</td>
              <td className="al-nowrap" title={monitorClock.format(new Date(r.last_seen))}>{ago(r.last_seen, now)}</td>
              <td><Pill tone={s.tone}>{s.label}</Pill></td>
              {canManage && <td className="al-end">{r.status !== "resolved" && <form action={triageError}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="status" value="resolved" />
                <input type="hidden" name="note" value="Đánh dấu nhanh từ danh sách" />
                <button type="submit" className="ui-btn ui-btn-sm" aria-label={`Đánh dấu đã xử lý ${r.source}`}>Đã xử lý</button>
              </form>}</td>}
            </tr>;
          })}</tbody>
        </table></div> : <p className="ui-empty mon-after">{filter ? `Không có nhóm lỗi “${errorStatuses[filter].label}” trong ${rangeLabel(hours)}.` : `Không có lỗi nào trong ${rangeLabel(hours)}.`}</p>}
        <MonitorPager label="Phân trang lỗi" page={page} more={more} href={(p) => href({ status: filter, page: p })} />
      </Panel>
    </MonitorFrame>
  );
}
