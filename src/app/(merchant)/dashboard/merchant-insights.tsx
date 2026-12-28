import Link from "next/link";
import StatCard from "@/components/ui/stat-card";
import { formatPrice } from "./data";
import "./merchant-insights.css";

/*
 * "Phân tích 30 ngày gần nhất" on the store dashboard, from get_merchant_insights (migration
 * 202612010011). Colours were checked with the dataviz palette validator: the busy-hours ramp is one
 * hue, light to dark (light end 2.08:1 on white); the mix bars use blue/orange/green/ochre (all pairs,
 * worst CVD ΔE 9.0) and always carry text labels.
 */

export type MerchantInsights = {
  days: number;
  orders: number;
  sold_orders: number;
  paid_orders: number;
  paid_revenue_vnd: number;
  average_order_vnd: number;
  cancelled_orders: number;
  cancellation_reasons: { reason: string; orders: number }[];
  busy_hours: { weekday: number; hour: number; orders: number }[];
  fulfillment: Record<string, number>;
  payment: Record<string, number>;
  confirm_minutes_median: number | null;
  complete_minutes_median: number | null;
  customers: number;
  new_customers: number;
  returning_customers: number;
  slow_products: string[];
  promotion_orders: number;
  promotion_discount_vnd: number;
  promotion_revenue_vnd: number;
};

const number = new Intl.NumberFormat("vi-VN");
const percent = (part: number, whole: number) => whole > 0 ? `${(part * 100 / whole).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%` : "—";
const weekdays = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
const shortWeekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const hours = Array.from({ length: 18 }, (_, index) => index + 6); // 6h–23h; earlier orders are folded into 6h.
const ramp = ["#8fb5f6", "#6798ee", "#437ce0", "#2a5fc6", "#1b4596"];
// One colour per payment way: four, so no two of them share one.
const mixColors = ["#216cdb", "#f47230", "#00a383", "#8d6a12"];
const fulfillmentLabels: Record<string, string> = { delivery: "Giao hàng", pickup: "Nhận tại quán", dine_in: "Tại bàn" };
const paymentLabels: Record<string, string> = { cash_on_pickup: "Tiền mặt tại quán", cash_on_delivery: "Tiền mặt khi giao", bank_transfer: "Chuyển khoản", pay_at_counter: "Trả tại quầy" };

function duration(minutes: number | null) {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  if (minutes < 1) return "< 1 phút";
  if (minutes < 60) return `${Math.round(minutes)} phút`;
  const hoursPart = Math.floor(minutes / 60);
  const rest = Math.round(minutes - hoursPart * 60);
  return rest ? `${hoursPart} giờ ${rest} phút` : `${hoursPart} giờ`;
}

function MixBar({ title, values, labels }: { title: string; values: Record<string, number>; labels: Record<string, string> }) {
  // Colour follows the entity (fixed key order in labels), never its rank.
  const color = (key: string) => mixColors[Math.max(0, Object.keys(labels).indexOf(key)) % mixColors.length];
  const entries = Object.entries(values).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  return (
    <div className="merchant-insight-mix">
      <h4>{title}</h4>
      {!total ? <p className="merchant-insight-empty">Chưa có đơn.</p> : <>
        <div className="merchant-insight-mix-bar" role="img" aria-label={entries.map(([key, count]) => `${labels[key] ?? key} ${count} đơn`).join(", ")}>
          {entries.map(([key, count]) => (
            <span key={key} style={{ flexGrow: count, backgroundColor: color(key) }} title={`${labels[key] ?? key}: ${number.format(count)} đơn (${percent(count, total)})`} />
          ))}
        </div>
        <ul>
          {entries.map(([key, count]) => (
            <li key={key}><i style={{ backgroundColor: color(key) }} aria-hidden="true" />{labels[key] ?? key}<b>{number.format(count)}</b><small>{percent(count, total)}</small></li>
          ))}
        </ul>
      </>}
    </div>
  );
}

