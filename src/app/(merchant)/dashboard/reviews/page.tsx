import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { replyToReview, reportReview } from "../actions";
import { dashboardMessages, requireDashboardPage, reviewReportReasons } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import "./reviews.css";

export const metadata: Metadata = { title: "Đánh giá | Quản lý cửa hàng" };

type ReviewRow = {
  id: string;
  /** One review per order (migration 202612090010): the order code and the dishes the guest liked. */
  orders: { public_code: string } | null;
  review_liked_items: { product_name_snapshot: string }[] | null;
  display_name: string;
  rating: number;
  body: string;
  status: string;
  created_at: string;
  owner_reply: string | null;
  owner_replied_at: string | null;
  report_status: string;
  report_reason: string | null;
};

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

/** What the store sees about its report on a review. */
function reportNote(review: ReviewRow) {
  if (review.status === "hidden") return { tone: "is-hidden", text: "GrowDesk đã ẩn đánh giá này vì vi phạm quy định. Số sao không còn được tính." };
  if (review.report_status === "pending") return { tone: "is-pending", text: `Đã báo cáo: ${reviewReportReasons[review.report_reason ?? ""] ?? "vi phạm"}. GrowDesk đang xem xét.` };
  if (review.report_status === "dismissed") return { tone: "is-kept", text: "GrowDesk đã xem báo cáo và giữ nguyên đánh giá này." };
  return null;
}

export default async function MerchantReviewsPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  requireFeature("reviews");
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/reviews"), searchParams]);
  if (!store) redirect("/dashboard");

  const { data, error } = await supabase.from("reviews")
    .select("id, orders(public_code), review_liked_items(product_name_snapshot), display_name, rating, body, status, created_at, owner_reply, owner_replied_at, report_status, report_reason")
    .eq("store_id", store.id).order("created_at", { ascending: false }).limit(100);
  // orders(...) is many-to-one, so PostgREST returns one object, not the array the inferred type says.
  const reviews = (data ?? []) as unknown as ReviewRow[];
  const counted = reviews.filter((review) => review.status === "published");
  const average = counted.length ? counted.reduce((sum, review) => sum + review.rating, 0) / counted.length : 0;
  const unanswered = counted.filter((review) => !review.owner_reply).length;
  const message = query.message ? dashboardMessages[query.message] : undefined;

  return (
    <main className="admin-content merchant-reviews">
      <div className="dashboard-kicker">PHẢN HỒI KHÁCH HÀNG</div>
      <h1 className="admin-page-title">Đánh giá</h1>
      <p className="merchant-reviews-intro">Đánh giá của khách được đăng ngay và luôn tính vào điểm của quán. Bạn có thể trả lời công khai, hoặc báo cáo đánh giá vi phạm để GrowDesk xem xét.</p>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {error && <p className="merchant-reviews-error" role="alert">Chưa đọc được đánh giá. Hãy tải lại trang.</p>}

      <div className="merchant-reviews-stats">
        <div><span>Điểm trung bình</span><b>{counted.length ? average.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—"}<small> / 5</small></b></div>
        <div><span>Đánh giá đang hiển thị</span><b>{counted.length}</b></div>
        <div><span>Chưa trả lời</span><b>{unanswered}</b></div>
      </div>

      <section className="merchant-reviews-list" aria-label="Đánh giá của khách">
        {reviews.map((review) => {
          const note = reportNote(review);
          const canReport = review.status === "published" && review.report_status === "none";
          return (
            <article className="merchant-review" id={`review-${review.id}`} key={review.id}>
              <header>
                <div>
                  <span className="merchant-review-stars" aria-label={`${review.rating} trên 5 sao`}>{"★".repeat(review.rating)}<span>{"★".repeat(5 - review.rating)}</span></span>
                  <b>{review.orders ? `Đơn ${review.orders.public_code}` : "Đơn hàng"}</b>
                </div>
                <small>{review.display_name} · {formatDate(review.created_at)}</small>
              </header>
              <p className="merchant-review-body">{review.body || <em>Khách chỉ chấm sao, không viết nhận xét.</em>}</p>
              {Boolean(review.review_liked_items?.length) && <p className="merchant-review-liked"><span>Khen ngon:</span> {[...new Set(review.review_liked_items!.map((item) => item.product_name_snapshot))].join(", ")}</p>}
              {note && <p className={`merchant-review-report ${note.tone}`}>{note.text}</p>}

              {review.status === "published" && (
                <form action={replyToReview} className="merchant-review-reply">
                  <input type="hidden" name="review_id" value={review.id} />
                  <label>
                    <span>{review.owner_reply ? `Câu trả lời của quán · ${formatDate(review.owner_replied_at ?? review.created_at)}` : "Trả lời công khai"}</span>
                    <textarea name="reply" rows={2} maxLength={1000} defaultValue={review.owner_reply ?? ""} placeholder="Cảm ơn khách, hoặc giải thích và hướng khắc phục. Khách khác cũng thấy câu trả lời này." />
                  </label>
                  <button type="submit" className="merchant-review-primary">{review.owner_reply ? "Cập nhật trả lời" : "Đăng trả lời"}</button>
                  {review.owner_reply && <button type="submit" name="intent" value="remove" className="merchant-review-text-button">Xóa trả lời</button>}
                </form>
              )}

              {canReport && (
                <details className="merchant-review-report-form">
                  <summary>Báo cáo vi phạm</summary>
                  <form action={reportReview}>
                    <input type="hidden" name="review_id" value={review.id} />
                    <fieldset>
                      <legend>Đánh giá này vi phạm vì</legend>
                      {Object.entries(reviewReportReasons).map(([value, label]) => (
                        <label key={value}><input type="radio" name="reason" value={value} required /> {label}</label>
                      ))}
                    </fieldset>
                    <label className="merchant-review-note">
                      <span>Ghi chú cho GrowDesk <small>(bắt buộc khi chọn Lý do khác)</small></span>
                      <textarea name="note" rows={2} maxLength={500} />
                    </label>
                    <p>Đánh giá chê món hoặc chấm ít sao không phải là vi phạm. GrowDesk chỉ ẩn đánh giá xúc phạm, spam, lộ thông tin cá nhân hoặc không phải của khách thật.</p>
                    <button type="submit" className="merchant-review-outline">Gửi báo cáo</button>
                  </form>
                </details>
              )}
            </article>
          );
        })}
        {!reviews.length && !error && <div className="merchant-reviews-empty"><b>Chưa có đánh giá</b><p>Khi đơn chuyển sang Hoàn tất, khách có thể chấm sao cho đơn và chọn món mình thấy ngon. Đánh giá sẽ hiện ở đây.</p></div>}
      </section>
    </main>
  );
}
