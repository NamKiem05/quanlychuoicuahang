"use client";

import { Icon } from "../landing-icons";
import { useShop } from "./live-shop";
import { demoWeek, vnd } from "./mock-data";
import { Money, Status } from "./mock-screens";

/** The small cards floating around the devices of the hero. The 3D scene places these elements, so they stay mounted. */
export default function HeroCards() {
  const { orders: [order], today, done, profit } = useShop();
  return <>
    <div className="ld-float ld-float--order" data-float="order" aria-hidden="true">
      <i key={`bell ${order.code}`}><Icon name="bell" size={19} /></i>
      <span key={order.code}><b>Đơn mới {order.code}</b><small>{order.customer}, {vnd(order.total)}</small></span><Status value="Chờ xác nhận" />
    </div>
    <div className="ld-float" data-float="revenue" aria-hidden="true"><span><small>Doanh thu hôm nay</small><b><Money amount={today} /></b><small>{done} đơn hoàn tất</small></span></div>
    <div className="ld-float" data-float="profit" data-tone="good" aria-hidden="true"><span><small>Lợi nhuận tuần này</small><b><Money amount={profit} /></b></span></div>
    <div className="ld-float ld-float--chart" data-float="chart" aria-hidden="true"><small>7 ngày qua</small>
      <ul>{demoWeek.map(([day, amount], index) => <li key={day} data-today={index === 6} style={{ height: `${((index === 6 ? today : amount) / 6_000_000) * 100}%` }} />)}</ul></div>
  </>;
}
