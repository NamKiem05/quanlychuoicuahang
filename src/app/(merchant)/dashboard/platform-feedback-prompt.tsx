"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import "./platform-feedback-prompt.css";

type View = "hidden" | "ask" | "done";
const starWords = ["", "Rất tệ", "Chưa tốt", "Tạm được", "Tốt", "Rất tốt"];

/**
 * Asks the store owner to rate GrowDesk (1–5 stars + optional comment), on the store overview only.
 * The database decides when (202612140009): 3 days after first becoming an owner, again 3 days after
 * each "Để sau", at most 3 times, never after a rating.
 */
export default function PlatformFeedbackPrompt({ storeId }: { storeId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const onOverview = usePathname() === "/dashboard";
  const [view, setView] = useState<View>("hidden");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!onOverview) return;
    let active = true;
    void supabase.rpc("platform_feedback_due").then(({ data }) => { if (active && data === true) setView("ask"); });
    return () => { active = false; };
  }, [supabase, onOverview]);

  useEffect(() => {
    if (view !== "done") return;
    const timer = window.setTimeout(() => setView("hidden"), 5000);
    return () => window.clearTimeout(timer);
  }, [view]);

  if (view === "hidden" || !onOverview) return null;
  if (view === "done") return <p className="platform-feedback is-done" role="status">Cảm ơn bạn đã đánh giá GrowDesk! Góp ý của bạn giúp chúng tôi làm phần mềm tốt hơn.</p>;

  async function later() {
    setView("hidden");
    await supabase.rpc("snooze_platform_feedback");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (rating < 1) { setError("Hãy chọn số sao trước khi gửi."); return; }
    setBusy(true);
    setError("");
    const { error: failed } = await supabase.rpc("submit_platform_feedback", { p_store: storeId, p_rating: rating, p_comment: comment.trim() });
    setBusy(false);
    if (failed) { setError("Chưa gửi được đánh giá. Bạn hãy thử lại sau ít phút."); return; }
    setView("done");
  }

  const low = rating > 0 && rating <= 3;
  return (
    <form className="platform-feedback" onSubmit={submit} aria-labelledby="platform-feedback-title">
      <span className="platform-feedback-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" fill="currentColor" /></svg>
      </span>
      <div className="platform-feedback-body">
        <b id="platform-feedback-title">Bạn thấy GrowDesk thế nào?</b>
        <p>Chấm điểm phần mềm giúp chúng tôi biết cần cải thiện gì cho quán của bạn.</p>
        <div className="platform-feedback-stars" role="radiogroup" aria-label="Số sao">
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} sao: ${starWords[value]}`}
              className={value <= rating ? "is-on" : undefined} onClick={() => { setRating(value); setError(""); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" /></svg>
            </button>
          ))}
          {rating > 0 && <span className="platform-feedback-word">{starWords[rating]}</span>}
        </div>
        {rating > 0 && (
          <label className="platform-feedback-comment">
            <span>{low ? "Điều gì chưa tốt? Chúng tôi sẽ ưu tiên cải thiện." : "Bạn thích điều gì nhất? (không bắt buộc)"}</span>
            <textarea value={comment} onChange={(event) => setComment(event.target.value.slice(0, 1000))} rows={3} maxLength={1000}
              placeholder={low ? "Ví dụ: in hóa đơn chậm, khó thêm món…" : "Ví dụ: nhận đơn nhanh, dễ dùng…"} />
          </label>
        )}
        {error && <p className="platform-feedback-error" role="alert">{error}</p>}
      </div>
      <div className="platform-feedback-actions">
        {rating > 0 && <button type="submit" className="is-primary" disabled={busy}>{busy ? "Đang gửi…" : "Gửi đánh giá"}</button>}
        <button type="button" disabled={busy} onClick={() => void later()}>Để sau</button>
      </div>
    </form>
  );
}
