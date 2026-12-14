import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { updateAdminReviewStatus } from "../actions";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { reviewReportReasons } from "@/lib/review-reports";
import "../security/security.css";
import "./reviews.css";

export const metadata: Metadata = { title: "Quản lý đánh giá | Quản trị" };

const messages: Record<string, string> = {
  "invalid-review-status": "Thao tác với đánh giá không hợp lệ.",
  "review-status-failed": "Chưa cập nhật được đánh giá. Hãy tải lại trang rồi thử lại.",
  "review-status-updated": "Đã cập nhật đánh giá.",
};

type ReviewRow = {
  id: string;
  store_id: string;
  /** One review per order (migration 202612090010). */
  orders: { public_code: string } | null;
  display_name: string;
  rating: number;
  body: string;
  status: string;
  created_at: string;
  owner_reply: string | null;
  report_status: string;
  report_reason: string | null;
  report_note: string | null;
  reported_at: string | null;
};

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const reportLabels: Record<string, string> = { pending: "Chờ xử lý", upheld: "Đã ẩn theo báo cáo", dismissed: "Đã giữ nguyên" };

export default async function AdminReviewsPage({ searchParams }: PageProps<"/admin/reviews">) {
  requireFeature("reviews");
  const query = await searchParams;
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const showAll = query.view === "all";

  let reviewQuery = supabase
    .from("reviews")
    .select("id, store_id, orders(public_code), display_name, rating, body, status, created_at, owner_reply, report_status, report_reason, report_note, reported_at");
  reviewQuery = showAll
    ? reviewQuery.order("created_at", { ascending: false })
    : reviewQuery.eq("report_status", "pending").order("reported_at", { ascending: true });
  const [{ data, error }, { count: reportedCount }, { data: stores }] = await Promise.all([
    reviewQuery.limit(100),
    supabase.from("reviews").select("id", { count: "exact", head: true }).eq("report_status", "pending"),
    supabase.from("stores").select("id, name, slug"),
  ]);

  // orders(...) is many-to-one, so PostgREST returns one object, not the array the inferred type says.
  const reviews = (data ?? []) as unknown as ReviewRow[];
  const storeById = new Map((stores ?? []).map((store) => [store.id, store]));
  const message = typeof query.message === "string" ? messages[query.message] : undefined;

  const stars = (value: number) => <span className="admin-review-stars" role="img" aria-label={`${value} trên 5 sao`}>{[1, 2, 3, 4, 5].map((n) =>
    <svg key={n} viewBox="0 0 24 24" aria-hidden="true" className={n <= value ? "is-on" : undefined}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" /></svg>)}</span>;

  return (
    <main className="admin-content security-page admin-reviews">
      <header className="security-heading">
        <div>
          <div className="dashboard-kicker">CHĂM SÓC KHÁCH HÀNG / ĐÁNH GIÁ</div>
          <h1 className="admin-page-title">Đánh giá của khách</h1>
          <p>Đánh giá được đăng ngay. Cửa hàng không tự ẩn được, chỉ báo cáo đánh giá vi phạm. Chỉ ẩn khi đánh giá xúc phạm, spam, lộ thông tin cá nhân hoặc không phải khách thật; đánh giá chê món là hợp lệ.</p>
        </div>
      </header>
      <Toast message={message} variant={typeof query.message === "string" ? toastVariantForMessage(query.message) : "success"} />

      <section className="security-panel" aria-labelledby="admin-reviews-title">
        <header><div>
          <h2 id="admin-reviews-title">{showAll ? "Tất cả đánh giá" : "Đánh giá bị báo cáo"}</h2>
          <p>{error ? "Không đọc được đánh giá." : showAll ? `${reviews.length} đánh giá gần nhất · mới nhất trước.` : `${reviews.length} báo cáo chờ xử lý · cũ nhất trước.`}</p>
        </div></header>
        <nav className="security-tabs" aria-label="Lọc đánh giá">
          <Link href="/admin/reviews" aria-current={showAll ? undefined : "true"}>Bị báo cáo{reportedCount ? <span className="admin-reviews-count">{reportedCount}</span> : null}</Link>
          <Link href="/admin/reviews?view=all" aria-current={showAll ? "true" : undefined}>Tất cả đánh giá</Link>
        </nav>
        {error ? <p className="security-note is-error" role="alert">Không đọc được đánh giá. Kiểm tra migration 202612090009 đã chạy chưa.</p>
          : !reviews.length ? <p className="security-empty">{showAll ? "Chưa có đánh giá nào." : "Không có báo cáo cần xử lý. Khi cửa hàng báo cáo một đánh giá vi phạm, báo cáo sẽ hiện ở đây."}</p>
            : <div className="security-table-wrap"><table className="security-table admin-reviews-table">
              <thead><tr><th scope="col">Thời gian</th><th scope="col">Số sao</th><th scope="col">Nội dung</th><th scope="col">Cửa hàng</th><th scope="col">Trạng thái</th><th scope="col" className="admin-review-actions-head">Thao tác</th></tr></thead>
              <tbody>{reviews.map((review) => {
                const store = storeById.get(review.store_id);
                const pending = review.report_status === "pending";
                const decisions = pending
                  ? [{ decision: "hide", label: "Ẩn đánh giá", primary: true }, { decision: "keep", label: "Giữ nguyên", primary: false }]
                  : review.status === "hidden"
                    ? [{ decision: "show", label: "Hiện lại", primary: false }]
                    : [{ decision: "hide", label: "Ẩn đánh giá", primary: false }];
                return <tr key={review.id} className={pending ? "is-reported" : undefined}>
                  <td><time dateTime={review.created_at}>{formatDate(review.created_at)}</time></td>
                  <td>{stars(review.rating)}</td>
                  <td className="admin-review-content">
                    <p>{review.body || <em>Khách chỉ chấm sao.</em>}</p>
                    <small>{review.orders ? `Đơn ${review.orders.public_code}` : "Đơn hàng"} · {review.display_name}</small>
                    {review.owner_reply && <p className="admin-review-reply"><b>Quán trả lời:</b> {review.owner_reply}</p>}
                    {review.report_status !== "none" && <div className={`admin-review-report${pending ? " is-pending" : ""}`}>
                      <b>{reportLabels[review.report_status] ?? review.report_status}</b>
                      <span>Lý do: {reviewReportReasons[review.report_reason ?? ""] ?? "—"}{review.reported_at ? ` · báo cáo ngày ${formatDate(review.reported_at)}` : ""}</span>
                      {review.report_note && <q>{review.report_note}</q>}
                    </div>}
                  </td>
                  <td>{store ? <Link href={`/admin/stores/${store.id}`}>{store.name}</Link> : "Cửa hàng"}</td>
                  <td><span className={`security-pill ${review.status === "hidden" ? "is-critical" : "is-good"}`}>{review.status === "hidden" ? "Đang ẩn" : "Đang hiển thị"}</span></td>
                  <td><div className="admin-review-actions">{decisions.map((item) => (
                    <form action={updateAdminReviewStatus} key={item.decision}>
                      <input type="hidden" name="review_id" value={review.id} />
                      <input type="hidden" name="view" value={showAll ? "all" : ""} />
                      <button className={item.primary ? "admin-review-primary" : "admin-review-outline"} type="submit" name="decision" value={item.decision}>{item.label}</button>
                    </form>
                  ))}</div></td>
                </tr>;
              })}</tbody>
            </table></div>}
      </section>
    </main>
  );
}
