import Link from "next/link";
import type { PlanFeature } from "@/lib/merchant-plans";
import { Icon } from "../landing-icons";
import FeatureChapters from "./feature-chapters";
import MenuSwitch from "./menu-switch";
import ProfitLines from "./profit-lines";
import StockShelf from "./stock-shelf";
import { demoCustomers, firstHour, todayHours, todayOrders, todayPayments, todayRevenue, vnd } from "./mock-data";
import { HistoryScreen, Money, PhoneSignals } from "./mock-screens";

/** `planNote`: which plan on sale includes a paid feature, or null when every plan has it. */
type Props = { planNote: (feature: PlanFeature) => string | null };

export default function Features({ planNote }: Props) {
  return <section id="tinh-nang" className="ld-features" aria-labelledby="ld-features-title">
    <div className="landing-container">
      <FeatureChapters heading={<h2 id="ld-features-title" data-lines>Từ lúc khách đặt đến lúc bạn <span className="ld-accent">biết mình lãi.</span></h2>} chapters={[
        { id: "orders", title: "Không sót đơn nào", text: "Đơn online, đơn tại bàn và đơn mang về đều có mã, giờ đặt và trạng thái. Cần tìm lại chỉ mất vài giây.", note: null,
          screen: <div aria-hidden="true"><HistoryScreen /></div> },
        { id: "menu", title: "Hết món, bấm một cái", text: "Tắt món ở quầy, website và mã QR trên bàn đổi theo. Bạn thử tắt một món xem.", note: null, screen: <MenuSwitch /> },
        { id: "stock", title: "Biết trước thứ sắp hết", text: "Bán món nào, kho tự trừ nguyên liệu món đó. Xuống dưới vạch là GrowDesk báo bạn nhập thêm.", note: planNote("inventory"),
          screen: <StockShelf /> },
        { id: "profit", title: "Lãi thật, không phải doanh thu", text: "Trừ giá vốn món, lương, mặt bằng, điện nước. Đường xanh lá là tiền còn lại của bạn.", note: planNote("finance"),
          screen: <ProfitLines /> },
      ]} />
    </div>
  </section>;
}

const peak = Math.max(...todayHours);

/** The day in one figure and hour by hour; beside it the regulars, on the phone of the owner. */
export function DayNumbers({ planNote }: Props) {
  const note = planNote("customers");
  return <section id="doanh-thu" className="ld-day" aria-labelledby="ld-day-title">
    <div className="landing-container ld-day-grid">
      <div className="ld-day-revenue mk-draw">
        <h2 id="ld-day-title">Đóng cửa là biết <span className="ld-accent">hôm nay bán được</span></h2>
        <strong><Money amount={todayRevenue} /></strong>
        <h3>Tiền thu theo giờ</h3>
        <ol className="ld-hours">{todayHours.map((amount, index) => <li key={index} data-peak={amount === peak || undefined}>
          <b>{vnd(amount)}</b><i style={{ height: `${(amount / peak) * 100}%` }} aria-hidden="true" /><small>{firstHour + index}h</small>
        </li>)}</ol>
        <div className="ld-day-bar" aria-hidden="true"><i style={{ width: `${(todayPayments.transfer / todayRevenue) * 100}%` }} /></div>
        <dl>
          <div><dt>Chuyển khoản QR</dt><dd>{vnd(todayPayments.transfer)}</dd></div>
          <div><dt>Tiền mặt</dt><dd>{vnd(todayPayments.cash)}</dd></div>
        </dl>
        <p>Ví dụ một ngày {todayOrders} đơn, dữ liệu minh họa.</p>
      </div>
      <div className="ld-day-guests" data-reveal>
        <h3>Và ai là khách quen</h3>
        <p>Mỗi số điện thoại là một khách, kèm số đơn và tổng tiền đã mua.</p>
        {note && <p className="ld-plan-note">Có trong {note}</p>}
        <p className="gd-section-more"><Link href="/tinh-nang">Xem tất cả tính năng<Icon name="arrow" size={17} /></Link></p>
        <div className="ld-day-phone"><div className="mk-case"><div className="mk-phone mk-phone--owner">
          <div className="mk-phone-status" aria-hidden="true"><b>21:46</b><i /><PhoneSignals /></div>
          <div className="mk-phone-bar" aria-hidden="true"><i><Icon name="grow" /></i><span><b>Quán Mẫu</b><small>Dữ liệu minh họa</small></span><Icon name="bell" /><em>M</em></div>
          <div className="mk-phone-body">
            <strong aria-hidden="true">Khách hàng</strong>
            <p className="ld-day-tabs" aria-hidden="true"><span>Tất cả</span><span data-on="true">Khách quen</span><span>Khách mới</span></p>
            <ol className="mk-card">{demoCustomers.map(({ name, phone, orders, spent, last }) => <li key={phone}>
              <i aria-hidden="true">{name.split(" ")[1][0]}</i><span><b>{name}</b><small>{phone}</small></span><span><b>{vnd(spent)}</b><small>{orders} đơn, {last.toLocaleLowerCase("vi")}</small></span>
            </li>)}</ol>
          </div>
        </div></div></div>
      </div>
    </div>
  </section>;
}
