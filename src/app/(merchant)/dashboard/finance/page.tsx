import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { expenseCategories, formatPercent, isExpenseCategory, periodQuery, profitFigures, readPeriod, seriesWithProfit } from "@/lib/finance";
import FinanceChart from "./finance-chart";
import { financeErrorText, loadSummary, requireFinancePage } from "./finance-data";
import { FinanceHeader, FinanceNotice, Money, PeriodFilter, ownerOnlyNotice } from "./finance-ui";

export const metadata: Metadata = { title: "Tổng quan tài chính | GrowDesk" };

type Search = { period?: string; from?: string; to?: string };

/*
 * Revenue, cost of goods, operating expenses and profit of the store for a period, all summed in the
 * database (finance_summary). Owner only, plan feature "finance".
 */
export default async function FinanceOverviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const period = readPeriod(await searchParams, new Date());
  const result = await loadSummary(supabase, store.id, period);
  const exportLink = <Link className="fi-button is-ghost" href={`/dashboard/finance/reports?${periodQuery(period)}`}>Báo cáo và xuất file</Link>;
  const header = <FinanceHeader title="Tổng quan tài chính" active="/dashboard/finance" period={period} actions={exportLink}
    description="Doanh thu từ đơn đã hoàn tất và đã thanh toán, trừ giá vốn món và chi phí vận hành của quán." />;

  if (result.status !== "ok") {
    return <main className="admin-content fi-page">{header}<p className="admin-error" role="alert">{financeErrorText[result.status]}</p></main>;
  }
  const { summary } = result;
  const figures = profitFigures(summary);
  const { totals } = summary;
  const points = seriesWithProfit(summary.series).map((point) => ({
    date: point.date, revenue: point.revenue, spending: point.cost + point.expenses, profit: point.netProfit,
  }));
  const empty = totals.orders === 0 && totals.revenue === 0 && summary.expenses === 0 && totals.cost === 0;
  const structure = [
    { key: "cogs", label: "Giá vốn hàng bán", amount: totals.cost },
    ...summary.categories.map((row) => ({ key: row.category, label: isExpenseCategory(row.category) ? expenseCategories[row.category] : row.category, amount: row.amount })),
  ].filter((row) => row.amount > 0);
  const spending = structure.reduce((sum, row) => sum + row.amount, 0);

  return (
    <main className="admin-content fi-page">
      {header}
      <PeriodFilter period={period} action="/dashboard/finance" />

      {totals.uncosted > 0 && (
        <p className="fi-warning" role="status">
          Có {totals.uncosted.toLocaleString("vi-VN")} phần món đã bán trong kỳ chưa có giá vốn, nên giá vốn đang thấp hơn và lợi nhuận đang cao hơn thực tế.{" "}
          <Link href="/dashboard/stock/recipes?filter=missing">Ghi công thức cho món →</Link>
        </p>
      )}

      <section className="fi-kpis" aria-label="Chỉ số chính">
        <Kpi label="Doanh thu ghi nhận" value={<Money value={figures.revenue} />} note={`${figures.orders.toLocaleString("vi-VN")} đơn hợp lệ · TB ${figures.averageOrder.toLocaleString("vi-VN")} đ/đơn`} />
        <Kpi label="Giá vốn hàng bán" value={<Money value={figures.cost} />} note={`${formatPercent(revenueShare(figures.cost, figures.revenue))} doanh thu`} />
        <Kpi label="Chi phí vận hành" value={<Money value={figures.expenses} />} note={`${summary.expense_count.toLocaleString("vi-VN")} khoản chi`} />
        <Kpi label="Lợi nhuận gộp" value={<Money value={figures.grossProfit} />} note={`Biên gộp ${formatPercent(figures.grossMargin)}`} />
        <Kpi label="Lợi nhuận ròng ước tính" value={<Money value={figures.netProfit} />} note={figures.netProfit < 0 ? "Kỳ này đang lỗ" : "Sau giá vốn và chi phí"} strong />
        <Kpi label="Biên lợi nhuận ròng" value={formatPercent(figures.netMargin)} note="Lợi nhuận ròng / doanh thu" />
      </section>

      {empty ? (
        <section className="fi-card fi-empty">
          <b>Chưa có số liệu trong kỳ này</b>
          <p>Doanh thu được ghi nhận khi đơn đã hoàn tất và đã thanh toán. Hãy chọn khoảng thời gian khác, hoặc bắt đầu bằng việc khai báo giá vốn món và ghi các khoản chi của quán.</p>
          <div><Link className="fi-button" href="/dashboard/finance/costs">Khai báo giá vốn</Link> <Link className="fi-button is-ghost" href="/dashboard/finance/expenses?add=1">Thêm khoản chi</Link></div>
        </section>
      ) : (
        <div className="fi-grid">
          <section className="fi-card" aria-labelledby="fi-trend">
            <h2 className="fi-card-title" id="fi-trend">Doanh thu, chi phí và lợi nhuận <small>{summary.bucket === "month" ? "theo tháng" : "theo ngày"}</small></h2>
            <FinanceChart points={points} bucket={summary.bucket} />
            <details className="fi-table-view">
              <summary>Xem bảng số liệu</summary>
              <div className="fi-table-wrap"><table className="fi-table">
                <thead><tr><th>{summary.bucket === "month" ? "Tháng" : "Ngày"}</th><th className="is-num">Đơn</th><th className="is-num">Doanh thu</th><th className="is-num">Tổng chi phí</th><th className="is-num">Lợi nhuận ròng</th></tr></thead>
                <tbody>{seriesWithProfit(summary.series).map((point) => (
                  <tr key={point.date}><td>{point.date}</td><td className="is-num">{point.orders}</td><td className="is-num"><Money value={point.revenue} /></td>
                    <td className="is-num"><Money value={point.cost + point.expenses} /></td><td className="is-num"><Money value={point.netProfit} /></td></tr>
                ))}</tbody>
              </table></div>
            </details>
          </section>

          <div className="fi-stack">
            <section className="fi-card" aria-labelledby="fi-statement">
              <h2 className="fi-card-title" id="fi-statement">Cách tính lợi nhuận</h2>
              <dl className="fi-statement">
                <div><dt>Tiền món đã bán</dt><dd><Money value={totals.gross} /></dd></div>
                <div><dt>Giảm giá quán chịu</dt><dd><Money value={-totals.discount} /></dd></div>
                <div><dt>Hoàn tiền cho khách</dt><dd><Money value={-totals.refund} /></dd></div>
                <div><dt>Phí giao khách trả</dt><dd><Money value={totals.delivery} signed /></dd></div>
                <div className="is-total"><dt>Doanh thu ghi nhận</dt><dd><Money value={figures.revenue} /></dd></div>
                <div><dt>Giá vốn hàng bán</dt><dd><Money value={-figures.cost} /></dd></div>
                <div className="is-total"><dt>Lợi nhuận gộp</dt><dd><Money value={figures.grossProfit} /></dd></div>
                <div><dt>Chi phí vận hành</dt><dd><Money value={-figures.expenses} /></dd></div>
                <div className="is-total is-final"><dt>Lợi nhuận ròng ước tính</dt><dd><Money value={figures.netProfit} /></dd></div>
              </dl>
              {totals.sponsored > 0 && <p className="fi-note">Đã gồm {totals.sponsored.toLocaleString("vi-VN")} đ giảm giá do GrowDesk tài trợ (được hoàn lại cho quán, không tính là quán chịu).</p>}
            </section>

            <section className="fi-card" aria-labelledby="fi-structure">
              <h2 className="fi-card-title" id="fi-structure">Cơ cấu chi phí <small><Money value={spending} /></small></h2>
              {structure.length ? (
                <ul className="fi-bars">
                  {structure.sort((a, b) => b.amount - a.amount).map((row) => (
                    <li key={row.key}>
                      <span>{row.label}</span>
                      <b><Money value={row.amount} /> <small>{Math.round(row.amount * 100 / spending)}%</small></b>
                      <i style={{ width: `${Math.max(2, row.amount * 100 / structure[0].amount)}%` }} aria-hidden="true" />
                    </li>
                  ))}
                </ul>
              ) : <p className="fi-note">Chưa có chi phí trong kỳ.</p>}
              <Link className="fi-link" href={`/dashboard/finance/expenses?${periodQuery(period)}`}>Xem các khoản chi →</Link>
            </section>
          </div>
        </div>
      )}
      <p className="fi-footnote">Doanh thu tính theo ngày đơn hoàn tất và đã thanh toán (giờ Việt Nam); đơn hủy không được tính. Hoàn tiền tính vào ngày ghi nhận hoàn tiền. Lợi nhuận ròng là ước tính: chỉ trừ các khoản chi bạn đã ghi trong kỳ.</p>
    </main>
  );
}

function revenueShare(part: number, revenue: number) {
  return revenue > 0 ? Math.round(part * 10_000 / revenue) / 100 : null;
}

function Kpi({ label, value, note, strong }: { label: string; value: ReactNode; note: string; strong?: boolean }) {
  return <article className={strong ? "fi-kpi is-strong" : "fi-kpi"}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}
