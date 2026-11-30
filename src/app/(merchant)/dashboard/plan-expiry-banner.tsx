import Link from "next/link";
import "./plan-expiry-banner.css";

const REMIND_MS = 3 * 24 * 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat("vi-VN", { timeStyle: "short", dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

/** "2 ngày 5 giờ", "5 giờ", "40 phút" — rounded down, never "0 phút". */
function timeLeft(ms: number) {
  const minutes = Math.max(1, Math.floor(ms / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  if (hours > 0) return `${hours} giờ`;
  return `${minutes} phút`;
}

/** Milliseconds until the end of paid time, or null when it is not within the reminder window. */
export function planEndsWithin(accessUntil: string | null | undefined) {
  if (!accessUntil) return null;
  const left = new Date(accessUntil).getTime() - Date.now();
  return Number.isFinite(left) && left > 0 && left <= REMIND_MS ? left : null;
}

/**
 * Owner banner while the plan (or trial) ends within 3 days. The same stages are also sent as
 * notices by send_plan_expiry_reminders (migration 202612010001).
 */
export default function PlanExpiryBanner({ accessUntil, msLeft, isTrial }: { accessUntil: string; msLeft: number; isTrial: boolean }) {
  const urgent = msLeft <= 24 * 60 * 60 * 1000;
  return (
    <div className={`plan-expiry-banner${urgent ? " is-urgent" : ""}`} role="status">
      <span className="plan-expiry-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9 2h6" /></svg>
      </span>
      <div>
        <b>{isTrial ? "Thời gian dùng thử" : "Gói dịch vụ"} còn {timeLeft(msLeft)}</b>
        <p>Hết hạn lúc {dateFormat.format(new Date(accessUntil))}. Sau thời điểm này cửa hàng sẽ tạm ngưng nhận đơn mới; dữ liệu vẫn được giữ nguyên.</p>
      </div>
      <Link href="/merchant-plan">{isTrial ? "Chọn gói" : "Gia hạn ngay"}</Link>
    </div>
  );
}
