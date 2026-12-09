import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { updateAdminReviewStatus } from "../actions";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { reviewReportReasons } from "@/lib/review-reports";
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
  /** One review per order (migration 202612090010): the order code and the dishes the guest liked. */
  orders: { public_code: string } | null;
  review_liked_items: { product_name_snapshot: string }[] | null;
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
    .select("id, store_id, orders(public_code), review_liked_items(product_name_snapshot), display_name, rating, body, status, created_at, owner_reply, report_status, report_reason, report_note, reported_at");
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
    <div className="admin-content admin-reviews">
      <div className="dashboard-kicker">QUẢN LÝ</div>
      <h1 className="admin-page-title">Đánh giá</h1>
      <p className="dashboard-intro">Đánh giá của khách được đăng ngay. Cửa hàng không tự ẩn được, chỉ báo cáo đánh giá vi phạm. Ẩn khi đánh giá xúc phạm, spam, lộ thông tin cá nhân hoặc không phải khách thật; đánh giá chê món là hợp lệ.</p>
      <Toast message={message} variant={typeof query.message === "string" ? toastVariantForMessage(query.message) : "success"} />
      {error && <p className="admin-error" role="alert">Không đọc được đánh giá. Kiểm tra migration 202612090009 đã chạy chưa.</p>}

      <nav className="admin-reviews-tabs" aria-label="Lọc đánh giá">
        <Link href="/admin/reviews" aria-current={showAll ? undefined : "page"}>Bị báo cáo{reportedCount ? <span>{reportedCount}</span> : null}</Link>
        <Link href="/admin/reviews?view=all" aria-current={showAll ? "page" : undefined}>Tất cả đánh giá</Link>
      </nav>

      <div className="admin-reviews-list">
        {reviews.map((review) => {
          const store = storeById.get(review.store_id);
          const pending = review.report_status === "pending";
          const decisions = pending
            ? [{ decision: "hide", label: "Ẩn đánh giá", primary: true }, { decision: "keep", label: "Giữ nguyên", primary: false }]
            : review.status === "hidden"
              ? [{ decision: "show", label: "Hiện lại", primary: false }]
              : [{ decision: "hide", label: "Ẩn đánh giá", primary: false }];
          return (
            <article className="admin-review" key={review.id}>
              <header>
                <div>
                  <span className="admin-review-stars" aria-label={`${review.rating} trên 5 sao`}>{"★".repeat(review.rating)}<span>{"★".repeat(5 - review.rating)}</span></span>
                  <b>{review.orders ? `Đơn ${review.orders.public_code}` : "Đơn hàng"}</b>
                </div>
                <small>{store?.name ?? "Cửa hàng"} · {review.display_name} · {formatDate(review.created_at)}</small>
              </header>
              <p className="admin-review-body">{review.body || <em>Khách chỉ chấm sao.</em>}</p>
              {Boolean(review.review_liked_items?.length) && <p className="admin-review-liked"><span>Khen ngon:</span> {[...new Set(review.review_liked_items!.map((item) => item.product_name_snapshot))].join(", ")}</p>}
              {review.owner_reply && <p className="admin-review-reply"><b>Quán trả lời:</b> {review.owner_reply}</p>}
              {review.report_status !== "none" && (
                <div className={`admin-review-report${pending ? " is-pending" : ""}`}>
                  <b>{reportLabels[review.report_status] ?? review.report_status}</b>
                  <span>Lý do: {reviewReportReasons[review.report_reason ?? ""] ?? "—"}{review.reported_at ? ` · báo cáo ngày ${formatDate(review.reported_at)}` : ""}</span>
                  {review.report_note && <q>{review.report_note}</q>}
                </div>
              )}
              <footer>
                <span className={`admin-review-status is-${review.status}`}>{review.status === "hidden" ? "Đang ẩn" : "Đang hiển thị"}</span>
                <div>
                  {decisions.map((item) => (
                    <form action={updateAdminReviewStatus} key={item.decision}>
                      <input type="hidden" name="review_id" value={review.id} />
                      <input type="hidden" name="view" value={showAll ? "all" : ""} />
                      <button className={item.primary ? "admin-review-primary" : "admin-review-outline"} type="submit" name="decision" value={item.decision}>{item.label}</button>
                    </form>
                  ))}
                </div>
              </footer>
            </article>
          );
        })}
        {!reviews.length && !error && (
          <div className="admin-empty"><span>★</span><b>{showAll ? "Chưa có đánh giá nào" : "Không có báo cáo cần xử lý"}</b><p>{showAll ? "Đánh giá của khách sẽ hiện ở đây." : "Khi cửa hàng báo cáo một đánh giá vi phạm, báo cáo sẽ hiện ở đây."}</p></div>
        )}
      </div>
    </div>
  );
}
