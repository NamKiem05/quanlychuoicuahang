import { connection } from "next/server";
import { series as loadSeries } from "@/lib/monitoring/service";
import StatCard from "@/components/ui/stat-card";
import { TimeChart } from "./charts";
import { formatValue } from "./chart-format";
import { MonitorFrame, Panel, Pill, monitorClock, rangeLabel, timeAxis, type Tone } from "./monitor-ui";

/*
 * API monitoring: requests recorded by monitorRoute() (webhooks, auth callback, exports, …), per
 * time bucket and per route + method. Routes not wrapped by monitorRoute are not measured.
 */

const monitoredRoutes = ["/api/webhooks/sepay", "/api/webhooks/sepay-merchant-plan", "/api/webhooks/vnpay-merchant-plan", "/api/webhooks/ghn", "/auth/callback", "/api/order-confirmation", "/api/shipping/ghn-quote"];

type Endpoint = { method: string; source: string; requests: number; failures: number; serverErrors: number; weighted: number; p95: number | null; last: string };

function errorTone(rate: number | null): Tone {
  return rate == null ? "neutral" : rate >= 20 ? "critical" : rate >= 5 ? "warning" : "good";
}
function latencyTone(ms: number | null): Tone {
  return ms == null ? "neutral" : ms >= 2000 ? "critical" : ms >= 800 ? "warning" : "good";
}
const percent = (part: number, total: number) => (total ? (100 * part) / total : null);

