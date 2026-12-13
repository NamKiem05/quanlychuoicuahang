import type { ReactNode } from "react";

const paths = {
  store: "M3 10l2-6h14l2 6M4 10v10h16V10M9 20v-6h6v6M3 10h18",
  menu: "M5 4h14v16H5zM9 8h6m-6 4h6m-6 4h4",
  orders: "M8 5H5v15h14V5h-3M9 3h6v4H9zM9 12h6m-6 4h6",
  web: "M3 5h18v14H3zM3 9h18m-12 0v10",
  payment: "M3 6h18v12H3zM3 10h18m-14 4h3",
  chart: "M4 4v16h16M8 16v-4m4 4V8m4 8v-6m4 6V5",
  overview: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  spark: "M12 2l2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7z",
  check: "m5 12 4 4L19 6",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  play: "m9 5 11 7-11 7z",
  devices: "M3 4h18v12H3zM8 20h8m-4-4v4",
  sync: "M4 10a8 8 0 0 1 14-4l2 2m0-5v5h-5m5 6a8 8 0 0 1-14 4l-2-2m0 5v-5h5",
  close: "m6 6 12 12M18 6 6 18",
  hamburger: "M3 6h18M3 12h18M3 18h18",
  grow: "m4 17 6-6 4 4 6-8m-6 0h6v6",
  cart: "M2 3h3l3 12h11l2-8H6m3 13h.01M18 20h.01",
  database: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0m0 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20m0 5v5l3 2",
  bolt: "m13 2-9 12h7l-1 8 10-12h-7l1-8z",
  cloche: "M2 18h20M4 17a8 8 0 1 1 16 0M12 6V4m-1 0h2",
  account: "M4 3h16v15H4zM2 21h20M8 15a4 3 0 0 1 8 0m-4-4a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  box: "m3 7 9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10M7.5 5l9 4v4",
  plus: "M12 5v14M5 12h14",
  chevron: "m9 5 7 7-7 7",
  crown: "m3 7 3 12h12l3-12-5 4-4-7-4 7-5-4zm3 9h12",
  star: "m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  help: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M9 9a3 3 0 1 1 4.3 2.7c-.8.4-1.3.9-1.3 2.3m0 3h.01",
  headset: "M4 13v-2a8 8 0 0 1 16 0v2M4 12H3v6h4v-6zm16 0h1v6h-4v-6zm0 6c0 3-4 3-6 3",
  mail: "M3 5h18v14H3zm0 1 9 7 9-7",
  shield: "M12 2c3 2 6 3 9 3v6c0 5-4 9-9 11-5-2-9-6-9-11V5c3 0 6-1 9-3zm-4 10 3 3 5-6",
  up: "M12 20V4m-6 6 6-6 6 6",
} as const;
export type IconName = keyof typeof paths;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export const views = [
  { title: "Tổng quan", icon: "overview" },
  { title: "Quản lý đơn hàng", icon: "cart" },
  { title: "Quản lý thực đơn", icon: "menu" },
  { title: "Quản lý cửa hàng", icon: "store" },
  { title: "Báo cáo doanh thu", icon: "chart" },
] as const;

const orders = [
  ["#2048", "Phở bò · 2 phần", "110.000đ", "Chờ xác nhận"],
  ["#2047", "Cơm gà · 1 phần", "49.000đ", "Đang chuẩn bị"],
  ["#2046", "Bún thịt nướng · 2 phần", "96.000đ", "Hoàn tất"],
];
const menu = [
  ["Món chính", "Phở bò", "55.000đ", "Đang bán"],
  ["Món chính", "Cơm gà", "49.000đ", "Đang bán"],
  ["Món chính", "Bún thịt nướng", "48.000đ", "Đang bán"],
];
const staff = [
  ["Chủ quán", "Quản lý cửa hàng", "Toàn quyền", "Hoạt động"],
  ["Thu ngân", "Xử lý đơn", "Theo vai trò", "Hoạt động"],
  ["Nhân viên bếp", "Chuẩn bị món", "Theo vai trò", "Hoạt động"],
];

