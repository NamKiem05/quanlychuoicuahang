import type { createClient } from "@/lib/supabase/server";
import { connection } from "next/server";
import Link from "next/link";
import Form from "next/form";
import LinkPending from "@/components/ui/link-pending";
import { getPlatformPlanRevenue } from "@/lib/platform-plan-revenue";
import "./overview-revenue.css";
import { donutCenter, donutCircumference, donutLayout, donutRadius } from "@/lib/donut-chart";

type RevenueDay = {
  revenue_day: string;
  revenue_vnd: number;
  paid_orders: number;
};

/**
 * The page's own period (store dashboard): the chart covers it instead of its own date form, and the
 * order-state donut counts the orders placed in it (statuses from get_merchant_overview_range, a
 * promise so the page can start this block before its own queries finish; null when they could not be
 * loaded). query keeps the period in the chart's grouping links. costs loads recognised revenue
 * (the figure of the page's Doanh thu card), cost of goods and expenses; null when the viewer may not
 * see them, and then the chart shows paid orders by payment date, alone.
 */
type CostDay = { date: string; orders: number; revenue: number; cost: number; expenses: number };
export type RevenueRange = {
  costs?: (from: string, to: string, byMonth: boolean) => Promise<CostDay[] | "error" | null>;
  from: string; to: string; label: string; query: string; statuses: Promise<Record<string, number> | null> };

export type RevenueSearchParams = {
  revenue_from?: string | string[];
  revenue_to?: string | string[];
  revenue_period?: string | string[];
};

const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const dayLabel = new Intl.DateTimeFormat("vi-VN", { day: "numeric", month: "numeric", timeZone: "UTC" });
const fullDateLabel = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "UTC" });
const vietnamDate = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const axisNumber = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const dayMs = 86_400_000;