export default async function ApiPage({ hours, q }: { hours: number; q: string }) {
  await connection();
  const now = new Date().getTime();
  const history = await loadSeries(hours);
  const needle = q.toLowerCase();
  const rows = history.problem === undefined ? history.rows.filter((r) => r.kind === "api" && r.source.toLowerCase().includes(needle)) : [];

  // Per time bucket: successes, client errors, server errors, latency.
  const { buckets, step, granularity } = timeAxis(hours, now);
  const index = new Map(buckets.map((t, i) => [t, i]));
  const slots = buckets.map(() => ({ ok: 0, client: 0, server: 0, weighted: 0, requests: 0, p95: null as number | null }));
  const endpoints = new Map<string, Endpoint>();
  for (const row of rows) {
    const requests = Number(row.requests), failures = Number(row.failures), serverErrors = Number(row.server_errors);
    const i = index.get(Math.floor(Date.parse(row.bucket) / step) * step);
    if (i !== undefined) {
      const slot = slots[i];
      slot.ok += Number(row.successes); slot.server += serverErrors; slot.client += failures - serverErrors;
      slot.requests += requests; slot.weighted += Number(row.mean_ms ?? 0) * requests;
      if (row.p95_ms != null) slot.p95 = Math.max(slot.p95 ?? 0, Number(row.p95_ms));
    }
    const key = `${row.method ?? ""} ${row.source}`;
    const item = endpoints.get(key) ?? { method: row.method ?? "—", source: row.source, requests: 0, failures: 0, serverErrors: 0, weighted: 0, p95: null, last: row.last_seen };
    item.requests += requests; item.failures += failures; item.serverErrors += serverErrors; item.weighted += Number(row.mean_ms ?? 0) * requests;
    if (row.p95_ms != null) item.p95 = Math.max(item.p95 ?? 0, Number(row.p95_ms));
    if (row.last_seen > item.last) item.last = row.last_seen;
    endpoints.set(key, item);
  }

  const total = slots.reduce((n, s) => n + s.requests, 0);
  const failures = slots.reduce((n, s) => n + s.client + s.server, 0);
  const serverErrors = slots.reduce((n, s) => n + s.server, 0);
  const average = total ? slots.reduce((n, s) => n + s.weighted, 0) / total : null;
  const worstP95 = slots.reduce<number | null>((max, s) => (s.p95 == null ? max : Math.max(max ?? 0, s.p95)), null);
  const errorRate = percent(failures, total);
  const ranked = [...endpoints.values()].sort((a, b) => b.requests - a.requests);
  const busiest = Math.max(1, ...ranked.map((e) => e.requests));

  const banner: { tone: Tone; title: string; detail: string } = history.problem !== undefined
    ? { tone: "neutral", title: "Chưa tải được lịch sử giám sát", detail: history.problem }
    : !total ? { tone: "neutral", title: q ? `Không có yêu cầu nào khớp “${q}”` : "Chưa có yêu cầu API nào được ghi nhận", detail: `Trong ${rangeLabel(hours)} qua. Chỉ các route được gắn giám sát mới được đo: webhook thanh toán và vận chuyển, đăng nhập, xuất file…` }
      : serverErrors ? { tone: "critical", title: `${serverErrors.toLocaleString("vi-VN")} lỗi máy chủ (5xx)`, detail: "Xem cột 5xx trong bảng theo route bên dưới và mục Lỗi hệ thống để biết chi tiết." }
        : errorTone(errorRate) !== "good" ? { tone: "serious", title: `Tỷ lệ lỗi ${formatValue(errorRate, "percent")}`, detail: "Phần lớn là lỗi phía gọi (4xx): sai chữ ký webhook, thiếu quyền hoặc dữ liệu không hợp lệ." }
          : latencyTone(worstP95) !== "good" ? { tone: "serious", title: "Một số yêu cầu phản hồi chậm", detail: `P95 cao nhất ${formatValue(worstP95, "ms")}.` }
            : { tone: "good", title: "API hoạt động bình thường", detail: `${total.toLocaleString("vi-VN")} yêu cầu, không có lỗi máy chủ.` };

  return (
    <MonitorFrame title="Yêu cầu API" description="Lưu lượng, tỷ lệ lỗi và độ trễ của từng route được gắn giám sát, theo giờ Việt Nam."
      path="/admin/monitoring/api" hours={hours} q={q} search banner={banner}>
      <section className="ui-stats" data-count="5" aria-label="Chỉ số API">
        <StatCard label="Tổng yêu cầu" value={total.toLocaleString("vi-VN")} note={`${ranked.length} route trong ${rangeLabel(hours)}`} />
        <StatCard label="Tỷ lệ lỗi" value={formatValue(errorRate, "percent")} note={total ? <Pill tone={errorTone(errorRate)}>{failures.toLocaleString("vi-VN")} lỗi 4xx/5xx</Pill> : "chưa có yêu cầu"} />
        <StatCard label="Lỗi máy chủ (5xx)" value={total ? serverErrors.toLocaleString("vi-VN") : "—"} note={total ? <Pill tone={serverErrors ? "critical" : "good"}>{serverErrors ? "Cần kiểm tra" : "Không có"}</Pill> : "chưa có yêu cầu"} />
        <StatCard label="Phản hồi trung bình" value={formatValue(average, "ms")} note="tính theo lượt gọi" />
        <StatCard label="P95 cao nhất" value={formatValue(worstP95, "ms")} note={total ? <Pill tone={latencyTone(worstP95)}>{latencyTone(worstP95) === "good" ? "Nhanh" : "Chậm"}</Pill> : "95% yêu cầu nhanh hơn mức này"} />
      </section>

      <div className="mon-grid">
        <TimeChart title="Lượng yêu cầu" subtitle="Theo kết quả trả về" kind="column" stacked format="count"
          granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
          emptyText="Chưa có yêu cầu nào trong khoảng thời gian này."
          series={[
            { key: "ok", label: "Thành công", color: "var(--mon-series-1)", values: slots.map((s) => s.ok) },
            { key: "client", label: "4xx", color: "var(--mon-warning)", values: slots.map((s) => s.client) },
            { key: "server", label: "5xx", color: "var(--mon-critical)", values: slots.map((s) => s.server) },
          ]} />
        <TimeChart title="Độ trễ" subtitle="Trung bình theo lượt gọi và P95 của route chậm nhất" kind="line" format="ms"
          granularity={granularity} buckets={buckets.map((t) => new Date(t).toISOString())}
          emptyText="Chưa có yêu cầu nào trong khoảng thời gian này."
          series={[
            { key: "mean", label: "Trung bình", color: "var(--mon-series-1)", values: slots.map((s) => (s.requests ? s.weighted / s.requests : null)) },
            { key: "p95", label: "P95", color: "var(--mon-series-2)", values: slots.map((s) => (s.requests ? s.p95 : null)) },
          ]} />
      </div>

      <Panel id="mon-api-endpoints" title="Theo route" aside={<span>Nhiều yêu cầu nhất trước, trong {rangeLabel(hours)}</span>}>
        {ranked.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Route</th><th scope="col">Phương thức</th><th scope="col" className="ui-num">Yêu cầu</th><th scope="col" className="ui-num">Tỷ lệ lỗi</th><th scope="col" className="ui-num">5xx</th><th scope="col" className="ui-num">Trung bình</th><th scope="col" className="ui-num">P95</th><th scope="col">Gần nhất</th></tr></thead>
          <tbody>{ranked.slice(0, 50).map((e) => {
            const rate = percent(e.failures, e.requests);
            const mean = e.requests ? e.weighted / e.requests : null;
            return <tr key={`${e.method} ${e.source}`}>
              <td className="mon-source"><code>{e.source}</code></td>
              <td>{e.method}</td>
              <td className="ui-num"><span className="mon-share"><span className="ui-bar" aria-hidden="true"><i style={{ width: `${Math.max(4, (e.requests / busiest) * 100)}%` }} /></span><b>{e.requests.toLocaleString("vi-VN")}</b></span></td>
              <td className="ui-num"><Pill tone={errorTone(rate)}>{formatValue(rate, "percent")}</Pill></td>
              <td className="ui-num">{e.serverErrors ? <span className="mon-bad">{e.serverErrors.toLocaleString("vi-VN")}</span> : "0"}</td>
              <td className="ui-num">{formatValue(mean, "ms")}</td>
              <td className="ui-num">{formatValue(e.p95, "ms")}</td>
              <td className="al-nowrap">{monitorClock.format(new Date(e.last))}</td>
            </tr>;
          })}</tbody>
        </table></div> : <>
          <p className="ui-empty">Chưa có yêu cầu nào được ghi nhận trong khoảng thời gian này. Các route đang được giám sát:</p>
          <ul className="mon-routes">{monitoredRoutes.map((route) => <li key={route}><code>{route}</code></li>)}</ul>
          <p className="ui-note">Dữ liệu xuất hiện khi các route này nhận yêu cầu, ví dụ khi có webhook thanh toán hoặc người dùng đăng nhập bằng liên kết email.</p>
        </>}
      </Panel>
    </MonitorFrame>
  );
}
