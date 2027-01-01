"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "../landing-icons";
import DishArt from "./dish-art";
import { orderStatus, useShop } from "./live-shop";
import {
  demoDishes, demoExpenses, demoHistory, demoOrders, demoStock, demoWeek, todayOrders, todayRevenue, vnd,
  weekExpenses, weekFoodCost, weekProfit, weekRevenue,
} from "./mock-data";

/* Pictures of the dashboard drawn in HTML after the real screens under /dashboard. Sizes are in em: a wrapper with
   .mk-fit scales the picture to its own width (mock.css). data-count and .mk-draw are played by landing-motion.ts. */

export const demoViews = [
  { title: "Tổng quan", icon: "overview" }, { title: "Đơn hàng", icon: "orders" }, { title: "Thực đơn", icon: "menu" },
  { title: "Kho nguyên liệu", icon: "box" }, { title: "Tài chính", icon: "chart" },
] as const satisfies readonly { title: string; icon: IconName }[];
const otherMenus: [string, IconName][] = [["Ca & báo cáo", "clock"], ["Khách hàng", "account"], ["Nhân viên", "shield"], ["Website", "web"]];

/** An amount of money. When the working shop raises it, the figure runs up to the new amount; with `down` it also runs down. */
export function Money({ amount, down = false }: { amount: number; down?: boolean }) {
  const figure = useRef<HTMLSpanElement>(null);
  const before = useRef(amount);
  useLayoutEffect(() => {
    const from = before.current;
    before.current = amount;
    const text = figure.current?.firstChild;
    if (!text) return;
    // A run cut short leaves its last figure behind; a day that starts over goes straight to the new one.
    text.nodeValue = vnd(amount);
    if (amount === from || (amount < from && !down)) return;
    let frame = 0;
    const start = performance.now();
    const run = (now: number) => {
      const left = (1 - Math.min(1, Math.max(0, now - start) / 900)) ** 3;
      text.nodeValue = vnd(amount - Math.round(((amount - from) * left) / 1000) * 1000);
      if (left > 0) frame = requestAnimationFrame(run);
    };
    run(start);
    return () => cancelAnimationFrame(frame);
  }, [amount, down]);
  return <span className="mk-num" data-count={amount} ref={figure}>{vnd(amount)}</span>;
}

export function Status({ value }: { value: string }) {
  return <span className="mk-status" data-status={value} key={value}>{value}</span>;
}

/** Window of the dashboard: menu, top bar and the screen itself. `menu` replaces the still menu (product-demo.tsx). */
export function AppFrame({ view, menu, children }: { view: number; menu?: ReactNode; children: ReactNode }) {
  const { waiting } = useShop();
  return <div className="mk-app">
    <div className="mk-side">
      <strong aria-hidden="true"><i><Icon name="grow" size={16} /></i>GrowDesk</strong>
      {menu ?? demoViews.map(({ title, icon }, index) => <span className="mk-menu" key={title} data-active={index === view}><Icon name={icon} size={16} />{title}{index === 1 && <em>{waiting}</em>}</span>)}
      {otherMenus.map(([title, icon]) => <span className="mk-menu mk-menu--still" key={title} aria-hidden="true"><Icon name={icon} size={16} />{title}</span>)}
    </div>
    <div className="mk-main">
      <div className="mk-topbar"><b>Quán Mẫu</b><span>Dữ liệu minh họa</span><i aria-hidden="true"><Icon name="bell" size={16} /></i><i aria-hidden="true">M</i></div>
      <div className="mk-body">{children}</div>
    </div>
  </div>;
}

/** One screen on its own, without the menu. */
export function Pane({ children }: { children: ReactNode }) {
  return <div className="mk-fit"><div className="mk-pane">{children}</div></div>;
}

function Head({ title, actions = [], main }: { title: string; actions?: string[]; main?: string }) {
  return <div className="mk-head"><b>{title}</b>
    {actions.map((action) => <span className="mk-btn" key={action}>{action}</span>)}
    {main && <span className="mk-btn" data-tone="main">{main}</span>}
  </div>;
}

function Stat({ label, note, tone, children }: { label: string; note: string; tone?: "good"; children: ReactNode }) {
  return <div className="mk-card mk-stat" data-tone={tone}><span>{label}</span><b>{children}</b><small>{note}</small></div>;
}