/** label: the dashboard's period ("21/12/2026 – 27/12/2026"); without it, the last data.days days. */
export default function MerchantInsights({ data, error, label }: { data: MerchantInsights | null; error: boolean; label?: string }) {
  if (error || !data) {
    return (
      <section className="merchant-insights" aria-labelledby="merchant-insights-title">
        <header className="ui-card-head"><h2 id="merchant-insights-title">Phân tích vận hành</h2></header>
        <p className="ui-empty" role="alert">Chưa tải được phân tích. Vui lòng tải lại trang.</p>
      </section>
    );
  }

  // Busy hours: weekday × hour, earlier than 6h counted in the 6h column.
  const grid = new Map<string, number>();
  for (const cell of data.busy_hours) {
    const key = `${cell.weekday}:${Math.max(6, cell.hour)}`;
    grid.set(key, (grid.get(key) ?? 0) + cell.orders);
  }
  const busiest = Math.max(0, ...grid.values());
  const peak = [...grid.entries()].sort((a, b) => b[1] - a[1])[0];
  const peakLabel = peak && peak[1] > 0 ? (() => {
    const [weekday, hour] = peak[0].split(":").map(Number);
    return `${weekdays[weekday - 1]}, ${hour}h–${hour + 1}h · ${number.format(peak[1])} đơn`;
  })() : null;
  const step = (count: number) => count <= 0 ? -1 : Math.min(ramp.length - 1, Math.floor((count / Math.max(1, busiest)) * ramp.length - 1e-9));
  const cancelRate = percent(data.cancelled_orders, data.orders);
  const span = label ? "kỳ này" : `${data.days} ngày qua`;
  const reasonTop = Math.max(1, ...data.cancellation_reasons.map((reason) => reason.orders));

  return (
    <section className="merchant-insights" aria-labelledby="merchant-insights-title">
      <header className="ui-card-head">
        <div><h2 id="merchant-insights-title">Phân tích vận hành</h2><p>{label ?? `${data.days} ngày gần nhất`} · theo ngày đặt đơn, giờ Việt Nam</p></div>
      </header>

      <div className="ui-stats">
        <StatCard label="Giá trị trung bình mỗi đơn" value={data.paid_orders ? formatPrice(data.average_order_vnd) : "—"} note={`${number.format(data.paid_orders)} đơn đã thanh toán`} />
        <StatCard label="Tỷ lệ hủy đơn" value={cancelRate} tone={data.orders && data.cancelled_orders / data.orders >= 0.1 ? "warning" : undefined}
          note={`${number.format(data.cancelled_orders)} / ${number.format(data.orders)} đơn bị hủy hoặc từ chối`} />
        <StatCard label="Thời gian xác nhận đơn" value={duration(data.confirm_minutes_median)} note="Mức thường gặp, từ lúc khách đặt" />
        <StatCard label="Thời gian hoàn tất đơn" value={duration(data.complete_minutes_median)} note="Mức thường gặp, từ lúc đặt đến khi xong" />
      </div>

      <div className="merchant-insight-grid">
        <section className="ui-card merchant-insight-card merchant-insight-heatmap-card" aria-labelledby="busy-hours-title">
          <header><h3 id="busy-hours-title">Giờ cao điểm</h3>{peakLabel && <p>Đông nhất: <b>{peakLabel}</b></p>}</header>
          {!data.orders ? <p className="merchant-insight-empty">Chưa có đơn trong {span}.</p> : <>
            <div className="merchant-insight-heatmap-scroll">
              <table className="merchant-insight-heatmap">
                <caption className="sr-only">Số đơn theo thứ trong tuần và giờ trong ngày</caption>
                <thead><tr><th scope="col"><span className="sr-only">Thứ</span></th>{hours.map((hour) => <th key={hour} scope="col">{hour % 3 === 0 ? `${hour}h` : <span className="sr-only">{hour}h</span>}</th>)}</tr></thead>
                <tbody>
                  {shortWeekdays.map((label, dayIndex) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      {hours.map((hour) => {
                        const count = grid.get(`${dayIndex + 1}:${hour}`) ?? 0;
                        const level = step(count);
                        return (
                          <td key={hour} data-level={level} style={level >= 0 ? { backgroundColor: ramp[level] } : undefined}
                            title={`${weekdays[dayIndex]}, ${hour}h–${hour + 1}h: ${number.format(count)} đơn`}>
                            <span className="sr-only">{number.format(count)}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="merchant-insight-ramp" aria-hidden="true"><span>Ít</span>{ramp.map((color) => <i key={color} style={{ backgroundColor: color }} />)}<span>Nhiều đơn</span></div>
          </>}
        </section>

        <section className="ui-card merchant-insight-card" aria-labelledby="cancel-reasons-title">
          <header><h3 id="cancel-reasons-title">Lý do hủy đơn</h3><p>{number.format(data.cancelled_orders)} đơn</p></header>
          {!data.cancellation_reasons.length ? <p className="merchant-insight-empty">Không có đơn bị hủy. Tốt lắm!</p> : (
            <ol className="merchant-insight-reasons">
              {data.cancellation_reasons.map((reason) => (
                <li key={reason.reason}>
                  <span>{reason.reason}</span><b>{number.format(reason.orders)}</b>
                  <i aria-hidden="true"><em style={{ width: `${reason.orders * 100 / reasonTop}%` }} /></i>
                </li>
              ))}
            </ol>
          )}
          <Link className="merchant-insight-link" href="/dashboard/orders?filter_status=cancelled">Xem đơn đã hủy</Link>
        </section>
      </div>

      <div className="merchant-insight-grid is-three">
        <section className="ui-card merchant-insight-card" aria-labelledby="order-mix-title">
          <header><h3 id="order-mix-title">Cách nhận và thanh toán</h3><p>{number.format(data.sold_orders)} đơn không bị hủy</p></header>
          <MixBar title="Cách nhận món" values={data.fulfillment} labels={fulfillmentLabels} />
          <MixBar title="Cách thanh toán" values={data.payment} labels={paymentLabels} />
        </section>

        <section className="ui-card merchant-insight-card" aria-labelledby="customers-title">
          <header><h3 id="customers-title">Khách hàng</h3><p>{number.format(data.customers)} khách đã đặt</p></header>
          <MixBar title="Khách mới và khách quay lại" values={{ returning: data.returning_customers, new: data.new_customers }}
            labels={{ returning: "Khách quay lại", new: "Khách mới" }} />
          <p className="merchant-insight-note">Khách quay lại: đã từng đặt trước {span}. Mỗi số điện thoại là một khách.</p>
        </section>

        <section className="ui-card merchant-insight-card" aria-labelledby="menu-insight-title">
          <header><h3 id="menu-insight-title">Thực đơn và khuyến mãi</h3></header>
          <h4>Món chưa bán được trong {label ? "kỳ này" : `${data.days} ngày`}</h4>
          {!data.slow_products.length ? <p className="merchant-insight-empty">Món nào cũng đã có người đặt.</p> : (
            <ul className="merchant-insight-slow">{data.slow_products.map((name) => <li key={name}>{name}</li>)}</ul>
          )}
          <h4>Mã khuyến mãi</h4>
          {!data.promotion_orders ? <p className="merchant-insight-empty">Chưa có đơn dùng mã khuyến mãi.</p> : (
            <dl className="merchant-insight-promo">
              <div><dt>Đơn dùng mã</dt><dd>{number.format(data.promotion_orders)}</dd></div>
              <div><dt>Tiền đã giảm</dt><dd>{formatPrice(data.promotion_discount_vnd)}</dd></div>
              <div><dt>Doanh thu từ các đơn này</dt><dd>{formatPrice(data.promotion_revenue_vnd)}</dd></div>
            </dl>
          )}
          <Link className="merchant-insight-link" href="/dashboard/menu">Quản lý thực đơn</Link>
        </section>
      </div>
    </section>
  );
}
