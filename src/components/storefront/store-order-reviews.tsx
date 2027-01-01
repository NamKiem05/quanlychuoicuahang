"use client";

import "./store-order-reviews.css";

import { useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { isOrderLookupBlocked, orderLookupBlockedMessage } from "@/lib/order-lookup";
import type { OrderReview, TrackedOrder } from "@/app/(storefront)/track-order/tracked-order-card";

const ratingWords = ["", "Không hài lòng", "Chưa hài lòng", "Bình thường", "Hài lòng", "Rất hài lòng"];

function Stars({ rating }: { rating: number }) {
  return <span className="sf-review-done-stars" aria-label={`${rating} trên 5 sao`}>{"★".repeat(rating)}<span aria-hidden="true">{"★".repeat(5 - rating)}</span></span>;
}

/** What the guest already sent: stars, comment and the store's public reply. */
function SentReview({ order, review }: { order: TrackedOrder; review: OrderReview }) {
  return (
    <div className="sf-review-done">
      <p className="sf-review-state" role="status">
        {review.status === "hidden" ? "Đánh giá của bạn đã được gửi." : "Cảm ơn bạn! Đánh giá đã được đăng."}
      </p>
      <Stars rating={review.rating} />
      {review.body && <p className="sf-review-done-body">{review.body}</p>}
      {review.owner_reply && (
        <p className="sf-review-done-reply"><b>Phản hồi từ {order.store_name}</b>{review.owner_reply}</p>
      )}
    </div>
  );
}

/**
 * "Đánh giá đơn hàng" on a completed order: one star rating for the whole order, an optional
 * comment (create_guest_review, migrations 202612090010 and 202612090012). Dish stars come from it.
 * Reviews go live at once; "hidden" means GrowDesk removed it for breaking the rules.
 */
export default function StoreOrderReviews({ order, phone, onChange, className }: {
  order: TrackedOrder;
  phone: string;
  onChange: (update: (current: TrackedOrder) => TrackedOrder) => void;
  className?: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [rating, setRating] = useState(0);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating) {
      setError("Hãy chọn số sao cho đơn hàng.");
      return;
    }
    setError("");
    setSending(true);
    const body = String(new FormData(event.currentTarget).get("body") ?? "").trim();
    try {
      const { data, error: rpcError } = await supabase.rpc("create_guest_review", {
        requested_public_code: order.public_code,
        requested_customer_phone: phone,
        requested_rating: rating,
        requested_body: body,
      });
      // 23505: this order was already reviewed (another tab or device); the next refresh shows it.
      if ((rpcError && rpcError.code !== "23505") || data?.error) {
        setError(isOrderLookupBlocked(rpcError) ? orderLookupBlockedMessage : "Chưa gửi được đánh giá. Hãy thử lại sau ít phút.");
        return;
      }
      onChange((current) => ({
        ...current,
        review: current.review ?? { rating, body, status: "published", owner_reply: null },
      }));
    } catch {
      setError("Chưa gửi được đánh giá. Hãy kiểm tra kết nối mạng rồi thử lại.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className={`sf-review-card ${className ?? ""}`} aria-labelledby={`sf-review-title-${order.public_code}`}>
      <h3 id={`sf-review-title-${order.public_code}`}>Đánh giá đơn hàng</h3>
      {order.review ? <SentReview order={order} review={order.review} /> : (
        <form className="sf-review-form" onSubmit={submit}>
          <p className="sf-review-intro">Bữa ăn thế nào? Đánh giá được đăng ngay và giúp khách khác chọn quán.</p>
          <fieldset className="sf-review-stars">
            <legend className="sf-visually-hidden">Số sao cho đơn hàng</legend>
            {[1, 2, 3, 4, 5].map((value) => (
              <label key={value} className={value <= rating ? "is-on" : undefined}>
                <input type="radio" name="rating" value={value} checked={rating === value} onChange={() => { setRating(value); setError(""); }} />
                <span aria-hidden="true">★</span>
                <span className="sf-visually-hidden">{value} sao, {ratingWords[value]}</span>
              </label>
            ))}
            <small aria-hidden="true">{rating ? ratingWords[rating] : "Chọn số sao"}</small>
          </fieldset>
          <textarea name="body" rows={2} maxLength={1000} aria-label="Nhận xét (không bắt buộc)" placeholder="Chia sẻ thêm về món ăn, đóng gói hay giao hàng (không bắt buộc)" />
          {error && <p className="sf-review-error" role="alert">{error}</p>}
          <button type="submit" disabled={sending}>{sending ? "Đang gửi…" : "Gửi đánh giá"}</button>
        </form>
      )}
    </section>
  );
}
