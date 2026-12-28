import { cache } from "react";
import Link from "next/link";
import { daysBetween, formatPercent, periodLabel, periodQuery, previousPeriod, profitFigures, type Period, type SummaryPoint } from "@/lib/finance";
import { formatPrice } from "./data";
import { formatQuantity, stockLevel, stockLevelLabels } from "@/lib/inventory";
import { getFinanceAccess, loadSummary } from "./finance/finance-data";
import { getStockAccess } from "./stock/stock-data";

/*
 * Ingredient stock and profit on the dashboard home, from the same database functions as their own
 * pages (inventory_overview, finance_summary). Each part is shown only to whom its page is open:
 * stock to members with inventory.manage on a plan with "inventory", profit to the owner on a plan
 * with "finance". The functions check the member and the plan again, and leave money out for staff.
 */

type StockAlert = { id: string; name: string; base_unit: string; qty: number; min_stock: number };
type StockSnapshot =
  | { status: "ok"; canSeeCost: boolean; ingredients: number; low: number; out: number; negative: number; expired: number; expiring: number; drafts: number; value: number | null; alerts: StockAlert[] }
  | { status: "error" };
type ProfitSnapshot =
  | { status: "ok"; period: Period; figures: ReturnType<typeof profitFigures>; previous: ReturnType<typeof profitFigures> | null; uncosted: number; today: { revenue: number; grossProfit: number } | null }
  | { status: "error" };

export type OperationsOverview = { stock: StockSnapshot | null; profit: ProfitSnapshot | null };

const alertCount = 5;

/** Money as on the rest of the dashboard ("380.000₫"); finance figures may carry fractions of a dong. */
const vnd = (value: number) => formatPrice(Math.round(value));

/** Stock as it is now; profit over the dashboard's period. */
export async function loadOperationsOverview(period: Period): Promise<OperationsOverview> {
  const [stockAccess, financeAccess] = await Promise.all([getStockAccess(), getFinanceAccess()]);
  const [stock, profit] = await Promise.all([
    stockAccess.status === "ok" ? loadStock(stockAccess.context.supabase, stockAccess.store.id) : null,
    financeAccess.status === "ok" ? loadProfit(financeAccess.context.supabase, financeAccess.store.id, period) : null,
  ]);
  return { stock, profit };
}

type Supabase = Extract<Awaited<ReturnType<typeof getStockAccess>>, { status: "ok" }>["context"]["supabase"];

async function loadStock(supabase: Supabase, storeId: string): Promise<StockSnapshot> {
  const { data, error } = await supabase.rpc("inventory_overview", { p_store: storeId });
  if (error || !data) return { status: "error" };
  const view = data as Record<string, unknown>;
  const n = (key: string) => Number(view[key] ?? 0);
  return {
    status: "ok", canSeeCost: view.can_see_cost === true,
    ingredients: n("ingredients"), low: n("low"), out: n("out"), negative: n("negative"),
    expired: n("expired"), expiring: n("expiring"), drafts: n("drafts"),
    value: view.value == null ? null : Number(view.value),
    alerts: (Array.isArray(view.alerts) ? view.alerts as StockAlert[] : []).slice(0, alertCount),
  };
}

/** One finance_summary per range and request: the cards and the chart usually ask for the same one. */
const summaryBetween = cache((supabase: Supabase, storeId: string, from: string, to: string) => loadSummary(supabase, storeId, { from, to }));

/** finance_summary gives one row per day up to this many days, and one per month beyond. */
const dailySummaryDays = 63;

/**
 * Cost of goods and expenses over time for the revenue chart: null when the viewer cannot see money,
 * "error" when they could not be loaded. Rows are daily, or monthly when byMonth allows it.
 */