/** Revenue of each day of the week; the highest line of the scale is 6 million. */
export function WeekBars() {
  const { today, week } = useShop();
  return <div className="mk-card mk-week mk-draw">
    <div className="mk-card-head"><b>Doanh thu 7 ngày</b><span><Money amount={week} /></span></div>
    <div className="mk-plot">
      {["6 tr", "4 tr", "2 tr", "0"].map((label) => <span key={label}>{label}</span>)}
      <ul>{demoWeek.map(([day, amount], index) => <li key={day} data-today={index === 6}><i style={{ height: `${((index === 6 ? today : amount) / 6_000_000) * 100}%` }} /><em>{day}</em></li>)}</ul>
    </div>
  </div>;
}

export function OrderRows({ count }: { count: number }) {
  const { orders } = useShop();
  return <div className="mk-card mk-table mk-table--orders">
    <div className="mk-tr mk-th"><span>Mã đơn</span><span>Khách hàng</span><span>Món</span><span>Giao nhận</span><span>Tổng tiền</span><span>Trạng thái</span></div>
    {orders.slice(0, count).map((order) => <div className="mk-tr" key={order.code} data-live={!demoOrders.includes(order) || undefined}>
      <b>{order.code}</b><span>{order.customer}</span><span>{order.items.map(([name, number]) => `${number} x ${name}`).join(", ")}</span>
      <span>{order.receive}</span><b className="mk-num">{vnd(order.total)}</b><span><Status value={orderStatus(order)} /></span>
    </div>)}
  </div>;
}

const waitingOrders = demoOrders.filter((order) => order.stage === 0).length;
const share = (amount: number, week: number) => `${Math.round((amount / week) * 100)}% doanh thu`;

function OverviewStats() {
  const { today, week, foodCost, profit, done } = useShop();
  return <div className="mk-stats">
    <Stat label="Doanh thu hôm nay" note={`${done} đơn hoàn tất`}><Money amount={today} /></Stat>
    <Stat label="Doanh thu tuần này" note="Thứ hai đến chủ nhật"><Money amount={week} /></Stat>
    <Stat label="Giá vốn hàng bán" note={share(foodCost, week)}><Money amount={foodCost} /></Stat>
    <Stat label="Lợi nhuận ròng" note={share(profit, week)} tone="good"><Money amount={profit} /></Stat>
  </div>;
}

function BestDishes() {
  const { sold } = useShop();
  const low = demoStock.filter((item) => item.left < item.low).length;
  return <div className="mk-card mk-list"><div className="mk-card-head"><b>Món bán chạy tuần này</b></div>
    {demoDishes.map(({ name, art }) => <div key={name}><DishArt name={art} /><span>{name}</span><b>{sold[name]} phần</b></div>)}
    <p><Icon name="bell" size={15} />{low} nguyên liệu sắp hết</p>
  </div>;
}

export function OverviewScreen({ rows = 4 }: { rows?: number }) {
  const { waiting } = useShop();
  return <>
    <Head title="Xin chào, Quán Mẫu" actions={["Xem website"]} main={`Xử lý đơn hàng (${waiting})`} />
    <OverviewStats />
    <div className="mk-split"><WeekBars /><BestDishes /></div>
    <OrderRows count={rows} />
  </>;
}

export function OrdersScreen({ children }: { children: ReactNode }) {
  return <><Head title="Đơn hàng Online" actions={["Lịch sử đơn hàng"]} />{children}</>;
}

