import type { ReactNode } from "react";

/** One colour per stage on every screen: orange waits for the store, blue in progress, green done, red cancelled. */
const tones: Record<string, string> = { pending: "ui-badge-warning", completed: "ui-badge-success", cancelled: "ui-badge-danger", rejected: "ui-badge-danger" };

export default function OrderBadge({ status, children }: { status: string; children: ReactNode }) {
  return <span className={`ui-badge ${tones[status] ?? "ui-badge-info"}`}>{children}</span>;
}

/** Whether the money is in. Not paid yet is normal for cash, so it stays grey. */
export function PaymentBadge({ status }: { status: string }) {
  if (status === "paid") return <span className="ui-badge ui-badge-success">Đã thanh toán</span>;
  if (status === "awaiting_payment") return <span className="ui-badge ui-badge-warning">Chờ xác nhận tiền</span>;
  return <span className="ui-badge">Chưa thanh toán</span>;
}
