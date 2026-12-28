import { groupDailyOrders, orderAxis, type DailyOrders } from "./overview-period";

const number = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
const weekdays = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Orders placed in the period, every state: a summary line and one column per day, week or month. */
export default function DailyOrdersChart({ days }: { days: readonly DailyOrders[] }) {
  const { unit, bars } = groupDailyOrders(days);
  const total = bars.reduce((sum, bar) => sum + bar.total, 0);
  if (!total) return <p className="mo-muted">Chưa có đơn hàng trong kỳ này.</p>;
  const busiest = bars.reduce((best, bar) => (bar.total > best.total ? bar : best));
  const axis = orderAxis(busiest.total);
  return (
    <>
      <dl className="mo-orders-summary">
        <div><dt>Tổng đơn</dt><dd>{number(total)}</dd></div>
        <div><dt>Trung bình mỗi ngày</dt><dd>{number(total / days.length)}</dd></div>
        <div><dt>{unit === "ngày" ? "Ngày" : unit === "tuần" ? "Tuần" : "Tháng"} nhiều đơn nhất</dt><dd>{unit === "tuần" ? `Từ ${busiest.label}` : busiest.label}</dd></div>
      </dl>
      <div className="mo-orders-chart" data-dense={bars.length > 7 || undefined}>
        <div className="mo-orders-axis" aria-hidden="true">
          {axis.ticks.map((tick) => <span key={tick} style={{ bottom: `${tick / axis.max * 100}%` }}>{number(tick)}</span>)}
        </div>
        <div className="mo-orders-grid" aria-hidden="true">
          {axis.ticks.map((tick) => <i key={tick} style={{ bottom: `${tick / axis.max * 100}%` }} />)}
        </div>
        <ol className="mo-orders-columns">
          {bars.map((bar) => (
            <li key={bar.key} title={`${bar.title}: ${number(bar.total)} đơn`}>
              <span className="mo-orders-plot">
                {bar.total > 0 && <span className="mo-orders-bar" style={{ height: `${bar.total / axis.max * 100}%` }}><b>{number(bar.total)}<span className="sr-only"> đơn</span></b></span>}
                {bar.total === 0 && <span className="sr-only">0 đơn</span>}
              </span>
              <small>{unit === "ngày" && <span>{weekdays[new Date(`${bar.key}T00:00:00Z`).getUTCDay()]}</span>}<time dateTime={bar.key}>{bar.label}</time></small>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
