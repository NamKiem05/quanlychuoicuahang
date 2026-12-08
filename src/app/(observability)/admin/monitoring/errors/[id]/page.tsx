import { notFound } from "next/navigation";
import Link from "next/link";
import { monitoringReader } from "@/lib/monitoring/authorize";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { triageError } from "@/app/admin/monitoring/actions";
import { errorKinds, errorStatuses } from "@/app/admin/monitoring/errors-page";
import { Pill, StatusBanner, type Tone } from "@/app/admin/monitoring/monitor-ui";
import "@/app/admin/monitoring/overview.css";
import "@/app/admin/monitoring/errors.css";
import "@/app/admin/monitoring/error-detail.css";

/*
 * One error group (monitor_errors: source + kind + HTTP status): what the code means, when it was seen,
 * the latest samples, the filtered stack trace and the triage history. Platform admins can change the
 * status with a note (monitor_triage); readers with a monitoring grant only see.
 */

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const at = (value: string) => clock.format(new Date(value));
const environments: Record<string, string> = { production: "Production", preview: "Preview", development: "Máy phát triển" };

/** What an HTTP status means for GrowDesk, in plain words. */
const httpMeanings: Record<number, string> = {
  400: "Dữ liệu gửi lên không hợp lệ: hệ thống từ chối đúng, thường do biểu mẫu thiếu hoặc sai thông tin.",
  401: "Thiếu hoặc sai thông tin xác thực (đăng nhập, khóa webhook): yêu cầu bị chặn trước khi chạm dữ liệu.",
  403: "Không có quyền thực hiện thao tác này.",
  404: "Không tìm thấy dữ liệu hoặc đường dẫn được yêu cầu.",
  409: "Xung đột dữ liệu, ví dụ thao tác đã được xử lý trước đó.",
  429: "Gửi quá nhiều yêu cầu trong thời gian ngắn nên bị giới hạn tần suất.",
  500: "Lỗi phía GrowDesk khi xử lý yêu cầu: cần xem stack trace.",
  502: "Dịch vụ phía sau (email, cổng thanh toán, vận chuyển…) trả lời lỗi.",
  503: "Dịch vụ không trả lời được: với kiểm tra Supabase, thường là quá thời gian chờ hoặc dịch vụ tạm gián đoạn.",
  504: "Quá thời gian chờ dịch vụ phía sau.",
};
const meaning = (status: number) => httpMeanings[status] ?? (status >= 500 ? "Lỗi phía máy chủ." : "Yêu cầu bị từ chối phía client.");

