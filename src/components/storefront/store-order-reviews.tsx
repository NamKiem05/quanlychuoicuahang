"use client";

import "./store-order-reviews.css";

import { useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { OrderReview, TrackedOrder } from "@/app/(storefront)/track-order/tracked-order-card";

const ratingWords = ["", "Không hài lòng", "Chưa hài lòng", "Bình thường", "Hài lòng", "Rất hài lòng"];

function Stars({ rating }: { rating: number }) {
  return <span className="sf-review-done-stars" aria-label={`${rating} trên 5 sao`}>{"★".repeat(rating)}<span aria-hidden="true">{"★".repeat(5 - rating)}</span></span>;
}

/** What the guest already sent: stars, comment, dishes they liked and the store's public reply. */
function SentReview({ order, review }: { order: TrackedOrder; review: OrderReview }) {
  const liked = [...new Set(order.items.filter((item) => review.liked_item_ids.includes(item.order_item_id)).map((item) => item.name))];
  return (
    <div className="sf-review-done">
      <p className="sf-review-state" role="status">
        {review.status === "hidden" ? "Đánh giá của bạn đã được gửi." : "Cảm ơn bạn! Đánh giá đã được đăng."}
      </p>
      <Stars rating={review.rating} />
      {review.body && <p className="sf-review-done-body">{review.body}</p>}
      {liked.length > 0 && <p className="sf-review-done-liked"><span>Món bạn khen:</span> {liked.join(", ")}</p>}
      {review.owner_reply && (
        <p className="sf-review-done-reply"><b>Phản hồi từ {order.store_name}</b>{review.owner_reply}</p>
      )}
    </div>
  );
}

/**
 * "Đánh giá đơn hàng" on a completed order: one star rating for the whole order, an optional
 * comment and, optionally, the dishes the guest liked (create_guest_review, migration 202612090010).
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
  const [liked, setLiked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  // The same dish can appear on several lines (different options); offer each name once.
  const dishes = useMemo(() => {
    const seen = new Map<string, string[]>();
    for (const item of order.items) seen.set(item.name, [...(seen.get(item.name) ?? []), item.order_item_id]);
    return [...seen].map(([name, ids]) => ({ name, ids }));
  }, [order.items]);

  function toggleDish(ids: string[]) {
    setLiked((current) => current.includes(ids[0]) ? current.filter((id) => !ids.includes(id)) : [...current, ...ids]);
  }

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
      const { error: rpcError } = await supabase.rpc("create_guest_review", {
        requested_public_code: order.public_code,
        requested_customer_phone: phone,
        requested_rating: rating,
        requested_body: body,
        requested_liked_item_ids: liked,
      });
      // 23505: this order was already reviewed (another tab or device); the next refresh shows it.
      if (rpcError && rpcError.code !== "23505") {
        setError("Chưa gửi được đánh giá. Hãy thử lại sau ít phút.");
        return;
      }
      onChange((current) => ({
        ...current,
        review: current.review ?? { rating, body, status: "published", owner_reply: null, liked_item_ids: liked },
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
          {dishes.length > 0 && (
            <fieldset className="sf-review-likes">
              <legend>Món bạn thấy ngon <span>(không bắt buộc)</span></legend>
              <div>
                {dishes.map((dish) => {
                  const on = liked.includes(dish.ids[0]);
                  return (
                    <label key={dish.ids[0]} className={on ? "is-on" : undefined}>
                      <input type="checkbox" checked={on} onChange={() => toggleDish(dish.ids)} />
                      <span aria-hidden="true">{on ? "✓" : "+"}</span>{dish.name}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <textarea name="body" rows={2} maxLength={1000} aria-label="Nhận xét (không bắt buộc)" placeholder="Chia sẻ thêm về món ăn, đóng gói hay giao hàng (không bắt buộc)" />
          {error && <p className="sf-review-error" role="alert">{error}</p>}
          <button type="submit" disabled={sending}>{sending ? "Đang gửi…" : "Gửi đánh giá"}</button>
        </form>
      )}
    </section>
  );
}
