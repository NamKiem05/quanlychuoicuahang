import { requireFeature } from "@/lib/mvp-features";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dashboardMessages, requireDashboardPage, reviewReportReasons } from "../data";
import InitialAvatar from "@/components/ui/initial-avatar";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import ReviewActions from "./review-actions";
import "./reviews.css";

export const metadata: Metadata = { title: "Đánh giá | Quản lý cửa hàng" };

type ReviewRow = {
  id: string;
  /** One review per order (migration 202612090010). */
  orders: { public_code: string } | null;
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

/** List filters; "all" can be narrowed further to one star value. */
const views = [
  { id: "all", label: "Tất cả" },
  { id: "unanswered", label: "Chưa trả lời" },
  { id: "low", label: "1–2 sao" },
  { id: "reported", label: "Đã báo cáo" },
] as const;
type View = (typeof views)[number]["id"];

const isUnanswered = (review: ReviewRow) => review.status === "published" && !review.owner_reply;
const matchesView = (review: ReviewRow, view: View) =>
  view === "unanswered" ? isUnanswered(review)
    : view === "low" ? review.rating <= 2
      : view === "reported" ? review.report_status !== "none" || review.status === "hidden"
        : true;

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const formatScore = (value: number) => value.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** What the store sees about its report on a review. */
function reportNote(review: ReviewRow) {
  if (review.status === "hidden") return { tone: "danger", text: "GrowDesk đã ẩn đánh giá này vì vi phạm quy định. Số sao không còn được tính." };
  if (review.report_status === "pending") return { tone: "warning", text: `Đã báo cáo: ${reviewReportReasons[review.report_reason ?? ""] ?? "vi phạm"}. GrowDesk đang xem xét.` };
  if (review.report_status === "dismissed") return { tone: "info", text: "GrowDesk đã xem báo cáo và giữ nguyên đánh giá này." };
  return null;
}

/** Filled star; its size and colour come from the text around it. */
function Star() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7-4.9-4.6 6.6-.8z" /></svg>;
}

function Stars({ rating, large = false }: { rating: number; large?: boolean }) {
  return <span className={`mrv-stars${large ? " is-large" : ""}`} role="img" aria-label={`${rating} trên 5 sao`}>
    {[1, 2, 3, 4, 5].map((value) => <span key={value} data-off={value > rating || undefined}><Star /></span>)}
  </span>;
}