type ErrorGroup = { id: string; source: string; kind: string; http_status: number; occurrences: number; status: string; first_seen: string; last_seen: string };
type Sample = { id: string; environment: string | null; created_at: string; trace_id: string | null; duration_ms: number | null };
type HistoryEvent = { id: string; status: string; note: string | null; actor: string | null; created_at: string };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const client = await createClient();
  await monitoringReader(client);
  const { data: admin } = await client.rpc("is_platform_admin");
  const canManage = admin === true;
  const { id } = await params;
  if (!uuid.test(id)) notFound();

  const db = createAdminClient();
  const [issue, history] = await Promise.all([
    db.from("monitor_errors").select("*").eq("id", id).maybeSingle<ErrorGroup>(),
    db.from("monitor_error_events").select("id, status, note, actor, created_at").eq("error_id", id).order("created_at", { ascending: false }).limit(100),
  ]);
  if (issue.error || history.error) throw Error("Không thể đọc lịch sử");
  if (!issue.data) notFound();
  const r = issue.data;
  const events = (history.data ?? []) as HistoryEvent[];

  const sameGroup = () => db.from("monitor_samples").select("id, environment, created_at, trace_id, duration_ms").eq("source", r.source).eq("kind", r.kind).eq("status", r.http_status);
  const actorIds = [...new Set(events.map((e) => e.actor).filter((a): a is string => Boolean(a)))];
  const [samples, stack, users] = await Promise.all([
    sameGroup().order("created_at", { ascending: false }).limit(10),
    canManage ? db.from("monitor_samples").select("stack_frames").eq("source", r.source).eq("kind", r.kind).eq("status", r.http_status).not("stack_frames", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle<{ stack_frames: string[] | null }>() : null,
    actorIds.length ? db.auth.admin.listUsers({ page: 1, perPage: 1000 }) : null,
  ]);
  const actorName = (actorId: string | null) => {
    if (!actorId) return "Hệ thống";
    const user = users?.data?.users.find((u) => u.id === actorId);
    return (user?.user_metadata?.display_name as string | undefined) || user?.email || `Tài khoản ${actorId.slice(0, 8)}`;
  };

  const status = errorStatuses[r.status] ?? { label: r.status, tone: "neutral" as Tone };
  const server = r.http_status >= 500;
  const open = r.status === "new" || r.status === "investigating";
  const banner: { tone: Tone; title: string } = !open
    ? { tone: "good", title: `Nhóm lỗi này đã được đánh dấu “${status.label}”` }
    : server ? { tone: "critical", title: "Lỗi máy chủ (5xx) chưa xử lý" } : { tone: "warning", title: "Yêu cầu bị từ chối (4xx) chưa được xem" };
  const rows = (samples.data ?? []) as Sample[];

  return (
    <main className="admin-content mon-ov mon-errd">
      <nav className="mon-crumbs" aria-label="Đường dẫn">
        <Link href="/admin">Quản trị</Link><span aria-hidden="true">/</span>
        <Link href="/admin/monitoring">Giám sát hệ thống</Link><span aria-hidden="true">/</span>
        <Link href="/admin/monitoring/errors">Error Monitoring</Link><span aria-hidden="true">/</span>
        <span>Chi tiết lỗi</span>
      </nav>
      <header className="mon-head mon-errd-head">
        <span className="mon-err-code" data-tone={server ? "critical" : "warning"}>{r.http_status}</span>
        <div>
          <h1><code>{r.source}</code></h1>
          <p>{errorKinds[r.kind] ?? r.kind} · HTTP {r.http_status}</p>
        </div>
      </header>

      <StatusBanner tone={banner.tone} title={banner.title}>{meaning(r.http_status)}</StatusBanner>

      <section className="mon-tiles mon-errd-tiles" aria-label="Tóm tắt nhóm lỗi">
        <article className="mon-tile"><span className="mon-tile-label">Số lần gặp</span><strong className="mon-tile-value">{Number(r.occurrences).toLocaleString("vi-VN")}</strong></article>
        <article className="mon-tile"><span className="mon-tile-label">Lần đầu</span><strong className="mon-errd-time">{at(r.first_seen)}</strong></article>
        <article className="mon-tile"><span className="mon-tile-label">Lần gần nhất</span><strong className="mon-errd-time">{at(r.last_seen)}</strong></article>
        <article className="mon-tile"><span className="mon-tile-label">Trạng thái</span><span><Pill tone={status.tone}>{status.label}</Pill></span></article>
      </section>

      <div className="mon-errd-grid">
        <div className="mon-errd-main">
          <section className="mon-panel" aria-labelledby="mon-errd-samples">
            <header><h2 id="mon-errd-samples">Mẫu gần nhất</h2><span className="mon-db-hint">{rows.length ? `${rows.length} lần gần nhất` : ""}</span></header>
            {rows.length ? <div className="mon-table-scroll"><table className="mon-errd-table">
              <thead><tr><th scope="col">Thời điểm</th><th scope="col">Môi trường</th><th scope="col">Thời gian xử lý</th><th scope="col">Mã mẫu</th></tr></thead>
              <tbody>{rows.map((s) => <tr key={s.id}>
                <td>{at(s.created_at)}</td>
                <td>{environments[s.environment ?? ""] ?? s.environment ?? "—"}</td>
                <td>{s.duration_ms == null ? "—" : `${Number(s.duration_ms).toLocaleString("vi-VN")} ms`}</td>
                <td><code title={s.id}>{s.id.slice(0, 8)}</code>{s.trace_id && <small> · trace <code title={s.trace_id}>{s.trace_id.slice(0, 12)}</code></small>}</td>
              </tr>)}</tbody>
            </table></div> : <p className="mon-db-empty">Các mẫu của nhóm lỗi này đã quá 31 ngày và được dọn khỏi lịch sử.</p>}
            {canManage && <details className="mon-errd-stack">
              <summary>Stack trace đã lọc</summary>
              {stack?.data?.stack_frames?.length ? <pre>{stack.data.stack_frames.join("\n")}</pre>
                : <p className="mon-db-empty">Không có khung gọi để hiển thị. Lỗi do công cụ kiểm tra dịch vụ hoặc do yêu cầu bị từ chối thường không có stack trace.</p>}
            </details>}
          </section>

          <section className="mon-panel" aria-labelledby="mon-errd-history">
            <header><h2 id="mon-errd-history">Lịch sử xử lý</h2></header>
            {events.length ? <ol className="mon-errd-history">{events.map((e) => {
              const s = errorStatuses[e.status] ?? { label: e.status, tone: "neutral" as Tone };
              return <li key={e.id}>
                <div className="mon-errd-history-head"><Pill tone={s.tone}>{s.label}</Pill><b>{actorName(e.actor)}</b><time dateTime={e.created_at}>{at(e.created_at)}</time></div>
                {e.note && <p>{e.note}</p>}
              </li>;
            })}</ol> : <p className="mon-db-empty">Chưa có ai đổi trạng thái nhóm lỗi này.</p>}
          </section>
        </div>

        {canManage && <aside className="mon-panel mon-errd-triage" aria-labelledby="mon-errd-triage">
          <header><h2 id="mon-errd-triage">Xử lý</h2></header>
          <form action={triageError}>
            <input type="hidden" name="id" value={r.id} />
            <fieldset>
              <legend>Trạng thái</legend>
              {Object.entries(errorStatuses).map(([key, s]) => <label key={key} className="mon-errd-option">
                <input type="radio" name="status" value={key} defaultChecked={key === r.status} />
                <span>{s.label}</span>
              </label>)}
            </fieldset>
            <label className="mon-errd-note">Ghi chú xử lý
              <textarea name="note" maxLength={500} rows={4} placeholder="Ví dụ: quá thời gian chờ một lần, các lần đo trước và sau bình thường." />
              <small>Không nhập mật khẩu, khóa API hay thông tin bí mật.</small>
            </label>
            <button type="submit">Lưu trạng thái</button>
          </form>
        </aside>}
      </div>
    </main>
  );
}
