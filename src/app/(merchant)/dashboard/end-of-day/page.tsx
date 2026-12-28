import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { fulfillmentLabels, maxShifts, paymentGroupLabels, paymentKey, paymentMethods } from "@/lib/day-report";
import { formatPrice } from "../data";
import { saveReportShifts } from "./actions";
import { loadDayReport } from "./report-data";
import "./end-of-day.css";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";

export const metadata: Metadata = { title: "Báo cáo cuối ngày | GrowDesk" };

const messages: Record<string, { text: string; tone: "success" | "error" }> = {
  "shifts-saved": { text: "Đã lưu các ca làm việc.", tone: "success" },
  "shifts-failed": { text: "Chưa lưu được các ca. Hãy thử lại.", tone: "error" },
  "shifts-migration": { text: "Cần chạy migration 202612040005_store_day_report.sql trước khi lưu ca.", tone: "error" },
  "shifts-owner-required": { text: "Chỉ chủ quán được sửa các ca.", tone: "error" },
};
const dayTitle = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const methodLabels: Record<string, string> = Object.fromEntries(paymentMethods.map((method) => [method.key, method.label]));
const percent = (part: number, whole: number) => whole > 0 ? Math.round(part * 100 / whole) : 0;

type Search = { date?: string; message?: string; detail?: string };