export default async function MerchantReviewsPage({ searchParams }: { searchParams: Promise<{ message?: string; view?: string; star?: string }> }) {
  requireFeature("reviews");
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/reviews"), searchParams]);
  if (!store) redirect("/dashboard");

  const { data, error } = await supabase.from("reviews")
    .select("id, orders(public_code), display_name, rating, body, status, created_at, owner_reply, owner_replied_at, report_status, report_reason")
    .eq("store_id", store.id).order("created_at", { ascending: false }).limit(300);
  // orders(...) is many-to-one, so PostgREST returns one object, not the array the inferred type says.
  const reviews = (data ?? []) as unknown as ReviewRow[];

  const view: View = views.some((item) => item.id === query.view) ? query.view as View : "all";
  const star = view === "all" && /^[1-5]$/.test(query.star ?? "") ? Number(query.star) : null;
  const shown = reviews.filter((review) => matchesView(review, view) && (star === null || review.rating === star));

  const published = reviews.filter((review) => review.status === "published");
  const average = published.length ? published.reduce((sum, review) => sum + review.rating, 0) / published.length : 0;
  const starCounts = [5, 4, 3, 2, 1].map((value) => ({ value, count: published.filter((review) => review.rating === value).length }));
  const answered = published.filter((review) => review.owner_reply).length;
  const answeredShare = published.length ? Math.round((answered / published.length) * 100) : null;
  const viewCounts = Object.fromEntries(views.map((item) => [item.id, reviews.filter((review) => matchesView(review, item.id)).length])) as Record<View, number>;
  const message = query.message ? dashboardMessages[query.message] : undefined;

  return (
    <main className="admin-content ui-page merchant-reviews">
      <header className="ui-page-head">
        <div>
          <h1>Đánh giá</h1>
          <p className="ui-page-meta">Khách chấm sao sau khi đơn hoàn tất. Trả lời công khai để khách khác thấy quán lắng nghe.</p>
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <div className="mrv-layout">
        <aside className="mrv-side">
          <section className="ui-card mrv-summary" aria-label="Tổng quan đánh giá">
            <div className="mrv-score">
              <b>{published.length ? formatScore(average) : "—"}</b>
              <div>
                <Stars rating={Math.round(average)} large />
                <span>{published.length.toLocaleString("vi-VN")} đánh giá đang hiển thị</span>
              </div>
            </div>
            <dl className="mrv-facts">
              <div><dt>Đã trả lời</dt><dd>{answeredShare === null ? "—" : `${answeredShare}%`}</dd></div>
              <div>
                <dt>Chờ trả lời</dt>
                <dd>{viewCounts.unanswered ? <Link className="ui-link" href="/dashboard/reviews?view=unanswered">{viewCounts.unanswered.toLocaleString("vi-VN")} đánh giá</Link> : "Không có"}</dd>
              </div>
            </dl>
            <ul className="mrv-bars">
              {starCounts.map(({ value, count }) => {
                const share = published.length ? Math.round((count / published.length) * 100) : 0;
                const active = star === value;
                return (
                  <li key={value}>
                    <Link href={active ? "/dashboard/reviews" : `/dashboard/reviews?star=${value}`}
                      aria-current={active ? "true" : undefined}>
                      <span className="mrv-bar-label">{value} <Star /><span className="sr-only">sao:</span></span>
                      <span className="ui-bar" aria-hidden="true"><i style={{ width: `${share}%` }} /></span>
                      <span className="mrv-bar-count">{count}<span className="sr-only"> đánh giá{active ? ", đang lọc" : ""}</span></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="ui-note">Đánh giá được đăng ngay và luôn tính vào điểm. Quán trả lời công khai, hoặc báo cáo đánh giá vi phạm để GrowDesk xem xét.</p>
          </section>
        </aside>

        <section className="mrv-main" aria-labelledby="mrv-list-title">
          <h2 id="mrv-list-title" className="sr-only">Danh sách đánh giá</h2>
          <nav className="ui-segmented" aria-label="Lọc đánh giá">
            {views.map((item) => {
              const active = view === item.id && star === null;
              return (
                <Link key={item.id} href={item.id === "all" ? "/dashboard/reviews" : `/dashboard/reviews?view=${item.id}`}
                  aria-current={active ? "page" : undefined}>
                  {item.label}
                  {viewCounts[item.id] > 0 && <span className="ui-count">{viewCounts[item.id]}</span>}
                </Link>
              );
            })}
          </nav>
          {star !== null && (
            <p className="mrv-filter">Đang xem đánh giá {star} sao <Link className="ui-link" href="/dashboard/reviews">Bỏ lọc</Link></p>
          )}
          {error && <p className="ui-alert ui-alert-danger" role="alert">Chưa đọc được đánh giá. Hãy tải lại trang.</p>}

          <div className="mrv-list">
            {shown.map((review) => {
              const note = reportNote(review);
              return (
                <article className={`ui-card mrv-item${review.status === "hidden" ? " is-hidden" : ""}`} id={`review-${review.id}`} key={review.id}>
                  <header>
                    <InitialAvatar name={review.display_name} />
                    <p className="mrv-who">
                      <b>{review.display_name}</b>
                      <span>{review.orders ? `Đơn ${review.orders.public_code}` : "Đơn hàng"} · <time dateTime={review.created_at}>{formatDate(review.created_at)}</time></span>
                    </p>
                    <div className="mrv-rating">
                      <Stars rating={review.rating} />
                      {isUnanswered(review) && <span className="ui-badge ui-badge-warning">Chưa trả lời</span>}
                      {review.status === "hidden" && <span className="ui-badge">Đã ẩn</span>}
                    </div>
                  </header>
                  {review.body ? <p className="mrv-body">{review.body}</p> : <p className="mrv-body is-empty">Khách chỉ chấm sao, không viết nhận xét.</p>}
                  {note && <p className={`ui-alert ui-alert-${note.tone}`}>{note.text}</p>}
                  {review.owner_reply && (
                    <div className="mrv-reply">
                      <span><b>Quán trả lời</b> · {formatDate(review.owner_replied_at ?? review.created_at)}</span>
                      <p>{review.owner_reply}</p>
                    </div>
                  )}
                  <ReviewActions reviewId={review.id} reply={review.owner_reply} view={view === "all" ? "" : view}
                    canReply={review.status === "published"}
                    canReport={review.status === "published" && review.report_status === "none"}
                    reasons={reviewReportReasons} />
                </article>
              );
            })}
            {!shown.length && !error && (
              <div className="ui-card ui-empty">
                {reviews.length ? (
                  <><b>Không có đánh giá nào ở mục này</b><p>{view === "unanswered" ? "Bạn đã trả lời hết đánh giá của khách." : "Thử chọn mục khác ở phía trên."}</p></>
                ) : (
                  <><b>Chưa có đánh giá</b><p>Khi đơn chuyển sang Hoàn tất, khách có thể chấm sao cho đơn và chọn món mình thấy ngon. Đánh giá sẽ hiện ở đây.</p></>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
