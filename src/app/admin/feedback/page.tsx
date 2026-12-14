import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import "../security/security.css";
import "./feedback.css";

export const metadata = { title: "Đánh giá phần mềm | Quản trị" };

const pageSize = 50;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
type Row = { user_id: string; email: string | null; display_name: string | null; store_id: string | null; store_name: string | null; rating: number; comment: string; rated_at: string; total: number };
type Summary = { rated: number; average: number | null; stars: Record<"1" | "2" | "3" | "4" | "5", number>; snoozed: number; declined: number; owners: number };

function Stars({ value }: { value: number }) {
  return <span className="feedback-stars" role="img" aria-label={`${value} trên 5 sao`}>{[1, 2, 3, 4, 5].map((n) =>
    <svg key={n} viewBox="0 0 24 24" aria-hidden="true" className={n <= value ? "is-on" : undefined}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" /></svg>)}</span>;
}

export default async function AdminFeedbackPage({ searchParams }: { searchParams: Promise<{ stars?: string; page?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "support.manage");
  const stars = typeof query.stars === "string" && /^[1-5]$/.test(query.stars) ? Number(query.stars) : null;
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const [list, summaryResult] = await Promise.all([
    supabase.rpc("admin_platform_feedback", { p_rating: stars, p_offset: (page - 1) * pageSize, p_limit: pageSize }),
    supabase.rpc("admin_platform_feedback_summary"),
  ]);
  const rows = (list.data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const summary = summaryResult.data as Summary | null;
  const failed = Boolean(list.error || summaryResult.error);
  const href = (next: { stars?: number | null; page?: number }) => {
    const params = new URLSearchParams();
    const s = next.stars === undefined ? stars : next.stars;
    if (s) params.set("stars", String(s));
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/admin/feedback${q ? `?${q}` : ""}`;
  };
  const most = summary ? Math.max(1, ...Object.values(summary.stars)) : 1;

  return <main className="admin-content security-page">
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">CHĂM SÓC KHÁCH HÀNG / ĐÁNH GIÁ PHẦN MỀM</div>
        <h1 className="admin-page-title">Đánh giá phần mềm</h1>
        <p>Chủ quán chấm điểm GrowDesk từ 1 đến 5 sao, kèm góp ý. Hệ thống hỏi trên trang tổng quan của quán sau 3 ngày, hỏi lại sau mỗi lần “Để sau” 3 ngày, tối đa 3 lần.</p>
      </div>
    </header>

    {failed && <p className="security-note is-error" role="alert">Không tải được đánh giá. Cần chạy migration 202612140009_platform_feedback.sql.</p>}

    {summary && <section className="feedback-summary" aria-label="Tổng hợp">
      <div className="feedback-score">
        <small>Điểm trung bình</small>
        <strong>{summary.average !== null ? Number(summary.average).toLocaleString("vi-VN", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : "—"}<span>/5</span></strong>
        {summary.average !== null && <Stars value={Math.round(Number(summary.average))} />}
        <p>{summary.rated.toLocaleString("vi-VN")} chủ quán đã đánh giá / {summary.owners.toLocaleString("vi-VN")} chủ quán</p>
      </div>
      <ol className="feedback-bars" aria-label="Phân bố số sao">{([5, 4, 3, 2, 1] as const).map((n) => {
        const count = summary.stars[String(n) as keyof Summary["stars"]] ?? 0;
        return <li key={n}><Link href={href({ stars: n, page: 1 })} aria-current={stars === n ? "true" : undefined}>
          <span>{n} sao</span><i><b style={{ width: `${(count / most) * 100}%` }} /></i><em>{count}</em>
        </Link></li>;
      })}</ol>
      <div className="feedback-waiting">
        <div><small>Đang chờ hỏi lại</small><strong>{summary.snoozed}</strong><span>Đã bấm “Để sau”, sẽ được hỏi lại</span></div>
        <div><small>Không đánh giá</small><strong>{summary.declined}</strong><span>Đã bấm “Để sau” 3 lần, không hỏi nữa</span></div>
      </div>
    </section>}

    <section className="security-panel" aria-labelledby="feedback-list-title">
      <header><div><h2 id="feedback-list-title">Đánh giá{stars ? ` ${stars} sao` : ""}</h2><p>{failed ? "Không tải được danh sách." : `${total.toLocaleString("vi-VN")} đánh giá · mới nhất trước.`}</p></div>
        {stars && <Link className="security-more" href={href({ stars: null, page: 1 })}>Xem tất cả →</Link>}</header>
      {!failed && (rows.length === 0 ? <p className="security-empty">Chưa có đánh giá nào{stars ? ` ${stars} sao` : ""}.</p>
        : <div className="security-table-wrap"><table className="security-table feedback-table">
          <thead><tr><th scope="col">Thời gian</th><th scope="col">Số sao</th><th scope="col">Góp ý</th><th scope="col">Cửa hàng</th><th scope="col">Chủ quán</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.user_id}>
            <td><time dateTime={row.rated_at}>{clock.format(new Date(row.rated_at))}</time></td>
            <td><Stars value={row.rating} /></td>
            <td className="feedback-comment">{row.comment ? row.comment : <span className="feedback-none">Không viết góp ý</span>}</td>
            <td>{row.store_id ? <Link href={`/admin/stores/${row.store_id}`}>{row.store_name ?? "Cửa hàng"}</Link> : "Cửa hàng đã xóa"}</td>
            <td><Link href={`/admin/accounts/${row.user_id}`}><b>{row.display_name || row.email || "Tài khoản"}</b></Link><small>{row.email}</small></td>
          </tr>)}</tbody>
        </table></div>)}
      {(page > 1 || page * pageSize < total) && <nav className="security-pagination" aria-label="Phân trang đánh giá">
        <span>Trang {page}</span>
        <div>{page > 1 && <Link href={href({ page: page - 1 })}>← Mới hơn</Link>}{page * pageSize < total && <Link href={href({ page: page + 1 })}>Cũ hơn →</Link>}</div>
      </nav>}
    </section>
  </main>;
}