/** The order list of the day in its own screen. Orders of the day = finished ones (todayOrders) and the ones still open. */
export function HistoryScreen() {
  const open = demoOrders.length;
  const total = todayOrders + open;
  const status = (order: (typeof demoHistory)[number]) => order.done ? "Hoàn thành" : orderStatus(order);
  return <div className="mk-history">
    <div className="mk-history-set"><div className="mk-history-frame"><AppFrame view={1}>
      <div className="mk-head"><b>Danh sách đơn hàng</b>
        <span className="mk-search"><Icon name="search" />Tìm mã đơn, khách hàng</span>
        <span className="mk-btn"><Icon name="filter" />Bộ lọc</span>
        <span className="mk-btn" data-tone="main"><Icon name="plus" />Tạo đơn mới</span>
      </div>
      <div className="mk-filter">{["Tất cả", "Chờ xác nhận", "Đang chuẩn bị", "Đang giao", "Hoàn thành", "Đã hủy"].map((name, index) => <span key={name} data-on={index === 0}>{name}</span>)}</div>
      <div className="mk-counts">
        <div className="mk-card"><span>Tổng đơn hôm nay</span><b>{total}</b></div>
        <div className="mk-card" data-tone="wait"><span>Chờ xác nhận</span><b>{waitingOrders}</b></div>
        <div className="mk-card"><span>Đang xử lý</span><b>{open - waitingOrders}</b></div>
        <div className="mk-card"><span>Hoàn thành</span><b>{todayOrders}</b></div>
        <div className="mk-card"><span>Doanh thu</span><b><Money amount={todayRevenue} /></b></div>
      </div>
      <div className="mk-card mk-table mk-table--history">
        <div className="mk-tr mk-th"><span>Mã đơn</span><span>Giờ</span><span>Khách hàng</span><span>Món</span><span>Hình thức</span><span>Tổng tiền</span><span>Trạng thái</span><span>Thao tác</span></div>
        {demoHistory.map((order) => <div className="mk-tr" key={order.code}>
          <b>{order.code}</b><span>{order.time}</span><span>{order.customer}</span>
          <span>{order.items.map(([name, number]) => `${number} x ${name}`).join(", ")}</span><span>{order.receive}</span>
          <b className="mk-num">{vnd(order.total)}</b><span><Status value={status(order)} /></span>
          <span>{order.done || order.stage === 2 ? <Icon name="more" /> : <i className="mk-btn">{order.stage === 0 ? "Xác nhận" : "Xem chi tiết"}</i>}</span>
        </div>)}
        <div className="mk-pages"><span>Hiển thị 1 - {demoHistory.length} trong {total} đơn hàng</span>{["1", "2", "3", "4", "Sau"].map((page, index) => <i key={page} data-on={index === 0}>{page}</i>)}</div>
      </div>
    </AppFrame></div>
    <div className="mk-stand" /></div>
  </div>;
}

export function MenuScreen() {
  return <>
    <Head title="Quản lý thực đơn" actions={["Sắp xếp", "Nhập thực đơn"]} main="Thêm món" />
    <div className="mk-chips"><span data-on="true">Tất cả 4</span><span>Món chính 3</span><span>Đồ uống 1</span></div>
    <div className="mk-dishes">{demoDishes.map(({ name, art, group, price }, index) => <div className="mk-card" key={name} data-off={index === 3}>
      <DishArt name={art} /><small>{group}</small><b>{name}</b><p><b className="mk-num">{vnd(price)}</b><Status value={index === 3 ? "Hết món" : "Đang bán"} /></p>
    </div>)}</div>
  </>;
}

export function StockScreen() {
  const low = demoStock.filter((item) => item.left < item.low);
  return <>
    <Head title="Nguyên liệu" actions={["Kiểm kê"]} main="Nhập kho" />
    <div className="mk-note"><Icon name="bell" size={16} /><span><b>{low.length} nguyên liệu sắp hết:</b> {low.map((item) => item.name.toLocaleLowerCase("vi")).join(", ")}</span></div>
    <div className="mk-card mk-table mk-table--stock mk-draw">
      <div className="mk-tr mk-th"><span>Nguyên liệu</span><span>Mức tồn so với tối thiểu</span><span>Tồn kho</span><span>Tối thiểu</span><span>Tình trạng</span></div>
      {demoStock.map(({ name, group, left, unit, low: minimum, full }) => <div className="mk-tr" key={name} data-low={left < minimum}>
        <span><b>{name}</b><small>{group}</small></span>
        <span className="mk-bar"><i style={{ width: `${(left / full) * 100}%` }} /><em style={{ left: `${(minimum / full) * 100}%` }} /></span>
        <b className="mk-num">{left.toLocaleString("vi-VN")} {unit}</b><span className="mk-num">{minimum} {unit}</span><span><Status value={left < minimum ? "Sắp hết" : "Còn đủ"} /></span>
      </div>)}
    </div>
  </>;
}

