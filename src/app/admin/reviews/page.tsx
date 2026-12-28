import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { updateAdminReviewStatus } from "../actions";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { reviewReportReasons } from "@/lib/review-reports";
import Stars from "../stars";
import "../admin-list.css";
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

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head"><div>
        <h1>Đánh giá của khách</h1>
        <p className="ui-page-meta">Đánh giá được đăng ngay; cửa hàng chỉ báo cáo được, không tự ẩn được.</p>
      </div></header>
      <Toast message={message} variant={typeof query.message === "string" ? toastVariantForMessage(query.message) : "success"} />

      <section className="ui-card" aria-label={showAll ? "Tất cả đánh giá" : "Đánh giá bị báo cáo"}>
        <nav className="ui-segmented" aria-label="Lọc đánh giá">
          <Link href="/admin/reviews" aria-current={showAll ? undefined : "page"}>Bị báo cáo{reportedCount ? <> <span className="ui-count">{reportedCount}</span></> : null}</Link>
          <Link href="/admin/reviews?view=all" aria-current={showAll ? "page" : undefined}>Tất cả đánh giá</Link>
        </nav>
        {error ? <p className="ui-alert ui-alert-danger rv-gap" role="alert">Không đọc được đánh giá. Kiểm tra migration 202612090009 đã chạy chưa.</p>
          : !reviews.length ? <div className="ui-empty rv-gap">{showAll ? <b>Chưa có đánh giá nào</b> : <><b>Không có báo cáo cần xử lý</b><p>Khi cửa hàng báo cáo một đánh giá vi phạm, báo cáo sẽ hiện ở đây.</p></>}</div>
            : <>
              <p className="ui-note rv-gap">{showAll ? `${reviews.length} đánh giá gần nhất, mới nhất trước.` : `${reviews.length} báo cáo chờ xử lý, cũ nhất trước.`}</p>
              <div className="ui-table-wrap al-wrap"><table className="ui-table">
                <thead><tr><th scope="col">Đánh giá</th><th scope="col">Cửa hàng</th><th scope="col">Ngày</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>{reviews.map((review) => {
                  const store = storeById.get(review.store_id);
                  const pending = review.report_status === "pending";
                  const decisions = pending
                    ? [{ decision: "keep", label: "Giữ nguyên" }, { decision: "hide", label: "Ẩn đánh giá" }]
                    : review.status === "hidden" ? [{ decision: "show", label: "Hiện lại" }] : [{ decision: "hide", label: "Ẩn đánh giá" }];
                  return <tr key={review.id}>
                    <td className="rv-content">
                      <Stars value={review.rating} />
                      <p className={`al-text${review.body ? "" : " al-muted"}`}>{review.body || "Khách chỉ chấm sao."}</p>
                      <small>{review.display_name}, {review.orders ? `đơn ${review.orders.public_code}` : "không rõ đơn"}</small>
                      {review.owner_reply && <div className="rv-reply"><b>Quán trả lời</b><span>{review.owner_reply}</span></div>}
                      {review.report_status !== "none" && <div className="rv-report" data-pending={pending || undefined}>
                        <b>{reportLabels[review.report_status] ?? review.report_status}{review.reported_at && `, báo cáo ngày ${formatDate(review.reported_at)}`}</b>
                        <span>Lý do: {reviewReportReasons[review.report_reason ?? ""] ?? "—"}</span>
                        {review.report_note && <span>Quán ghi: {review.report_note}</span>}
                      </div>}
                    </td>
                    <td>{store ? <Link className="al-store" href={`/admin/stores/${store.id}`} title={store.name}>{store.name}</Link> : "Cửa hàng"}</td>
                    <td className="al-nowrap"><time dateTime={review.created_at}>{formatDate(review.created_at)}</time></td>
                    <td><span className={`ui-badge${review.status === "hidden" ? "" : " ui-badge-success"}`}>{review.status === "hidden" ? "Đang ẩn" : "Đang hiển thị"}</span></td>
                    <td className="al-end">{decisions.map((item) => <form action={updateAdminReviewStatus} key={item.decision}>
                      <input type="hidden" name="review_id" value={review.id} />
                      <input type="hidden" name="view" value={showAll ? "all" : ""} />
                      <button className={`ui-btn ui-btn-sm${item.decision === "hide" ? " ui-btn-danger-quiet" : ""}`} type="submit" name="decision" value={item.decision}>{item.label}</button>
                    </form>)}</td>
                  </tr>;
                })}</tbody>
              </table></div>
            </>}
      </section>
      <p className="ui-note"><b>Khi nào nên ẩn:</b> đánh giá xúc phạm, spam, lộ thông tin cá nhân hoặc không phải khách thật. Đánh giá chê món là hợp lệ.</p>
    </main>
  );
}
