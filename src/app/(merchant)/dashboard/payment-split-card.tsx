import Link from "next/link";
import { donutCenter as center, donutCircumference as circumference, donutLayout, donutRadius as radius } from "@/lib/donut-chart";
import { paymentSplitSegments, type PaymentSplit } from "@/lib/payment-split";
import { formatPrice } from "./data";

/**
 * Card under "Trạng thái đơn hàng" (right column of the revenue block): how the money of the last
 * days was paid, drawn like that card: a donut with leader-line labels, the total in the centre and
 * a list that carries every number, so the colours are never the only way to read it.
 * Hovering a segment or a list row lights up that part (CSS, overview-page.css).
 * Data: get_merchant_payment_split (202612250002).
 */
/** label: the dashboard's period; without it, the last split.days days. */
export default function PaymentSplitCard({ split, error, owner, label }: { split: PaymentSplit | null; error: boolean; owner: boolean; label?: string }) {
  const view = split ? paymentSplitSegments(split) : null;
  const days = split?.days ?? 7;
  const { segments, labels } = donutLayout((view?.segments ?? []).map((segment) => ({ ...segment, value: segment.amount })));

  return (
    <section className="merchant-order-distribution mo-pay" aria-labelledby="mo-pay-title">
      <header><h2 id="mo-pay-title">Tiền mặt và chuyển khoản</h2><small>{label ?? `${days} ngày gần nhất`}</small></header>
      {error || !view ? <p className="merchant-order-empty" role="alert">Chưa tải được dữ liệu thanh toán.</p>
        : view.total <= 0 ? <p className="merchant-order-empty">Chưa có đơn đã thanh toán trong {label ? "kỳ này" : `${days} ngày gần nhất`}.</p>
        : <>
          <div className="merchant-order-donut">
            <svg viewBox="0 0 380 250" role="img" aria-label={`Tiền đã thu ${formatPrice(view.total)}: ` + view.segments.map((segment) => `${segment.label} ${segment.percent}%`).join(", ")}>
              <g transform={`rotate(-90 ${center.x} ${center.y})`}>
                <circle className="merchant-order-donut-track" cx={center.x} cy={center.y} r={radius} />
                {segments.map((segment) => (
                  <circle key={segment.key} className={`merchant-order-donut-segment mo-pay-stroke is-${segment.key}`} data-group={segment.key} cx={center.x} cy={center.y} r={radius}
                    strokeDasharray={`${segment.dash} ${circumference}`} strokeDashoffset={-segment.offset}>
                    <title>{`${segment.label}: ${segment.percent}% · ${formatPrice(segment.amount)} · ${segment.orders.toLocaleString("vi-VN")} đơn`}</title>
                  </circle>
                ))}
              </g>
              {/* Centre: the total, swapped for the hovered part's amount. */}
              <g className="merchant-order-donut-center" data-center="all">
                <text className="merchant-order-donut-number mo-pay-money" x={center.x} y={center.y + 2} textAnchor="middle">{formatPrice(view.total)}</text>
                <text className="merchant-order-donut-unit" x={center.x} y={center.y + 20} textAnchor="middle">đã thu · {view.orders.toLocaleString("vi-VN")} đơn</text>
              </g>
              {view.segments.map((segment) => (
                <g key={segment.key} className="merchant-order-donut-center" data-center={segment.key} aria-hidden="true">
                  <text className="merchant-order-donut-number mo-pay-money" x={center.x} y={center.y + 2} textAnchor="middle">{formatPrice(segment.amount)}</text>
                  <text className="merchant-order-donut-unit" x={center.x} y={center.y + 20} textAnchor="middle">{segment.label.toLowerCase()} · {segment.percent}%</text>
                </g>
              ))}
              {labels.map((label) => (
                <g key={label.key} className={`merchant-order-callout mo-pay-callout is-${label.key}`} data-group={label.key}>
                  <path d={label.leader} />
                  <circle cx={label.end.x} cy={label.end.y} r="2.5" />
                  <text x={label.textX} y={label.end.y - 3} textAnchor={label.right ? "start" : "end"}>{label.label}</text>
                  <text className="merchant-order-callout-value" x={label.textX} y={label.end.y + 12} textAnchor={label.right ? "start" : "end"}>
                    {label.orders.toLocaleString("vi-VN")} đơn · {label.percent}%
                  </text>
                </g>
              ))}
            </svg>
          </div>
          <ul className="merchant-order-legend mo-pay-legend">
            {view.segments.map((segment) => (
              <li key={segment.key} data-group={segment.key} tabIndex={0}>
                <span className={`merchant-order-swatch mo-pay-swatch is-${segment.key}`} aria-hidden="true" />
                <span className="mo-pay-label">{segment.label}<small>{segment.orders.toLocaleString("vi-VN")} đơn</small></span>
                <span className="merchant-order-count">{formatPrice(segment.amount)}</span>
                <span className="merchant-order-share">{segment.percent}%</span>
              </li>
            ))}
          </ul>
        </>}
      <p className="mo-pay-note">Tiền đã thu, không tính đơn hủy.{owner && <> <Link href="/dashboard/end-of-day">Báo cáo cuối ngày →</Link></>}</p>
    </section>
  );
}