export async function loadCostSeries(from: string, to: string, byMonth: boolean): Promise<SummaryPoint[] | "error" | null> {
  const access = await getFinanceAccess();
  if (access.status !== "ok") return null;
  const windows: [string, string][] = [];
  if (byMonth || daysBetween(from, to) <= dailySummaryDays) windows.push([from, to]);
  else {
    const day = (time: number) => new Date(time).toISOString().slice(0, 10);
    for (let time = Date.parse(from); time <= Date.parse(to); time += dailySummaryDays * 86_400_000) {
      windows.push([day(time), day(Math.min(time + (dailySummaryDays - 1) * 86_400_000, Date.parse(to)))]);
    }
  }
  const results = await Promise.all(windows.map(([first, last]) => summaryBetween(access.context.supabase, access.store.id, first, last)));
  const series: SummaryPoint[] = [];
  for (const result of results) {
    if (result.status !== "ok") return "error";
    series.push(...result.summary.series);
  }
  return series;
}

async function loadProfit(supabase: Supabase, storeId: string, period: Period): Promise<ProfitSnapshot> {
  // The previous period only feeds the change badges: when it fails the figures still show.
  const [result, before] = await Promise.all([
    summaryBetween(supabase, storeId, period.from, period.to),
    loadSummary(supabase, storeId, previousPeriod(period)),
  ]);
  if (result.status !== "ok") return { status: "error" };
  const point = result.summary.series.find((row) => row.date === period.today);
  // Today's line only when the period runs longer than today and includes it.
  const showToday = period.days > 1 && period.to === period.today;
  return {
    status: "ok",
    period,
    figures: profitFigures(result.summary),
    previous: before.status === "ok" ? profitFigures(before.summary) : null,
    uncosted: result.summary.totals.uncosted,
    today: showToday ? { revenue: point?.revenue ?? 0, grossProfit: point ? point.revenue - point.cost : 0 } : null,
  };
}

/** Task tiles for "Việc cần làm": ingredients to buy and lots to use or throw away. */
export function stockTasks(stock: StockSnapshot | null) {
  if (!stock) return [];
  const ok = stock.status === "ok";
  return [
    { key: "ingredients", label: "Nguyên liệu cần nhập", value: ok ? stock.low + stock.out : null, href: "/dashboard/stock/ingredients?filter=low", tone: "red",
      hint: ok && stock.negative > 0 ? `Có ${stock.negative.toLocaleString("vi-VN")} nguyên liệu âm kho` : "Hết hàng hoặc dưới mức tối thiểu" },
    { key: "lots", label: "Lô hàng cần xử lý", value: ok ? stock.expired + stock.expiring : null, href: "/dashboard/stock", tone: "amber",
      hint: "Hết hạn hoặc còn dưới 3 ngày" },
  ];
}

function Signed({ value }: { value: number }) {
  return <span className={value < 0 ? "mo-loss" : undefined}>{vnd(value)}</span>;
}