const metrics = [
  { label: "Tổng doanh thu", value: "24.850.000đ", icon: "database" },
  { label: "Tổng đơn hàng", value: "328", icon: "cart" },
  { label: "Món đang bán", value: "36", icon: "menu" },
] as const;

import { useId } from "react";

function RevenueChart() {
  const gradientId = useId();
  return <div className="gd-chart">
    <div className="gd-chart-heading"><strong>Doanh thu</strong><span>7 ngày qua</span></div>
    <div className="gd-plot">
      <div className="gd-axis"><span>6 tr</span><span>4 tr</span><span>2 tr</span><span>0</span></div>
      <div className="gd-plot-body">
        <svg viewBox="0 0 350 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gradientId} x2="0" y2="1"><stop stopColor="var(--gd-action)" stopOpacity=".23" /><stop offset="1" stopColor="var(--gd-action)" stopOpacity="0" /></linearGradient></defs>
          <path d="M0 1h350M0 33h350M0 66h350M0 99h350" stroke="#eaedf2" fill="none" />
          {/* The revenue trace: drawn left to right when the chart comes into view (platform-home.css). */}
          <g className="gd-chart-trace">
            <path d="M0 86C27 86 33 68 59 69S98 80 117 70 153 38 175 45 209 70 234 49 268 18 291 29 328 24 350 9V100H0Z" fill={`url(#${gradientId})`} />
            <path d="M0 86C27 86 33 68 59 69S98 80 117 70 153 38 175 45 209 70 234 49 268 18 291 29 328 24 350 9" stroke="var(--gd-action)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none" />
          </g>
          <circle className="gd-chart-dot" cx="291" cy="29" r="4" fill="var(--gd-action)" />
        </svg>
        <div className="gd-days">{["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((day) => <span key={day}>{day}</span>)}</div>
      </div>
    </div>
  </div>;
}

function PreviewRows({ title, rows }: { title: string; rows: string[][] }) {
  return <div className="gd-preview-rows"><strong>{title}</strong>
    {rows.map(([id, name, amount, status]) => <div className="gd-preview-row" key={name}>
      <span>{id}</span><b>{name}</b><span>{amount}</span><span className="gd-status" data-status={status}>{status}</span>
    </div>)}
  </div>;
}

export function DashboardPreview({ view = 0, variant = "showcase" }: { view?: number; variant?: "hero" | "showcase" }) {
  const overview = view === 0;
  const report = view === 4;
  let detail: ReactNode;

  if (view === 1) detail = <PreviewRows title="Đơn hàng gần đây" rows={orders} />;
  if (view === 2) detail = <PreviewRows title="Danh sách món" rows={menu} />;
  if (view === 3) detail = <PreviewRows title="Nhân viên và phân quyền" rows={staff} />;
  if (overview || report) detail = <>
    <div className="gd-metrics">
      {metrics.map(({ label, value, icon }) => <div key={label}>
        <span className="gd-metric-icon" data-icon={icon}><Icon name={icon} size={18} /></span>
        <div><span>{label}</span><strong>{value}</strong></div>
      </div>)}
    </div>
    <div className="gd-preview-insights"><RevenueChart /><div className="gd-top-list"><strong>Món bán chạy</strong>
      {menu.map(([, name], index) => <div key={name}><span>{name}</span><b>{[82, 64, 47][index]}</b></div>)}
    </div></div>
    <PreviewRows title="Đơn hàng gần đây" rows={orders} />
  </>;

  return <div className={`gd-dashboard gd-dashboard--${variant}`}>
    <aside className="gd-dashboard-sidebar">
      <div className="gd-dashboard-brand"><Icon name="grow" size={16} />GrowDesk</div>
      {views.map(({ title, icon }, index) => <div key={title} data-active={view === index}><Icon name={icon} size={13} />{title}</div>)}
    </aside>
    <div className="gd-dashboard-body">
      <div className="gd-dashboard-title"><strong>{views[view].title}</strong><span>Dữ liệu demo</span></div>
      {detail}
    </div>
  </div>;
}
