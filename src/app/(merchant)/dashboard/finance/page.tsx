import type { Metadata } from "next";
import Link from "next/link";
import { expenseCategories, formatPercent, isExpenseCategory, periodQuery, profitFigures, readPeriod, seriesWithProfit } from "@/lib/finance";
import StatCard from "@/components/ui/stat-card";
import FinanceChart from "@/components/finance/finance-chart";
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
  const exportLink = <Link className="ui-btn" href={`/dashboard/finance/reports?${periodQuery(period)}`}>Báo cáo và xuất file</Link>;
  const header = <FinanceHeader title="Tổng quan tài chính" active="/dashboard/finance" period={period} actions={exportLink}
    description="Doanh thu từ đơn đã hoàn tất và đã thanh toán, trừ giá vốn món và chi phí vận hành của quán." />;

  if (result.status !== "ok") {
    return <main className="admin-content ui-page fi-page">{header}<p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[result.status]}</p></main>;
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
    <main className="admin-content ui-page fi-page">
      {header}
      <PeriodFilter period={period} action="/dashboard/finance" />

      {totals.uncosted > 0 && (
        <p className="ui-alert ui-alert-warning" role="status">
          Có {totals.uncosted.toLocaleString("vi-VN")} phần món đã bán trong kỳ chưa có giá vốn, nên giá vốn đang thấp hơn và lợi nhuận đang cao hơn thực tế.{" "}
          <Link href="/dashboard/stock/recipes?filter=missing">Ghi công thức cho món</Link>
        </p>
      )}

      <section className="ui-stats" data-count="3" aria-label="Chỉ số chính">
        <StatCard label="Doanh thu ghi nhận" value={<Money value={figures.revenue} />} note={`${figures.orders.toLocaleString("vi-VN")} đơn hợp lệ · TB ${figures.averageOrder.toLocaleString("vi-VN")} đ/đơn`} />
        <StatCard label="Giá vốn hàng bán" value={<Money value={figures.cost} />} note={`${formatPercent(revenueShare(figures.cost, figures.revenue))} doanh thu`} />
        <StatCard label="Chi phí vận hành" value={<Money value={figures.expenses} />} note={`${summary.expense_count.toLocaleString("vi-VN")} khoản chi`} />
        <StatCard label="Lợi nhuận gộp" value={<Money value={figures.grossProfit} />} note={`Biên gộp ${formatPercent(figures.grossMargin)}`} />
        <StatCard label="Lợi nhuận ròng ước tính" value={<Money value={figures.netProfit} />} note={figures.netProfit < 0 ? "Kỳ này đang lỗ" : "Sau giá vốn và chi phí"} isKey />
        <StatCard label="Biên lợi nhuận ròng" value={formatPercent(figures.netMargin)} note="Lợi nhuận ròng / doanh thu" />
      </section>

      {empty ? (
        <section className="ui-card"><div className="ui-empty">
          <b>Chưa có số liệu trong kỳ này</b>
          <p>Doanh thu được ghi nhận khi đơn đã hoàn tất và đã thanh toán. Hãy chọn khoảng thời gian khác, hoặc bắt đầu bằng việc khai báo giá vốn món và ghi các khoản chi của quán.</p>
          <div><Link className="ui-btn ui-btn-primary" href="/dashboard/finance/costs">Khai báo giá vốn</Link><Link className="ui-btn" href="/dashboard/finance/expenses?add=1">Thêm khoản chi</Link></div>
        </div></section>
      ) : (
        <div className="fi-grid">
          <section className="ui-card" aria-labelledby="fi-trend">
            <div className="ui-card-head"><h2 id="fi-trend">Doanh thu, chi phí và lợi nhuận</h2><span>{summary.bucket === "month" ? "theo tháng" : "theo ngày"}</span></div>
            <FinanceChart points={points} bucket={summary.bucket} />
            <details className="fi-numbers">
              <summary>Xem bảng số liệu</summary>
              <div className="ui-table-wrap"><table className="ui-table">
                <thead><tr><th>{summary.bucket === "month" ? "Tháng" : "Ngày"}</th><th className="ui-num">Đơn</th><th className="ui-num">Doanh thu</th><th className="ui-num">Tổng chi phí</th><th className="ui-num">Lợi nhuận ròng</th></tr></thead>
                <tbody>{seriesWithProfit(summary.series).map((point) => (
                  <tr key={point.date}><td>{point.date}</td><td className="ui-num">{point.orders}</td><td className="ui-num"><Money value={point.revenue} /></td>
                    <td className="ui-num"><Money value={point.cost + point.expenses} /></td><td className="ui-num"><Money value={point.netProfit} /></td></tr>
                ))}</tbody>
              </table></div>
            </details>
          </section>

          <div className="fi-stack">
            <section className="ui-card" aria-labelledby="fi-statement">
              <div className="ui-card-head"><h2 id="fi-statement">Cách tính lợi nhuận</h2></div>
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
              {totals.sponsored > 0 && <p className="ui-note">Đã gồm {totals.sponsored.toLocaleString("vi-VN")} đ giảm giá do GrowDesk tài trợ (được hoàn lại cho quán, không tính là quán chịu).</p>}
            </section>

            <section className="ui-card" aria-labelledby="fi-structure">
              <div className="ui-card-head"><h2 id="fi-structure">Cơ cấu chi phí</h2><span><Money value={spending} /></span></div>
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
              ) : <p className="ui-note">Chưa có chi phí trong kỳ.</p>}
              <Link className="ui-link" href={`/dashboard/finance/expenses?${periodQuery(period)}`}>Xem các khoản chi</Link>
            </section>
          </div>
        </div>
      )}
      <p className="ui-note">Doanh thu tính theo ngày đơn hoàn tất và đã thanh toán (giờ Việt Nam); đơn hủy không được tính. Hoàn tiền tính vào ngày ghi nhận hoàn tiền. Lợi nhuận ròng là ước tính: chỉ trừ các khoản chi bạn đã ghi trong kỳ.</p>
    </main>
  );
}

function revenueShare(part: number, revenue: number) {
  return revenue > 0 ? Math.round(part * 10_000 / revenue) / 100 : null;
}
