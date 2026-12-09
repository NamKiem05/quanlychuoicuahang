"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { replyToReview, reportReview } from "../actions";

function SubmitButton({ label, pendingLabel, className }: { label: string; pendingLabel: string; className: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={pending}>{pending ? pendingLabel : label}</button>;
}

/**
 * The buttons under one review: reply (or edit / remove the reply) and report.
 * Only one panel is open at a time so the list stays short; the forms post to the server actions.
 */
export default function ReviewActions({ reviewId, reply, view, canReply, canReport, reasons }: {
  reviewId: string;
  reply: string | null;
  view: string;
  canReply: boolean;
  canReport: boolean;
  reasons: Record<string, string>;
}) {
  const [panel, setPanel] = useState<"reply" | "report" | null>(null);
  if (!canReply && !canReport) return null;

  return (
    <div className="mrv-actions">
      {panel === null && (
        <div className="mrv-action-row">
          {canReply && (reply ? (
            <>
              <button type="button" className="mrv-text-button" onClick={() => setPanel("reply")}>Sửa trả lời</button>
              <form action={replyToReview}>
                <input type="hidden" name="review_id" value={reviewId} />
                <input type="hidden" name="view" value={view} />
                <SubmitButton className="mrv-text-button is-danger" label="Xóa trả lời" pendingLabel="Đang xóa…" />
              </form>
            </>
          ) : (
            <button type="button" className="mrv-outline" onClick={() => setPanel("reply")}>Trả lời khách</button>
          ))}
          {canReport && <button type="button" className="mrv-text-button mrv-report-toggle" onClick={() => setPanel("report")}>Báo cáo vi phạm</button>}
        </div>
      )}

      {panel === "reply" && (
        <form action={replyToReview} className="mrv-panel">
          <input type="hidden" name="review_id" value={reviewId} />
          <input type="hidden" name="view" value={view} />
          <label className="mrv-field">
            <span>{reply ? "Sửa câu trả lời" : "Trả lời công khai"}</span>
            <textarea name="reply" rows={3} maxLength={1000} required defaultValue={reply ?? ""} autoFocus
              placeholder="Cảm ơn khách, hoặc giải thích và hướng khắc phục. Khách khác cũng đọc được câu trả lời này." />
          </label>
          <div className="mrv-panel-buttons">
            <SubmitButton className="mrv-primary" label={reply ? "Lưu câu trả lời" : "Đăng trả lời"} pendingLabel="Đang lưu…" />
            <button type="button" className="mrv-text-button" onClick={() => setPanel(null)}>Hủy</button>
          </div>
        </form>
      )}

      {panel === "report" && (
        <form action={reportReview} className="mrv-panel">
          <input type="hidden" name="review_id" value={reviewId} />
          <input type="hidden" name="view" value={view} />
          <fieldset className="mrv-reasons">
            <legend>Đánh giá này vi phạm vì</legend>
            {Object.entries(reasons).map(([value, label]) => (
              <label key={value}><input type="radio" name="reason" value={value} required /> {label}</label>
            ))}
          </fieldset>
          <label className="mrv-field">
            <span>Ghi chú cho GrowDesk <small>(bắt buộc khi chọn Lý do khác)</small></span>
            <textarea name="note" rows={2} maxLength={500} />
          </label>
          <p className="mrv-panel-hint">Chê món hoặc chấm ít sao không phải là vi phạm. GrowDesk chỉ ẩn đánh giá xúc phạm, spam, lộ thông tin cá nhân hoặc không phải của khách thật.</p>
          <div className="mrv-panel-buttons">
            <SubmitButton className="mrv-outline" label="Gửi báo cáo" pendingLabel="Đang gửi…" />
            <button type="button" className="mrv-text-button" onClick={() => setPanel(null)}>Hủy</button>
          </div>
        </form>
      )}
    </div>
  );
}
