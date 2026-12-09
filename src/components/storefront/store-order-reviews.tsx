"use client";

import { useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { OrderItem, TrackedOrder } from "@/app/(storefront)/track-order/tracked-order-card";

const ratingWords = ["", "Không hài lòng", "Chưa hài lòng", "Bình thường", "Ngon", "Rất ngon"];

// Reviews go live at once (migration 202612090009); "hidden" means GrowDesk removed it for breaking the rules.
const reviewStateText = (status: NonNullable<OrderItem["review_status"]>) => status === "hidden"
  ? "Đánh giá đã được gửi."
  : "Cảm ơn bạn! Đánh giá đã được đăng.";

/** One dish of a completed order: five tappable stars, an optional comment, then create_guest_review. */
function ReviewItem({ order, phone, item, onChange }: {
  order: TrackedOrder;
  phone: string;
  item: OrderItem;
  onChange: (update: (current: TrackedOrder) => TrackedOrder) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [rating, setRating] = useState(0);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating) {
      setError("Hãy chọn số sao cho món này.");
      return;
    }
    setError("");
    setSending(true);
    const body = String(new FormData(event.currentTarget).get("body") ?? "").trim();
    try {
      const { error: rpcError } = await supabase.rpc("create_guest_review", {
        requested_public_code: order.public_code,
        requested_customer_phone: phone,
        requested_order_item_id: item.order_item_id,
        requested_rating: rating,
        requested_body: body,
      });
      if (rpcError) {
        // 23505: this dish was already reviewed (another tab or device).
        if (rpcError.code === "23505") {
          onChange((current) => ({ ...current, items: current.items.map((line) => line.order_item_id === item.order_item_id ? { ...line, review_status: "published" } : line) }));
          return;
        }
        setError("Chưa gửi được đánh giá. Hãy thử lại sau ít phút.");
        return;
      }
      onChange((current) => ({ ...current, items: current.items.map((line) => line.order_item_id === item.order_item_id ? { ...line, review_status: "published" } : line) }));
    } catch {
      setError("Chưa gửi được đánh giá. Hãy kiểm tra kết nối mạng rồi thử lại.");
    } finally {
      setSending(false);
    }
  }

  return (
    <li className="sf-review-item">
      <b className="sf-review-dish">{item.name}</b>
      {item.review_status ? <p className="sf-review-state" role="status">{reviewStateText(item.review_status)}</p> : (
        <form onSubmit={submit}>
          <fieldset className="sf-review-stars">
            <legend className="sf-visually-hidden">Số sao cho {item.name}</legend>
            {[1, 2, 3, 4, 5].map((value) => (
              <label key={value} className={value <= rating ? "is-on" : undefined}>
                <input type="radio" name="rating" value={value} checked={rating === value} onChange={() => { setRating(value); setError(""); }} />
                <span aria-hidden="true">★</span>
                <span className="sf-visually-hidden">{value} sao, {ratingWords[value]}</span>
              </label>
            ))}
            <small aria-hidden="true">{rating ? ratingWords[rating] : "Chọn số sao"}</small>
          </fieldset>
          <textarea name="body" rows={2} maxLength={1000} aria-label={`Nhận xét về ${item.name} (không bắt buộc)`} placeholder="Món có hợp khẩu vị của bạn không? (không bắt buộc)" />
          {error && <p className="sf-review-error" role="alert">{error}</p>}
          <button type="submit" disabled={sending}>{sending ? "Đang gửi…" : "Gửi đánh giá"}</button>
        </form>
      )}
    </li>
  );
}

/** "Đánh giá món" card on a completed order: one form per dish not reviewed yet. */
export default function StoreOrderReviews({ order, phone, onChange }: {
  order: TrackedOrder;
  phone: string;
  onChange: (update: (current: TrackedOrder) => TrackedOrder) => void;
}) {
  const waiting = order.items.filter((item) => !item.review_status).length;
  return (
    <section className="sf-od-card sf-review-card" aria-labelledby="sf-review-title">
      <h3 id="sf-review-title">Đánh giá món</h3>
      <p className="sf-review-intro">{waiting ? "Món ăn thế nào? Đánh giá của bạn được đăng ngay và giúp khách khác chọn món." : "Cảm ơn bạn đã đánh giá các món trong đơn này."}</p>
      <ul>
        {order.items.map((item) => <ReviewItem key={item.order_item_id} order={order} phone={phone} item={item} onChange={onChange} />)}
      </ul>
    </section>
  );
}