function readDate(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function axisLabel(value: number) {
  if (value >= 1_000_000_000) return `${axisNumber.format(value / 1_000_000_000)} tỷ`;
  if (value >= 1_000_000) return `${axisNumber.format(value / 1_000_000)} triệu`;
  if (value >= 1_000) return `${axisNumber.format(value / 1_000)} nghìn`;
  return axisNumber.format(value);
}

export default async function OverviewRevenue({
  supabase,
  storeId,
  query,
  path,
  range,
  children,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  storeId?: string;
  children?: React.ReactNode;
  query: RevenueSearchParams;
  path: "/admin" | "/dashboard";
  range?: RevenueRange;
}) {
  await connection();
  const today = vietnamDate.format(new Date());
  const defaultFrom = new Date(Date.parse(today) - 6 * dayMs).toISOString().slice(0, 10);
  const customRange = !range && (query.revenue_from !== undefined || query.revenue_to !== undefined);
  const from = range ? readDate(range.from) : readDate(query.revenue_from);
  const to = range ? readDate(range.to) : readDate(query.revenue_to);
  const rangeDays = from && to ? (to.valueOf() - from.valueOf()) / dayMs + 1 : 0;
  const rangeError = customRange && (rangeDays < 1 || rangeDays > 366);
  const fromDate = from?.toISOString().slice(0, 10) ?? defaultFrom;
  const toDate = to?.toISOString().slice(0, 10) ?? today;
  const nextDate = new Date(Date.parse(toDate) + dayMs).toISOString().split("T")[0];
  const params = { p_store_id: storeId ?? null };
  const showMetrics = path === "/dashboard";
  // With the page's period: by day, week or month inside it (a short period by day, a long one by month).
  const pageDays = range ? (Date.parse(toDate) - Date.parse(fromDate)) / dayMs + 1 : 0;
  const groupings = range ? ["day", "week", "month"] : ["day", "week", "month", "year"];
  const period = !customRange && typeof query.revenue_period === "string" && groupings.includes(query.revenue_period) ? query.revenue_period
    : range ? (pageDays <= 31 ? "day" : pageDays <= 120 ? "week" : "month") : "day";
  const presetStart = new Date(`${today}T00:00:00Z`);
  if (period === "week") presetStart.setUTCDate(presetStart.getUTCDate() - ((presetStart.getUTCDay() + 6) % 7) - 77);
  if (period === "month") presetStart.setUTCMonth(presetStart.getUTCMonth() - 11, 1);
  if (period === "year") presetStart.setUTCFullYear(presetStart.getUTCFullYear() - 4, 0, 1);
  const chartFrom = !range && !customRange && period !== "day" ? presetStart.toISOString().slice(0, 10) : fromDate;
  const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
  /** Daily store revenue; get_overview_revenue accepts at most 366 days, so longer spans are fetched in windows. */
  async function revenueBetween(start: string, end: string) {
    const windows: [string, string][] = [];
    for (let time = Date.parse(start); time <= Date.parse(end); time += 366 * dayMs) {
      windows.push([isoDay(time), isoDay(Math.min(time + 365 * dayMs, Date.parse(end)))]);
    }
    const results = await Promise.all(windows.map(([first, last]) =>
      supabase.rpc("get_overview_revenue", { ...params, p_start_date: first, p_end_date: last })));
    const failed = results.find((result) => result.error)?.error ?? null;
    return { data: failed ? null : results.flatMap((result) => (result.data ?? []) as RevenueDay[]), error: failed };
  }
  const planRevenue = !showMetrics && !rangeError ? await getPlatformPlanRevenue(supabase, chartFrom, nextDate) : null;
  const costDays = await range?.costs?.(fromDate, toDate, period === "month") ?? null;
  const showCosts = Array.isArray(costDays);
  const { data, error: orderRevenueError } = showCosts
    ? { data: costDays.map((day) => ({ revenue_day: day.date.slice(0, 10), revenue_vnd: day.revenue, paid_orders: day.orders })), error: null }
    : rangeError || !showMetrics ? { data: null, error: null } : await revenueBetween(chartFrom, toDate);
  const error = planRevenue?.error ?? orderRevenueError;
  const orderDays = (data ?? []) as RevenueDay[];
  const dailyDays = planRevenue?.days ?? orderDays;
  // Plan revenue keeps its upgrade share per bucket for the stacked columns (admin); store orders have none.
  const grouped = new Map<string, { revenue_day: string; revenue_vnd: number; upgrade_vnd: number }>();
  const bucketOf = (day: string) => {
    if (period === "week") {
      const date = new Date(`${day}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      return date.toISOString().slice(0, 10);
    }
    return period === "month" ? `${day.slice(0, 7)}-01` : period === "year" ? `${day.slice(0, 4)}-01-01` : day;
  };
  for (const day of dailyDays) {
    const upgrade = "upgrade_revenue_vnd" in day ? day.upgrade_revenue_vnd : 0;
    const key = bucketOf(day.revenue_day);
    const existing = grouped.get(key);
    if (existing) {
      existing.revenue_vnd += day.revenue_vnd;
      existing.upgrade_vnd += upgrade;
    } else grouped.set(key, { revenue_day: key, revenue_vnd: day.revenue_vnd, upgrade_vnd: upgrade });
  }
  const costs = new Map<string, { cost: number; expenses: number }>();
  for (const day of showCosts ? costDays : []) {
    const key = bucketOf(day.date.slice(0, 10));
    const sum = costs.get(key) ?? { cost: 0, expenses: 0 };
    costs.set(key, { cost: sum.cost + day.cost, expenses: sum.expenses + day.expenses });
  }
  const days = [...grouped.values()].map((day) => ({ ...day, ...(costs.get(day.revenue_day) ?? { cost: 0, expenses: 0 }) }));
  const total = days.reduce((sum, day) => sum + day.revenue_vnd, 0);
  const orders = orderDays.reduce((sum, day) => sum + day.paid_orders, 0);
  const paidPlans = planRevenue?.days.reduce((sum, day) => sum + day.paid_payments, 0) ?? 0;
  const upgradeTotal = planRevenue?.days.reduce((sum, day) => sum + day.upgrade_revenue_vnd, 0) ?? 0;
  const peak = Math.max(0, ...days.flatMap((day) => [day.revenue_vnd, day.cost, day.expenses]));
  const targetStep = Math.max(1, peak / 4 || 250_000);
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= targetStep) ?? 10) * magnitude;
  // Only as many round steps as the peak needs (2 to 4), so the line or columns fill the plot height.
  const tickCount = Math.min(4, Math.max(2, Math.ceil(peak / step)));
  const scaleMax = tickCount * step;
  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => {
    const value = (tickCount - index) * step;
    return { y: 92 - value / scaleMax * 84, value };
  });
  // A bucket can go below zero when an earlier sale is reversed: its line stops at the baseline, the tooltip keeps the figure.
  const plotY = (value: number) => 92 - Math.max(0, value) / scaleMax * 84;
  const points = days.map((day, index) => ({
    ...day,
    label: period === "year" ? day.revenue_day.slice(0, 4) : period === "month" ? `${day.revenue_day.slice(5, 7)}/${day.revenue_day.slice(0, 4)}` : dayLabel.format(new Date(day.revenue_day)),
    fullLabel: period === "year" ? day.revenue_day.slice(0, 4) : period === "month" ? `${day.revenue_day.slice(5, 7)}/${day.revenue_day.slice(0, 4)}` : fullDateLabel.format(new Date(day.revenue_day)),
    x: (index + 0.5) * 100 / days.length,
    y: plotY(day.revenue_vnd),
    costY: plotY(day.cost),
    expensesY: plotY(day.expenses),
    /** Share of the plot height for the stacked columns (admin): renewals/new below, upgrades on top. */
    baseHeight: (day.revenue_vnd - day.upgrade_vnd) / scaleMax * 84,
    upgradeHeight: day.upgrade_vnd / scaleMax * 84,
  }));
  const bars = !showMetrics;
  const periodWord = period === "week" ? "Tuần từ" : period === "month" ? "Tháng" : period === "year" ? "Năm" : "Ngày";
  // One direct label: the highest bucket (selective labels, never a number on every point).
  const peakPoint = points.some((point) => point.revenue_vnd > 0) ? points.reduce((best, point) => (point.revenue_vnd > best.revenue_vnd ? point : best), points[0]) : null;
  const areaPath = points.length
    ? `M ${points[0].x} 92 ${points.map(({ x, y }) => `L ${x} ${y}`).join(" ")} L ${points[points.length - 1].x} 92 Z`
    : "";

  const revenueCard = (
    <section id="overview-revenue" className="overview-revenue-card" aria-labelledby="overview-revenue-title">
      <header className="overview-revenue-heading">
        <div>
          <h2 id="overview-revenue-title">{showMetrics ? "Doanh thu" : "Doanh thu gói dịch vụ"}</h2>
          {range ? <span>{range.label}</span> : !customRange && <span>{period === "day" ? "7 ngày gần nhất" : period === "week" ? "12 tuần gần đây" : period === "month" ? "12 tháng gần đây" : "5 năm gần đây"}</span>}
        </div>
        {!range && <Form key={`${chartFrom}:${toDate}`} className="overview-revenue-filter" action={path} scroll={false}>
          <label>Từ ngày<input type="date" name="revenue_from" defaultValue={chartFrom} required /></label>
          <label>Đến ngày<input type="date" name="revenue_to" defaultValue={toDate} required /></label>
          <button type="submit">Áp dụng</button>
          {customRange && <Link href={path} scroll={false}>Về 7 ngày gần nhất</Link>}
        </Form>}
      </header>
      <nav className="overview-revenue-periods" aria-label={range ? "Xem doanh thu theo" : "Chu kỳ biểu đồ doanh thu"}>
        {([ ["day", "Ngày"], ["week", "Tuần"], ["month", "Tháng"], ["year", "Năm"] ] as const).filter(([value]) => groupings.includes(value)).map(([value, label]) => (
          <Link key={value} href={`${path}?${range ? range.query + "&" : ""}revenue_period=${value}#overview-revenue`} scroll={false} aria-current={!customRange && period === value ? "true" : undefined}>{label}<LinkPending /></Link>
        ))}
      </nav>
      {rangeError && <p className="overview-revenue-error" role="alert">Chọn khoảng ngày hợp lệ, tối đa 366 ngày. Ngày kết thúc phải từ ngày bắt đầu trở đi.</p>}
      {error && <p className="overview-revenue-error" role="alert">Chưa tải được số liệu doanh thu.</p>}
      {!rangeError && !error && (
        <>
          {!showMetrics && (
            <div className="overview-revenue-summary">
              <div><span>Tổng phí đã thu</span><strong>{currency.format(total)}</strong></div>
              <div><span>Mua mới và gia hạn</span><strong>{currency.format(total - upgradeTotal)}</strong></div>
              <div><span>Nâng cấp gói</span><strong>{currency.format(upgradeTotal)}</strong></div>
            </div>
          )}
          <h3 className="overview-revenue-chartTitle">{showCosts ? "Doanh thu, giá vốn và chi phí" : "Doanh thu"} theo {period === "week" ? "tuần" : period === "month" ? "tháng" : period === "year" ? "năm" : "ngày"} <span>(₫)</span></h3>
          {(showMetrics ? orders : paidPlans) === 0 && <p className="overview-revenue-empty">{showCosts ? "Chưa có đơn được ghi nhận doanh thu trong kỳ này." : showMetrics ? "Chưa có đơn đã thanh toán trong kỳ này." : "Chưa có giao dịch gói đã xác nhận trong kỳ này."}</p>}
          {costDays === "error" && <p className="overview-revenue-error" role="alert">Chưa tải được giá vốn và chi phí. Vui lòng tải lại trang.</p>}
          {showCosts && (
            <ul className="overview-revenue-legend" aria-label="Chú thích">
              <li><span className="overview-revenue-swatch" data-series="base" aria-hidden="true" />Doanh thu</li>
              <li><span className="overview-revenue-swatch" data-series="cost" aria-hidden="true" />Giá vốn hàng bán</li>
              <li><span className="overview-revenue-swatch" data-series="expenses" aria-hidden="true" />Chi phí vận hành</li>
            </ul>
          )}
          {bars && (
            <ul className="overview-revenue-legend" aria-label="Chú thích">
              <li><span className="overview-revenue-swatch" data-series="base" aria-hidden="true" />Mua mới và gia hạn</li>
              <li><span className="overview-revenue-swatch" data-series="upgrade" aria-hidden="true" />Nâng cấp gói</li>
            </ul>
          )}
          <div className="overview-revenue-scroll">
            <div className="overview-revenue-chart" data-kind={bars ? "bars" : "area"} data-dense={points.length > 14 || undefined}
              style={{ minWidth: points.length > 7 ? 62 + points.length * 38 : undefined }}>
              <div className="overview-revenue-axis" aria-hidden="true">
                {ticks.map(({ y, value }) => <span key={y} style={{ top: `${y}%` }}>{axisLabel(value)}</span>)}
              </div>
              <div className="overview-revenue-plot">
                <svg className="overview-revenue-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="overview-revenue-fill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="#216cdb" stopOpacity="0.26" />
                      <stop offset="1" stopColor="#216cdb" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {ticks.map(({ y }) => (
                    <line key={y} x1="0" x2="100" y1={y} y2={y} vectorEffect="non-scaling-stroke" data-baseline={y === 92 || undefined} />
                  ))}
                  {!bars && points.length > 0 && <>
                    <path className="overview-revenue-area" d={areaPath} fill="url(#overview-revenue-fill)" />
                    {showCosts && <>
                      <polyline data-series="expenses" points={points.map(({ x, expensesY }) => `${x},${expensesY}`).join(" ")} vectorEffect="non-scaling-stroke" />
                      <polyline data-series="cost" points={points.map(({ x, costY }) => `${x},${costY}`).join(" ")} vectorEffect="non-scaling-stroke" />
                    </>}
                    <polyline points={points.map(({ x, y }) => `${x},${y}`).join(" ")} vectorEffect="non-scaling-stroke" />
                  </>}
                </svg>
                {points.map((point, index) => {
                  const amount = currency.format(point.revenue_vnd);
                  const base = point.revenue_vnd - point.upgrade_vnd;
                  const top = showCosts ? Math.min(point.y, point.costY, point.expensesY) : point.y;
                  return (
                    <button
                      className="overview-revenue-column"
                      type="button"
                      key={point.revenue_day}
                      style={{ left: `${index * 100 / points.length}%`, width: `${100 / points.length}%`, ["--point-y" as string]: `${top}%`, animationDelay: `${index * 35}ms` }}
                      aria-label={bars
                        ? `${periodWord} ${point.fullLabel}: tổng ${amount}, mua mới và gia hạn ${currency.format(base)}, nâng cấp ${currency.format(point.upgrade_vnd)}`
                        : showCosts ? `${periodWord} ${point.fullLabel}: doanh thu ${amount}, giá vốn ${currency.format(point.cost)}, chi phí ${currency.format(point.expenses)}`
                        : `${periodWord} ${point.fullLabel}: ${amount}`}
                      data-tooltip-below={top < (showCosts ? 55 : 38)}
                      data-edge={index < 2 ? "start" : index >= points.length - 2 ? "end" : undefined}
                    >
                      <span className="overview-revenue-guide" aria-hidden="true" />
                      {bars ? (
                        <span className="overview-revenue-bar" aria-hidden="true" style={{ height: `${point.baseHeight + point.upgradeHeight}%` }}>
                          {point.upgrade_vnd > 0 && <span data-series="upgrade" style={{ flexGrow: point.upgrade_vnd }} />}
                          {base > 0 && <span data-series="base" style={{ flexGrow: base }} />}
                        </span>
                      ) : (
                        <>
                          {showCosts && <>
                            <span className="overview-revenue-marker" data-series="expenses" style={{ top: `${point.expensesY}%` }} aria-hidden="true" />
                            <span className="overview-revenue-marker" data-series="cost" style={{ top: `${point.costY}%` }} aria-hidden="true" />
                          </>}
                          <span className="overview-revenue-marker" style={{ top: `${point.y}%` }} aria-hidden="true" />
                        </>
                      )}
                      <span className="overview-revenue-tooltip" aria-hidden="true">
                        <span>{periodWord} {point.fullLabel}</span>
                        {bars ? <>
                          <span className="overview-revenue-tooltip-row"><i data-series="base" />Mua mới và gia hạn<b>{currency.format(base)}</b></span>
                          <span className="overview-revenue-tooltip-row"><i data-series="upgrade" />Nâng cấp gói<b>{currency.format(point.upgrade_vnd)}</b></span>
                          <strong>Tổng {amount}</strong>
                        </> : showCosts ? <>
                          <span className="overview-revenue-tooltip-row"><i data-series="base" />Doanh thu<b>{amount}</b></span>
                          <span className="overview-revenue-tooltip-row"><i data-series="cost" />Giá vốn hàng bán<b>{currency.format(point.cost)}</b></span>
                          <span className="overview-revenue-tooltip-row"><i data-series="expenses" />Chi phí vận hành<b>{currency.format(point.expenses)}</b></span>
                        </> : <strong>{amount}</strong>}
                      </span>
                    </button>
                  );
                })}
                {peakPoint && (
                  <span className="overview-revenue-peak" aria-hidden="true" data-edge={peakPoint === points[0] ? "start" : peakPoint === points[points.length - 1] ? "end" : undefined} style={{ left: `${peakPoint.x}%`, top: `${peakPoint.y}%` }}>
                    {axisLabel(peakPoint.revenue_vnd)}
                  </span>
                )}
              </div>
              <ol className="overview-revenue-dates" aria-label="Ngày trên biểu đồ" style={{ gridTemplateColumns: `repeat(${Math.max(1, points.length)}, minmax(0, 1fr))` }}>
                {points.map((day) => <li key={day.revenue_day}><time dateTime={day.revenue_day}>{day.label}</time></li>)}
              </ol>
            </div>
          </div>
          <details className="overview-revenue-daily">
            <summary>Xem chi tiết doanh thu</summary>
            <table>
              <thead>
                <tr><th scope="col">{periodWord}</th>{bars && <><th scope="col">Mua mới và gia hạn</th><th scope="col">Nâng cấp</th></>}<th scope="col">{bars ? "Tổng" : "Doanh thu"}</th>{showCosts && <><th scope="col">Giá vốn</th><th scope="col">Chi phí</th></>}</tr>
              </thead>
              <tbody>
                {points.map((day) => (
                  <tr key={day.revenue_day}>
                    <th scope="row"><time dateTime={day.revenue_day}>{day.fullLabel}</time></th>
                    {bars && <><td>{currency.format(day.revenue_vnd - day.upgrade_vnd)}</td><td>{currency.format(day.upgrade_vnd)}</td></>}
                    <td><strong>{currency.format(day.revenue_vnd)}</strong></td>
                    {showCosts && <><td>{currency.format(day.cost)}</td><td>{currency.format(day.expenses)}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      <p className="overview-revenue-note">{showCosts
        ? "Doanh thu và giá vốn tính theo ngày đơn được ghi nhận doanh thu, đã trừ giảm giá và hoàn tiền. Chi phí tính theo ngày phát sinh. Giờ Việt Nam."
        : showMetrics ? "Ghi nhận theo ngày xác nhận thanh toán, giờ Việt Nam. Đơn hủy hoặc bị từ chối được loại khỏi thống kê."
        : "Tính phí đã xác nhận theo ngày nhận tiền, giờ Việt Nam. Giao dịch cần đối soát được loại khỏi thống kê."}</p>
      {!showMetrics && <Link className="overview-revenue-payments-link" href="/admin/plan-payments">Xem giao dịch thanh toán gói →</Link>}
    </section>
  );
  if (!showMetrics || !storeId) return revenueCard;

  // Ring order keeps red away from green (also where the ring closes, red meets blue): every adjacent
  // pair clears the colour-blind check (worst dE 9.7, palette validator), with the brighter tones.
  const groups = [
    { key: "delivering", label: "Đang giao", statuses: ["out_for_delivery"], color: "#4f8ff7" },
    { key: "completed", label: "Hoàn tất", statuses: ["completed"], color: "#22b583" },
    { key: "pending", label: "Chờ xử lý", statuses: ["pending","confirmed","preparing","ready"], color: "#f0a428" },
    { key: "cancelled", label: "Đã hủy", statuses: ["cancelled","rejected"], color: "#f46b77" },
  ];
  const statuses = range ? await range.statuses : null;
  const counts = range
    ? groups.map((group) => ({ count: statuses ? Number(statuses[group.key] ?? 0) : null, error: statuses ? null : true }))
    : await Promise.all(groups.map(group =>
      supabase.from("orders").select("id", { count: "exact", head: true })
        .eq("store_id", storeId).in("status", group.statuses)
    ));
  const totalInGroups = counts.reduce((sum, result) => sum + (result.count ?? 0), 0);
  const unavailable = counts.some(result => result.error || result.count === null);
  // Donut: part-to-whole of four states, arc length proportional to the count (src/lib/donut-chart.ts).
  const center = donutCenter;
  const radius = donutRadius;
  const circumference = donutCircumference;
  const { segments, labels } = donutLayout(groups.map((group, index) => ({ ...group, count: counts[index].count ?? 0, value: counts[index].count ?? 0 })));
  const percent = (count: number) => (count * 100 / Math.max(1, totalInGroups)).toLocaleString("vi-VN", { maximumFractionDigits: 1 });
  return <div className="merchant-revenue-layout">
    {revenueCard}
    <div className="merchant-order-side">
    <section className="merchant-order-distribution" aria-labelledby="order-distribution-title">
      <header><h2 id="order-distribution-title">Trạng thái đơn hàng</h2><small>{range ? range.label : "Toàn bộ thời gian"}</small></header>
      {unavailable ? <p role="alert">Chưa tải được trạng thái đơn hàng.</p> : !totalInGroups ? <p className="merchant-order-empty">{range ? "Chưa có đơn hàng trong kỳ này." : "Cửa hàng chưa có đơn hàng."}</p> : <>
        <div className="merchant-order-donut">
          <svg viewBox="0 0 380 250" role="img" aria-label={groups.map((group, index) => `${group.label} ${counts[index].count ?? 0} đơn`).join(", ")}>
            <g transform={`rotate(-90 ${center.x} ${center.y})`}>
              <circle className="merchant-order-donut-track" cx={center.x} cy={center.y} r={radius} />
              {segments.map((segment) => (
                <circle key={segment.label} className="merchant-order-donut-segment" data-group={segment.key} cx={center.x} cy={center.y} r={radius} stroke={segment.color}
                  strokeDasharray={`${segment.dash} ${circumference}`} strokeDashoffset={-segment.offset}>
                  <title>{`${segment.label}: ${segment.count.toLocaleString("vi-VN")} đơn (${percent(segment.count)}%)`}</title>
                </circle>
              ))}
            </g>
            {/* Centre: the total, swapped for the hovered state's count (CSS, merchant-overview.css). */}
            <g className="merchant-order-donut-center" data-center="all">
              <text className="merchant-order-donut-number" x={center.x} y={center.y + 4} textAnchor="middle">{totalInGroups.toLocaleString("vi-VN")}</text>
              <text className="merchant-order-donut-unit" x={center.x} y={center.y + 22} textAnchor="middle">đơn hàng</text>
            </g>
            {groups.map((group, index) => (
              <g key={group.key} className="merchant-order-donut-center" data-center={group.key} aria-hidden="true">
                <text className="merchant-order-donut-number" x={center.x} y={center.y + 4} textAnchor="middle">{(counts[index].count ?? 0).toLocaleString("vi-VN")}</text>
                <text className="merchant-order-donut-unit" x={center.x} y={center.y + 22} textAnchor="middle">{group.label.toLowerCase()} · {percent(counts[index].count ?? 0)}%</text>
              </g>
            ))}
            {labels.map((label) => (
              <g key={label.label} className="merchant-order-callout" data-group={label.key}>
                <path d={label.leader} stroke={label.color} />
                <circle cx={label.end.x} cy={label.end.y} r="2.5" fill={label.color} />
                <text x={label.textX} y={label.end.y - 3} textAnchor={label.right ? "start" : "end"}>{label.label}</text>
                <text className="merchant-order-callout-value" x={label.textX} y={label.end.y + 12} textAnchor={label.right ? "start" : "end"}>
                  {label.count.toLocaleString("vi-VN")} · {percent(label.count)}%
                </text>
              </g>
            ))}
          </svg>
        </div>
        <ul className="merchant-order-legend">
          {groups.map((group, index) => {
            const count = counts[index].count ?? 0;
            return (
              <li key={group.label} data-group={group.key} tabIndex={0}>
                <span className="merchant-order-swatch" style={{ backgroundColor: group.color }} aria-hidden="true" />
                <span className="merchant-order-label">{group.label}</span>
                <span className="merchant-order-count">{count.toLocaleString("vi-VN")}</span>
                <span className="merchant-order-share">{percent(count)}%</span>
              </li>
            );
          })}
        </ul>
      </>}
    </section>
    {children}
    </div>
  </div>;
}
