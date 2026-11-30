import Link from "next/link";
import type { StorePlanUsage } from "@/lib/merchant-billing";
import "./plan-usage.css";

const WARN_AT = 0.8;

/**
 * Store overview card: usage against the current plan's limits. Rows without a limit are left
 * out; amber from 80%, red when the limit is reached (the database then refuses new items).
 */
export default function PlanUsage({ usage, planName, owner }: { usage: StorePlanUsage; planName: string; owner: boolean }) {
  const rows = [
    { label: "Món trong thực đơn", used: usage.product_count, limit: usage.product_limit, full: "Không thêm được món mới" },
    { label: "Nhân viên", used: usage.staff_count, limit: usage.staff_limit, full: "Không mời thêm nhân viên được" },
    { label: "Đơn trong tháng này", used: usage.monthly_order_count, limit: usage.monthly_order_limit, full: "Khách không đặt được đơn mới tới hết tháng" },
  ].filter((row): row is typeof row & { limit: number } => row.limit !== null);
  if (!rows.length) return null;
  const anyFull = rows.some((row) => row.used >= row.limit);
  return (
    <section className={`plan-usage${anyFull ? " is-full" : ""}`} aria-labelledby="plan-usage-title">
      <header>
        <div><h2 id="plan-usage-title">Mức sử dụng gói</h2><p>{planName}</p></div>
        {owner && <Link href="/merchant-plan">{anyFull ? "Nâng cấp gói" : "Xem các gói"} →</Link>}
      </header>
      <ul>
        {rows.map((row) => {
          const ratio = row.limit === 0 ? 1 : Math.min(1, row.used / row.limit);
          const level = row.used >= row.limit ? "full" : ratio >= WARN_AT ? "warn" : "ok";
          return (
            <li key={row.label} data-level={level}>
              <div><span>{row.label}</span><b>{row.used.toLocaleString("vi-VN")} / {row.limit.toLocaleString("vi-VN")}</b></div>
              <span className="plan-usage-bar" role="progressbar" aria-label={row.label} aria-valuemin={0} aria-valuemax={row.limit} aria-valuenow={Math.min(row.used, row.limit)}>
                <i style={{ width: `${Math.round(ratio * 100)}%` }} />
              </span>
              {level === "full" && <small>{row.full}.</small>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