/** From revenue down to what is left: each bar starts where the one before ends. */
function ProfitSteps() {
  const steps = [
    { label: "Doanh thu", amount: weekRevenue, from: 0, tone: "in" },
    { label: "Giá vốn món", amount: -weekFoodCost, from: weekRevenue - weekFoodCost, tone: "out" },
    { label: "Chi phí quán", amount: -weekExpenses, from: weekProfit, tone: "out" },
    { label: "Lợi nhuận ròng", amount: weekProfit, from: 0, tone: "net" },
  ];
  return <div className="mk-profit mk-draw">
    {steps.map(({ label, amount, from, tone }) => <div key={label} data-tone={tone}>
      <span>{label}</span>
      <span className="mk-flow"><i style={{ left: `${(from / weekRevenue) * 100}%`, width: `${(Math.abs(amount) / weekRevenue) * 100}%` }} /></span>
      <b className="mk-num">{amount < 0 ? `-${vnd(-amount)}` : vnd(amount)}</b>
    </div>)}
  </div>;
}

export function ProfitScreen() {
  return <>
    <Head title="Tổng quan tài chính" main="Thêm chi phí" actions={["Báo cáo và xuất file"]} />
    <div className="mk-chips"><span>Hôm nay</span><span data-on="true">7 ngày gần nhất</span><span>Tháng này</span></div>
    <div className="mk-card"><div className="mk-card-head"><b>Cách tính lợi nhuận</b><span>Còn lại {Math.round((weekProfit / weekRevenue) * 100)}% doanh thu</span></div><ProfitSteps /></div>
    <div className="mk-card mk-list mk-costs"><div className="mk-card-head"><b>Chi phí vận hành</b><span>{vnd(weekExpenses)}</span></div>
      {demoExpenses.map(([name, amount]) => <div key={name}><span>{name}</span><b className="mk-num">{vnd(amount)}</b></div>)}</div>
  </>;
}

/** The shop's own website on a guest's phone, in the shop's colour. */
const phoneTabs: [string, IconName][] = [["Tổng quan", "home"], ["Đơn hàng", "orders"], ["Thực đơn", "menu"], ["Tài chính", "chart"], ["Thêm", "more"]];
/** The bar at the foot of the owner's app. */
export function PhoneTabs() {
  return <div className="mk-phone-tabs">{phoneTabs.map(([title, icon], index) => <span key={title} data-active={index === 0}><Icon name={icon} />{title}</span>)}</div>;
}

/** Signal, wireless and battery in the status bar of a phone. */
export function PhoneSignals() {
  return <svg viewBox="0 0 66 14" fill="currentColor"><path d="M0 9h3v4H0zM5 7h3v6H5zM10 4h3v9h-3zM15 1h3v12h-3z" /><path d="M24 5a10 10 0 0 1 14 0M27 8.2a6 6 0 0 1 8 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><circle cx="31" cy="11.5" r="1.5" /><rect x="44.5" y="1.5" width="18" height="11" rx="3" fill="none" stroke="currentColor" /><rect x="46.5" y="3.5" width="14" height="7" rx="1.5" /><path d="M64 5h1.500v4H64z" /></svg>;
}

/** The same dashboard on the phone of the owner. */
export function OwnerPhone() {
  const { orders, waiting, clock } = useShop();
  return <div className="mk-case"><div className="mk-phone mk-phone--owner">
    <div className="mk-phone-status"><b>{clock}</b><i />
      <PhoneSignals />
    </div>
    <div className="mk-phone-bar"><i><Icon name="grow" /></i><span><b>Quán Mẫu</b><small>Dữ liệu minh họa</small></span><Icon name="bell" /><em>M</em></div>
    <div className="mk-phone-body">
      <strong>Xin chào, Quán Mẫu</strong>
      <div className="mk-phone-actions"><span className="mk-btn">Xem website</span><span className="mk-btn" data-tone="main">Xử lý đơn hàng ({waiting})</span></div>
      <OverviewStats />
      <WeekBars />
      <BestDishes />
      <div className="mk-card mk-phone-orders"><b>Đơn hàng gần đây</b>
        {orders.slice(0, 3).map((order) => <div key={order.code} data-live={!demoOrders.includes(order) || undefined}><b>{order.code}</b><span>{order.customer}<small>{order.items.map(([name, number]) => `${number} x ${name}`).join(", ")}</small></span><b className="mk-num">{vnd(order.total)}</b><Status value={orderStatus(order)} /></div>)}
      </div>
    </div>
    <PhoneTabs />
  </div></div>;
}