export default async function EndOfDayPage({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams;
  const result = await loadDayReport(query.date);
  if (result.status === "no-store") redirect("/dashboard");
  if (result.status === "forbidden") {
    return <main className="admin-content ui-page eod-page"><section className="ui-card"><div className="ui-empty"><b>Chỉ chủ quán xem được báo cáo cuối ngày</b><p>Báo cáo có số liệu tiền của quán. Hãy liên hệ chủ quán nếu bạn cần số liệu.</p><Link className="ui-btn" href="/dashboard">Về tổng quan</Link></div></section></main>;
  }
  const { day } = result;
  const title = dayTitle.format(new Date(`${day.day}T12:00:00+07:00`)).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"));
  const notice = query.message === "shifts-invalid" ? { text: String(query.detail ?? "Các ca chưa hợp lệ.").slice(0, 200), tone: "error" as const } : messages[query.message ?? ""];

  const head = (
    <header className="ui-page-head">
      <div>
        <h1>Báo cáo cuối ngày</h1>
        <p className="ui-page-meta">{title}{day.day === day.today ? " (hôm nay)" : ""}</p>
      </div>
      <div className="ui-page-actions">
        {day.day !== day.today && <Link className="ui-btn ui-btn-ghost" href="/dashboard/end-of-day">Hôm nay</Link>}
        <nav className="eod-days" aria-label="Chọn ngày">
          <Link className="ui-btn ui-btn-icon" href={`/dashboard/end-of-day?date=${day.previous}`} aria-label="Ngày trước"><SidebarIcon name="arrowLeft" /></Link>
          {/* key: the date box is uncontrolled, so the arrows must give it a new form to show the new day. */}
          <form key={day.day} method="get" action="/dashboard/end-of-day">
            <input className="ui-input" type="date" name="date" defaultValue={day.day} max={day.today} aria-label="Ngày báo cáo" required />
            <button type="submit" className="ui-btn">Xem</button>
          </form>
          {day.next ? <Link className="ui-btn ui-btn-icon" href={`/dashboard/end-of-day?date=${day.next}`} aria-label="Ngày sau"><SidebarIcon name="arrowRight" /></Link>
            : <span className="ui-btn ui-btn-icon" aria-disabled="true" aria-label="Chưa có ngày sau"><SidebarIcon name="arrowRight" /></span>}
        </nav>
        {result.status === "ok" && <a className="ui-btn ui-btn-primary" href={`/dashboard/end-of-day/export?date=${day.day}`} download><SidebarIcon name="download" />Xuất Excel</a>}
      </div>
    </header>
  );

  if (result.status !== "ok") {
    return <main className="admin-content ui-page eod-page">{head}<p className="ui-alert ui-alert-danger" role="alert">{result.status === "too-many"
      ? "Ngày này có hơn 5.000 đơn, vượt giới hạn của báo cáo. Hãy liên hệ hỗ trợ."
      : "Chưa tải được số liệu báo cáo. Vui lòng tải lại trang."}</p></main>;
  }
  const { report, shifts, migrationReady } = result;
  const busiestHour = Math.max(1, ...report.hours.map((hour) => hour.amount));
  const activeHours = report.hours.map((hour, index) => ({ ...hour, index })).filter((hour) => hour.orders > 0);
  const firstHour = activeHours.length ? Math.max(0, activeHours[0].index - 1) : 6;
  const lastHour = activeHours.length ? Math.min(23, activeHours.at(-1)!.index + 1) : 22;
  const shownHours = report.hours.slice(firstHour, lastHour + 1).map((hour, offset) => ({ ...hour, index: firstHour + offset }));
  const topDish = Math.max(1, ...report.dishes.map((dish) => dish.amount));

  return (
    <main className="admin-content ui-page eod-page">
      {head}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      {!migrationReady && <p className="ui-alert ui-alert-warning" role="alert"><span>Chưa chạy migration <code>202612040005_store_day_report.sql</code>: báo cáo chưa chia theo ca và chưa tách tiền bàn thành tiền mặt hay chuyển khoản.</span></p>}

      <section className="ui-stats" aria-label="Tổng kết tiền">
        <StatCard isKey label="Tổng tiền đã thu" value={formatPrice(report.total.amount)} note={<>{report.total.orders.toLocaleString("vi-VN")} đơn · trung bình {formatPrice(report.average)}</>} />
        <StatCard label="Tiền mặt" value={formatPrice(report.groups.cash.amount)} note={<>{report.groups.cash.orders} đơn · {percent(report.groups.cash.amount, report.total.amount)}% tổng thu</>} />
        <StatCard label="Chuyển khoản" value={formatPrice(report.groups.transfer.amount)} note={<>{report.groups.transfer.orders} đơn · {percent(report.groups.transfer.amount, report.total.amount)}% tổng thu</>} />
        {report.groups.unknown.orders > 0
          ? <StatCard label="Tại bàn · chưa ghi cách trả" value={formatPrice(report.groups.unknown.amount)} note={<>{report.groups.unknown.orders} đơn thu trước khi có lựa chọn tiền mặt / chuyển khoản</>} />
          : <StatCard label="Giảm giá · phí giao" value={formatPrice(report.discount)} note={<>Phí giao hàng đã thu {formatPrice(report.deliveryFees)}</>} />}
      </section>

      <div className="eod-grid">
        <section className="ui-card" aria-labelledby="eod-shifts-title">
          <header className="ui-card-head">
            <div><h2 id="eod-shifts-title">Theo ca</h2><p>{shifts.length ? `${shifts.length} ca của quán` : "Quán chưa khai báo ca"}</p></div>
            <a href="#shift-settings">{shifts.length ? "Sửa ca" : "Khai báo ca"}</a>
          </header>
          {!report.shifts.length ? (
            <p className="ui-note">Khai báo các ca (ví dụ Ca sáng 06:00–14:00, Ca chiều 14:00–22:00) để xem tiền thu của từng ca.</p>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table eod-table">
                <thead><tr><th scope="col">Ca</th><th scope="col" className="ui-num">Đơn</th><th scope="col" className="ui-num">Tiền mặt</th><th scope="col" className="ui-num">Chuyển khoản</th>{report.groups.unknown.orders > 0 && <th scope="col" className="ui-num">Chưa ghi</th>}<th scope="col" className="ui-num">Tổng</th></tr></thead>
                <tbody>
                  {report.shifts.map((shift) => (
                    <tr key={shift.name} className={shift.start ? undefined : "is-outside"}>
                      <th scope="row"><b>{shift.name}</b>{shift.start && <small>{shift.start}–{shift.end}</small>}</th>
                      <td className="ui-num">{shift.orders}</td>
                      <td className="ui-num">{formatPrice(shift.cash)}</td>
                      <td className="ui-num">{formatPrice(shift.transfer)}</td>
                      {report.groups.unknown.orders > 0 && <td className="ui-num">{formatPrice(shift.unknown)}</td>}
                      <td className="ui-num"><strong>{formatPrice(shift.amount)}</strong></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th scope="row">Cả ngày</th><td className="ui-num">{report.total.orders}</td><td className="ui-num">{formatPrice(report.groups.cash.amount)}</td><td className="ui-num">{formatPrice(report.groups.transfer.amount)}</td>{report.groups.unknown.orders > 0 && <td className="ui-num">{formatPrice(report.groups.unknown.amount)}</td>}<td className="ui-num"><strong>{formatPrice(report.total.amount)}</strong></td></tr></tfoot>
              </table>
            </div>
          )}
        </section>

        <section className="ui-card" aria-labelledby="eod-methods-title">
          <header className="ui-card-head"><div><h2 id="eod-methods-title">Theo cách thanh toán</h2><p>Dùng để đối soát két tiền và tài khoản</p></div></header>
          <ul className="eod-methods">
            {report.methods.filter((method) => method.orders > 0 || method.group !== "unknown").map((method) => (
              <li key={method.key} className={`is-${method.group}${method.orders ? "" : " is-empty"}`}>
                <div><span><i aria-hidden="true" />{method.label}</span><b>{formatPrice(method.amount)}</b></div>
                <span className="eod-bar" aria-hidden="true"><span style={{ width: `${percent(method.amount, report.total.amount)}%` }} /></span>
                <small>{method.orders} đơn · {paymentGroupLabels[method.group]}</small>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="ui-card" aria-labelledby="eod-hours-title">
        <header className="ui-card-head"><div><h2 id="eod-hours-title">Tiền thu theo giờ</h2><p>{activeHours.length ? `Từ ${firstHour}h đến ${lastHour + 1}h` : "Chưa có tiền thu trong ngày"}</p></div></header>
        <div className="eod-hours" style={{ gridTemplateColumns: `repeat(${shownHours.length}, minmax(0, 1fr))` }}>
          {shownHours.map((hour) => {
            const shift = shifts.find((item) => Number(item.start.slice(0, 2)) === hour.index);
            return (
              <div key={hour.index} title={`${hour.index}h–${hour.index + 1}h: ${formatPrice(hour.amount)} · ${hour.orders} đơn`}>
                <span className="eod-hour-track"><span style={{ height: `${hour.amount ? Math.max(4, hour.amount / busiestHour * 100) : 0}%` }} /></span>
                <small>{hour.index}h</small>
                {shift && <em>{shift.name}</em>}
              </div>
            );
          })}
        </div>
      </section>

      <div className="eod-grid">
        <section className="ui-card" aria-labelledby="eod-dishes-title">
          <header className="ui-card-head"><div><h2 id="eod-dishes-title">Món bán ra</h2><p>{report.dishes.length} món · giá trước giảm giá</p></div></header>
          {!report.dishes.length ? <p className="ui-note">Chưa có món nào trong đơn đã thu tiền.</p> : (
            <ol className="eod-dishes">
              {report.dishes.slice(0, 12).map((dish, index) => (
                <li key={dish.name}>
                  <span className="eod-rank">{index + 1}</span>
                  <div><b>{dish.name}</b><span className="eod-bar" aria-hidden="true"><span style={{ width: `${dish.amount / topDish * 100}%` }} /></span></div>
                  <span className="eod-qty">×{dish.quantity.toLocaleString("vi-VN")}</span>
                  <strong>{formatPrice(dish.amount)}</strong>
                </li>
              ))}
            </ol>
          )}
          {report.dishes.length > 12 && <p className="ui-note">Còn {report.dishes.length - 12} món khác trong file Excel.</p>}
        </section>

        <section className="ui-card" aria-labelledby="eod-placed-title">
          <header className="ui-card-head"><div><h2 id="eod-placed-title">Đơn đặt trong ngày</h2><p>Mọi đơn khách đặt hôm đó, kể cả chưa thu tiền</p></div></header>
          <dl className="eod-facts">
            <div><dt>Tổng đơn đặt</dt><dd>{report.placed.total}</dd></div>
            <div><dt>Đã hoàn tất</dt><dd>{report.placed.completed}</dd></div>
            <div className={report.placed.unpaid ? "is-warn" : undefined}><dt>Chưa thu tiền (chưa hủy)</dt><dd>{report.placed.unpaid} · {formatPrice(report.placed.unpaidAmount)}</dd></div>
            <div><dt>Đã hủy / từ chối</dt><dd>{report.placed.cancelled} · {formatPrice(report.placed.cancelledAmount)}</dd></div>
            <div><dt>Giảm giá đã áp dụng</dt><dd>{formatPrice(report.discount)}</dd></div>
            <div><dt>Phí giao hàng đã thu</dt><dd>{formatPrice(report.deliveryFees)}</dd></div>
          </dl>
          {report.fulfillment.length > 0 && <>
            <h3 className="eod-subtitle">Tiền thu theo cách nhận món</h3>
            <ul className="eod-split">{report.fulfillment.map((item) => <li key={item.key}><span>{item.label}</span><b>{formatPrice(item.amount)}</b><small>{item.orders} đơn</small></li>)}</ul>
          </>}
        </section>
      </div>

      <section className="ui-card" aria-labelledby="eod-orders-title">
        <header className="ui-card-head"><div><h2 id="eod-orders-title">Đơn đã thu tiền</h2><p>{report.orders.length} đơn, theo thời điểm nhận tiền</p></div></header>
        {!report.orders.length ? <p className="ui-note">Chưa có đơn nào được thu tiền trong ngày.</p> : (
          <details className="eod-orders" open={report.orders.length <= 15}>
            <summary>Xem danh sách {report.orders.length} đơn</summary>
            <div className="ui-table-wrap">
              <table className="ui-table eod-table">
                <thead><tr><th scope="col">Giờ thu</th><th scope="col">Mã đơn</th><th scope="col">Khách / bàn</th><th scope="col">Cách nhận</th><th scope="col">Thanh toán</th><th scope="col" className="ui-num">Tổng</th></tr></thead>
                <tbody>
                  {report.orders.map((order) => (
                    <tr key={order.id}>
                      <td>{clock.format(new Date(order.payment_confirmed_at))}</td>
                      <td><Link className="ui-link" href={`/dashboard/orders?q=${encodeURIComponent(order.public_code)}&detail=${order.id}`}>{order.public_code}</Link></td>
                      <td>{order.table_name_snapshot ? `Bàn ${order.table_name_snapshot}` : order.customer_name}</td>
                      <td>{fulfillmentLabels[order.fulfillment] ?? order.fulfillment}</td>
                      <td>{methodLabels[paymentKey(order)] ?? order.payment_method}</td>
                      <td className="ui-num"><strong>{formatPrice(Number(order.total_vnd))}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      <section id="shift-settings" className="ui-card eod-shift-settings" aria-labelledby="eod-shift-settings-title">
        <header className="ui-card-head"><div><h2 id="eod-shift-settings-title">Các ca làm việc</h2><p>Tối đa {maxShifts} ca, không trùng giờ. Ca có giờ kết thúc nhỏ hơn giờ bắt đầu là ca qua đêm (ví dụ 22:00–02:00).</p></div></header>
        <form action={saveReportShifts}>
          <input type="hidden" name="date" value={day.day} />
          <div className="eod-shift-rows">
            <div className="eod-shift-row is-head" aria-hidden="true"><span>Tên ca</span><span>Bắt đầu</span><span>Kết thúc</span></div>
            {Array.from({ length: maxShifts }, (_, index) => {
              const shift = shifts[index];
              return (
                <div className="eod-shift-row" key={index}>
                  <input className="ui-input" name={`name_${index}`} maxLength={40} defaultValue={shift?.name ?? ""} placeholder={index === 0 ? "Ca sáng" : index === 1 ? "Ca chiều" : "Tên ca"} aria-label={`Tên ca ${index + 1}`} />
                  <input className="ui-input" type="time" name={`start_${index}`} defaultValue={shift?.start ?? ""} aria-label={`Giờ bắt đầu ca ${index + 1}`} />
                  <input className="ui-input" type="time" name={`end_${index}`} defaultValue={shift?.end ?? ""} aria-label={`Giờ kết thúc ca ${index + 1}`} />
                </div>
              );
            })}
          </div>
          <p className="ui-note">Để trống cả dòng để bỏ ca đó. Đơn thu tiền ngoài mọi ca được gom vào &quot;Ngoài các ca&quot;. Báo cáo tính theo ngày lịch (0h–24h), nên phần sau 0h của ca qua đêm thuộc báo cáo ngày hôm sau.</p>
          <div><button type="submit" className="ui-btn ui-btn-primary" disabled={!migrationReady}>Lưu các ca</button></div>
        </form>
      </section>
    </main>
  );
}
