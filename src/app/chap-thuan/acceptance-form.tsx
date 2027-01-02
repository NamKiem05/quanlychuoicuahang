"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { recordLegalDecision } from "@/lib/legal/acceptance-actions";

/**
 * The decision itself: an unticked checkbox the person must tick, then an explicit button. Declining
 * is recorded too; the dashboard stays closed until the person accepts.
 */
export default function AcceptanceForm({ versionIds, statement, destination }: { versionIds: string[]; statement: string; destination: string }) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<null | "accepted" | "declined">(null);
  const [error, setError] = useState("");
  const [declined, setDeclined] = useState(false);

  async function decide(decision: "accepted" | "declined") {
    if (decision === "accepted" && !checked) {
      setError("Hãy đánh dấu ô xác nhận trước khi đồng ý.");
      return;
    }
    setBusy(decision);
    setError("");
    const result = await recordLegalDecision({ versionIds, decision }).catch(() => ({ ok: false as const, error: "Chưa ghi nhận được. Kiểm tra kết nối mạng rồi thử lại." }));
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      // A newer version may have just taken effect: reload to show it.
      router.refresh();
      return;
    }
    if (decision === "accepted") router.replace(destination);
    else setDeclined(true);
  }

  if (declined) {
    return (
      <div className="ct-declined" role="status">
        <b>Bạn đã chọn không đồng ý.</b>
        <p>Bạn chưa thể sử dụng trang quản lý cho tới khi đồng ý với các văn bản trên. Dữ liệu cửa hàng vẫn được giữ nguyên. Nếu có câu hỏi về nội dung, hãy gửi yêu cầu hỗ trợ cho chúng tôi.</p>
        <button type="button" className="ct-button" onClick={() => { setDeclined(false); setChecked(false); }}>Xem lại và đồng ý</button>
      </div>
    );
  }

  return (
    <div className="ct-form">
      <label className="ct-consent">
        <input type="checkbox" checked={checked} aria-invalid={Boolean(error) && !checked} onChange={(event) => { setChecked(event.target.checked); setError(""); }} />
        <span>{statement}</span>
      </label>
      {error && <p className="ct-form-error" role="alert">{error}</p>}
      <div className="ct-actions">
        <button type="button" className="ct-button is-primary" disabled={busy !== null} onClick={() => void decide("accepted")}>
          {busy === "accepted" ? "Đang ghi nhận…" : "Đồng ý và tiếp tục"}
        </button>
        <button type="button" className="ct-button" disabled={busy !== null} onClick={() => void decide("declined")}>
          {busy === "declined" ? "Đang ghi nhận…" : "Không đồng ý"}
        </button>
      </div>
    </div>
  );
}
