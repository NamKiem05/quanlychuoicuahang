import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import Money from "@/components/finance/money";
import PeriodFilter from "@/components/finance/period-filter";
import Pager from "@/components/ui/pager";
import { periodLabel, periodQuery, readPeriod } from "@/lib/finance";
import { expenseCategoryLabel, monthName, platformPeriodPresets } from "@/lib/platform-finance";
import { financeErrorText, loadPlatformEntries, loadPlatformMonths, requireFinance } from "../finance-data";
import "../../admin-list.css";
import "@/components/finance/finance.css";
import "../finance.css";

export const metadata: Metadata = { title: "Báo cáo thu chi | Quản trị" };
export const instant = false;

const pageSize = 50;
const dayText = (day: string) => day.split("-").reverse().join("/");

export default async function PlatformFinanceReport({ searchParams }: { searchParams: Promise<{ period?: string; from?: string; to?: string; page?: string }> }) {
  await connection();
  const [{ supabase }, query] = await Promise.all([requireFinance(), searchParams]);
  const period = readPeriod(query, new Date(), "this_year");
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const [{ months, error }, list] = await Promise.all([loadPlatformMonths(supabase, period), loadPlatformEntries(supabase, period, pageSize, (page - 1) * pageSize)]);
  const total = months.reduce((sum, row) => ({ payments: sum.payments + row.payments, revenue: sum.revenue + row.revenue, expenses: sum.expenses + row.expenses, profit: sum.profit + row.profit }), { payments: 0, revenue: 0, expenses: 0, profit: 0 });
  const keep = periodQuery(period);
  const count = list.entries[0]?.total ?? 0;

  return (
    <main className="admin-content ui-page fi-page">
      <header className="ui-page-head"><div><h1>Báo cáo thu chi</h1><p className="ui-page-meta">Kỳ {periodLabel(period)}. Theo ngày tiền vào, tiền ra của GrowDesk.</p></div></header>
      <PeriodFilter period={period} action="/admin/finance/reports" presets={platformPeriodPresets} />
      <section className="ui-card" aria-labelledby="af-months">
        <div className="ui-card-head"><div><h2 id="af-months">Kết quả theo tháng</h2><p>Tháng đầu và tháng cuối chỉ tính các ngày trong kỳ.</p></div><a className="ui-btn" href={`/admin/finance/reports/export?report=months&${keep}`} download>Xuất CSV</a></div>
        {error ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText(error)}</p> : <div className="ui-table-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Tháng</th><th scope="col" className="ui-num">Lần thanh toán</th><th scope="col" className="ui-num">Doanh thu gói</th><th scope="col" className="ui-num">Chi phí</th><th scope="col" className="ui-num">Lợi nhuận ròng</th></tr></thead>
          <tbody>{months.map((row) => <tr key={row.month}><td>{monthName(row.month)}</td><td className="ui-num">{row.payments.toLocaleString("vi-VN")}</td><td className="ui-num"><Money value={row.revenue} /></td><td className="ui-num"><Money value={row.expenses} /></td><td className="ui-num"><Money value={row.profit} /></td></tr>)}</tbody>
          <tfoot><tr><td><b>Cả kỳ</b></td><td className="ui-num"><b>{total.payments.toLocaleString("vi-VN")}</b></td><td className="ui-num"><b><Money value={total.revenue} /></b></td><td className="ui-num"><b><Money value={total.expenses} /></b></td><td className="ui-num"><b><Money value={total.profit} /></b></td></tr></tfoot>
        </table></div>}
      </section>
      <section className="ui-card" aria-labelledby="af-entries">
        <div className="ui-card-head"><div><h2 id="af-entries">Từng khoản thu chi</h2><p>Cộng tất cả các dòng sẽ ra lợi nhuận ròng của kỳ.</p></div><a className="ui-btn" href={`/admin/finance/reports/export?report=entries&${keep}`} download>Xuất CSV</a></div>
        {list.error ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText(list.error)}</p>
          : !list.entries.length ? <div className="ui-empty"><b>Chưa có khoản thu chi nào trong kỳ</b><p>Chọn khoảng thời gian khác, hoặc <Link href="/admin/finance/expenses">ghi khoản chi</Link>.</p></div>
          : <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Ngày</th><th scope="col">Loại</th><th scope="col">Nội dung</th><th scope="col">Cửa hàng hoặc danh mục</th><th scope="col">Mã</th><th scope="col" className="ui-num">Số tiền</th></tr></thead>
            <tbody>{list.entries.map((row) => <tr key={`${row.kind}-${row.ref}`}><td className="al-nowrap">{dayText(row.day)}</td>
              <td><span className={`ui-badge${row.kind === "income" ? " ui-badge-success" : ""}`}>{row.kind === "income" ? "Thu" : "Chi"}</span></td>
              <td>{row.title}</td><td>{row.kind === "income" ? row.detail : expenseCategoryLabel(row.detail)}</td>
              <td>{row.kind === "income" ? <span className="al-code">{row.ref}</span> : <span className="al-muted">Không có</span>}</td>
              <td className="ui-num"><Money value={row.amount} signed /></td></tr>)}</tbody>
          </table></div>}
        <Pager page={page} pages={Math.max(1, Math.ceil(count / pageSize))} total={count} unit="khoản" href={(target) => `/admin/finance/reports?${keep}&page=${target}`} />
      </section>
    </main>
  );
}