export default function OperationsOverviewCards({ data }: { data: OperationsOverview }) {
  const { stock, profit } = data;
  if (!stock && !profit) return null;
  return (
    <div className={stock && profit ? "mo-grid" : "mo-grid is-single"}>
      {profit && (
        <section className="mo-card mo-profit" aria-labelledby="mo-profit-title">
          <header className="mo-card-head">
            <div><h2 id="mo-profit-title">Lợi nhuận</h2><p>{profit.status === "ok" ? periodLabel(profit.period) + " · " : ""}Từ đơn đã ghi nhận doanh thu và chi phí đã nhập</p></div>
            <Link href={profit.status === "ok" ? `/dashboard/finance?${periodQuery(profit.period)}` : "/dashboard/finance"}>Tài chính →</Link>
          </header>
          {profit.status !== "ok" ? <p className="mo-muted" role="alert">Chưa tải được số liệu lợi nhuận. Vui lòng tải lại trang.</p> : <>
            <dl className="mo-figures">
              <div><dt>Doanh thu ghi nhận</dt><dd>{vnd(profit.figures.revenue)}</dd><dd className="mo-figure-note">{profit.figures.orders.toLocaleString("vi-VN")} đơn hợp lệ</dd></div>
              <div><dt>Giá vốn hàng bán</dt><dd>{vnd(profit.figures.cost)}</dd><dd className="mo-figure-note">Lợi nhuận gộp <Signed value={profit.figures.grossProfit} /></dd></div>
              <div><dt>Chi phí vận hành</dt><dd>{vnd(profit.figures.expenses)}</dd><dd className="mo-figure-note"><Link href="/dashboard/finance/expenses">Ghi chi phí</Link></dd></div>
              <div className="is-strong"><dt>Lợi nhuận ròng ước tính</dt><dd><Signed value={profit.figures.netProfit} /></dd><dd className="mo-figure-note">Biên {formatPercent(profit.figures.netMargin)}</dd></div>
            </dl>
            {profit.today && <p className="mo-profit-today">Hôm nay: doanh thu <b>{vnd(profit.today.revenue)}</b> · lợi nhuận gộp <b><Signed value={profit.today.grossProfit} /></b></p>}
            {profit.uncosted > 0 && (
              <p className="mo-notice">
                {profit.uncosted.toLocaleString("vi-VN")} phần món đã bán chưa có giá vốn, nên lợi nhuận đang cao hơn thực tế.{" "}
                <Link href="/dashboard/stock/recipes?filter=missing">Ghi công thức cho món</Link>
              </p>
            )}
            <p className="mo-caption">Doanh thu ghi nhận đã trừ giảm giá, hoàn tiền và phí giao hàng nên có thể khác doanh thu ở phần Doanh thu.</p>
          </>}
        </section>
      )}
      {stock && (
        <section className="mo-card mo-stock" aria-labelledby="mo-stock-title">
          <header className="mo-card-head">
            <div><h2 id="mo-stock-title">Kho nguyên liệu</h2><p>Tồn hiện tại của các kho</p></div>
            <Link href="/dashboard/stock">Kho →</Link>
          </header>
          {stock.status !== "ok" ? <p className="mo-muted" role="alert">Chưa tải được số liệu kho. Vui lòng tải lại trang.</p>
            : stock.ingredients === 0 ? (
              <div className="mo-empty">
                <p>Kho chưa có nguyên liệu. Thêm nguyên liệu để theo dõi tồn kho và tính giá vốn món theo công thức.</p>
                <Link className="mo-button is-ghost" href="/dashboard/stock/ingredients?add=1">+ Thêm nguyên liệu</Link>
              </div>
            ) : <>
              <dl className="mo-figures is-compact">
                <div><dt>Đang theo dõi</dt><dd>{formatQuantity(stock.ingredients)}</dd><dd className="mo-figure-note">nguyên liệu</dd></div>
                <div><dt>Sắp hết / hết</dt><dd>{formatQuantity(stock.low)} / {formatQuantity(stock.out)}</dd><dd className="mo-figure-note">{stock.negative > 0 ? `${formatQuantity(stock.negative)} âm kho` : "Không âm kho"}</dd></div>
                {stock.canSeeCost && stock.value !== null && <div><dt>Giá trị tồn</dt><dd>{vnd(stock.value)}</dd><dd className="mo-figure-note">Theo giá vốn bình quân</dd></div>}
              </dl>
              {stock.alerts.length ? (
                <ul className="mo-stock-list">{stock.alerts.map((row) => {
                  const level = stockLevel(Number(row.qty), Number(row.min_stock));
                  return (
                    <li key={row.id}>
                      <Link href={`/dashboard/stock/ingredients/${row.id}`}>{row.name}</Link>
                      <span>{formatQuantity(row.qty)} {row.base_unit}{Number(row.min_stock) > 0 && <small> / tối thiểu {formatQuantity(row.min_stock)}</small>}</span>
                      <span className={`mo-level is-${level}`}>{stockLevelLabels[level]}</span>
                    </li>
                  );
                })}</ul>
              ) : <p className="mo-ok">Không có nguyên liệu nào hết hoặc dưới mức tối thiểu.</p>}
              {stock.drafts > 0 && (
                <p className="mo-notice">
                  {stock.drafts.toLocaleString("vi-VN")} phiếu nhập hoặc kiểm kê còn nháp, chưa tính vào tồn kho.{" "}
                  <Link href="/dashboard/stock/receipts?status=draft">Xem phiếu nháp</Link>
                </p>
              )}
            </>}
        </section>
      )}
    </div>
  );
}
