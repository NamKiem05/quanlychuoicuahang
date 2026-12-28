import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import Pager from "@/components/ui/pager";
import Stars from "../stars";
import "../admin-list.css";
import "./feedback.css";

export const metadata = { title: "Đánh giá phần mềm | Quản trị" };

const pageSize = 50;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
type Row = { user_id: string; email: string | null; display_name: string | null; store_id: string | null; store_name: string | null; rating: number; comment: string; rated_at: string; total: number };
type Summary = { rated: number; average: number | null; stars: Record<"1" | "2" | "3" | "4" | "5", number>; snoozed: number; declined: number; owners: number };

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

  return <main className="admin-content ui-page">
    <header className="ui-page-head"><div>
      <h1>Đánh giá phần mềm</h1>
      <p className="ui-page-meta">Chủ quán chấm điểm GrowDesk từ 1 đến 5 sao, kèm góp ý.</p>
    </div></header>

    {failed && <p className="ui-alert ui-alert-danger" role="alert">Không tải được đánh giá. Cần chạy migration 202612140009_platform_feedback.sql.</p>}

    {summary && <section className="ui-card fb-summary" aria-label="Tổng hợp">
      <div className="fb-score">
        <span className="ui-note">Điểm trung bình</span>
        <strong>{summary.average !== null ? Number(summary.average).toLocaleString("vi-VN", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : "—"}<span>/5</span></strong>
        {summary.average !== null && <Stars value={Math.round(Number(summary.average))} />}
        <span className="ui-note">{summary.rated.toLocaleString("vi-VN")}/{summary.owners.toLocaleString("vi-VN")} chủ quán đã đánh giá</span>
      </div>
      <ol className="fb-bars" aria-label="Phân bố số sao">{([5, 4, 3, 2, 1] as const).map((n) => {
        const count = summary.stars[String(n) as keyof Summary["stars"]] ?? 0;
        return <li key={n}><Link href={href({ stars: stars === n ? null : n, page: 1 })} aria-current={stars === n ? "true" : undefined}>
          <span>{n} sao</span><span className="ui-bar"><i style={{ width: `${(count / most) * 100}%` }} /></span><span>{count.toLocaleString("vi-VN")}</span>
        </Link></li>;
      })}</ol>
      <dl className="al-fields al-facts">
        <div><dt>Đang chờ hỏi lại</dt><dd>{summary.snoozed.toLocaleString("vi-VN")}</dd></div>
        <div><dt>Không đánh giá</dt><dd>{summary.declined.toLocaleString("vi-VN")}</dd></div>
      </dl>
    </section>}

    <section className="ui-card" aria-labelledby="feedback-list-title">
      <div className="ui-card-head"><div><h2 id="feedback-list-title">{stars ? `Đánh giá ${stars} sao` : "Tất cả đánh giá"}</h2>{!failed && <p>{total.toLocaleString("vi-VN")} đánh giá, mới nhất trước</p>}</div>
        {stars && <Link href={href({ stars: null, page: 1 })}>Bỏ lọc</Link>}</div>
      {!failed && (rows.length === 0 ? <div className="ui-empty"><b>Chưa có đánh giá nào{stars ? ` ${stars} sao` : ""}</b></div>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Số sao</th><th scope="col">Góp ý</th><th scope="col">Cửa hàng</th><th scope="col">Chủ quán</th><th scope="col">Thời gian</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.user_id}>
            <td><Stars value={row.rating} /></td>
            <td className="fb-comment"><p className={`al-text${row.comment ? "" : " al-muted"}`}>{row.comment || "Không viết góp ý"}</p></td>
            <td>{row.store_id ? <Link className="al-store" href={`/admin/stores/${row.store_id}`} title={row.store_name ?? undefined}>{row.store_name ?? "Cửa hàng"}</Link> : "Cửa hàng đã xóa"}</td>
            <td><Link href={`/admin/accounts/${row.user_id}`}><b>{row.display_name || row.email || "Tài khoản"}</b></Link>{row.display_name && row.email && <small>{row.email}</small>}</td>
            <td className="al-nowrap"><time dateTime={row.rated_at}>{clock.format(new Date(row.rated_at))}</time></td>
          </tr>)}</tbody>
        </table></div>)}
      {!failed && <Pager page={page} pages={Math.max(page, Math.ceil(total / pageSize))} total={total} unit="đánh giá" href={(next) => href({ page: next })} />}
    </section>
    <p className="ui-note"><b>Khi nào hệ thống hỏi:</b> trên trang tổng quan của quán sau 3 ngày. Bấm “Để sau” thì 3 ngày sau hỏi lại (đang chờ hỏi lại), tối đa 3 lần rồi thôi (không đánh giá).</p>
  </main>;
}
