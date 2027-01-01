import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import FinanceChart from "@/components/finance/finance-chart";
import Money from "@/components/finance/money";
import PeriodFilter from "@/components/finance/period-filter";
import StatCard, { StatDelta } from "@/components/ui/stat-card";
import { changeRatio, formatPercent, formatVnd, periodLabel, periodQuery, previousPeriod, readPeriod } from "@/lib/finance";
import { chartRange, expenseCategoryLabel, isDue, platformPeriodPresets, type RecurringExpense } from "@/lib/platform-finance";
import { financeErrorText, loadPlatformMonths, loadPlatformSummary, requireFinance } from "./finance-data";
import "@/components/finance/finance.css";
import "./finance.css";

export const metadata: Metadata = { title: "Tổng quan tài chính | Quản trị" };
export const instant = false;

const percent = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });

/** Change from the period before; nothing when that figure was 0. */
function Change({ value, before, good, label }: { value: number; before: number | undefined; good: "up" | "down"; label: string }) {
  const ratio = before === undefined ? null : changeRatio(value, before);
  if (ratio === null) return null;
  const tone = ratio === 0 ? "neutral" : (ratio > 0) === (good === "up") ? "positive" : "negative";
  return <StatDelta tone={tone} hint={`So với ${label}: ${formatVnd(before!)}`}>{Math.abs(ratio) > 9.99 ? (ratio > 0 ? "trên +999%" : "dưới -999%") : percent.format(ratio)}</StatDelta>;
}

/** GrowDesk's plan revenue, operating expenses and profit for a period (not the stores' sales). */
export default async function PlatformFinancePage({ searchParams }: { searchParams: Promise<{ period?: string; from?: string; to?: string }> }) {
  await connection();
  const [{ supabase }, query] = await Promise.all([requireFinance(), searchParams]);
  const period = readPeriod(query, new Date(), "this_month");
  const before = previousPeriod(period);
  const [current, previous, chart, recurring] = await Promise.all([
    loadPlatformSummary(supabase, period), before.from < "2020-01-01" ? null : loadPlatformSummary(supabase, before),
    loadPlatformMonths(supabase, chartRange(period)), supabase.rpc("platform_finance_recurring"),
  ]);
  const { summary } = current;
  const prior = previous?.summary ?? undefined;
  const priorLabel = periodLabel(before);
  const waiting = ((recurring.data ?? []) as RecurringExpense[]).reduce((sum, item) => sum + item.due.filter((month) => isDue(month, item.day_of_month, period.today)).length, 0);
  const keep = periodQuery(period);

  return (
    <main className="admin-content ui-page fi-page">
      <header className="ui-page-head">
        <div>
          <h1>Tổng quan tài chính</h1>
          <p className="ui-page-meta">Tiền của GrowDesk: phí gói dịch vụ thu được, trừ chi phí vận hành. Không gồm tiền bán hàng của các cửa hàng.</p>
        </div>
        <div className="ui-page-actions"><Link className="ui-btn" href={`/admin/finance/reports?${keep}`}>Xem báo cáo</Link></div>
      </header>
      <PeriodFilter period={period} action="/admin/finance" presets={platformPeriodPresets} />

      {!summary ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText(current.error)}</p> : <>
        {waiting > 0 && <p className="ui-alert ui-alert-warning" role="status">
          <span>Có {waiting} khoản chi hằng tháng đã tới ngày mà chưa ghi, nên lợi nhuận có thể đang cao hơn thực tế. <Link href="/admin/finance/expenses#cho-ghi">Xem và ghi</Link></span>
        </p>}
        <section className="ui-stats" aria-label="Chỉ số chính">
          <StatCard label="Doanh thu gói" value={<Money value={summary.revenue} />} note={`${summary.payments.toLocaleString("vi-VN")} lần thanh toán`}
            delta={<Change value={summary.revenue} before={prior?.revenue} good="up" label={priorLabel} />} />
          <StatCard label="Chi phí vận hành" value={<Money value={summary.expenses} />} note={`${summary.expenseCount.toLocaleString("vi-VN")} khoản chi`}
            delta={<Change value={summary.expenses} before={prior?.expenses} good="down" label={priorLabel} />} />
          <StatCard isKey label="Lợi nhuận ròng" value={<Money value={summary.profit} />} note={summary.profit < 0 ? "Kỳ này đang lỗ" : "Doanh thu trừ chi phí"}
            delta={<Change value={summary.profit} before={prior?.profit} good="up" label={priorLabel} />} />
          <StatCard label="Biên lợi nhuận" value={formatPercent(summary.margin)} note="Lợi nhuận ròng trên doanh thu" />
        </section>

        <div className="fi-grid">
          <section className="ui-card" aria-labelledby="af-trend">
            <div className="ui-card-head"><h2 id="af-trend">Thu, chi và lợi nhuận 12 tháng</h2></div>
            {chart.error ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText(chart.error)}</p>
              : <FinanceChart bucket="month" points={chart.months.map((row) => ({ date: row.month, revenue: row.revenue, spending: row.expenses, profit: row.profit }))} />}
          </section>
          <div className="fi-stack">
            <Breakdown id="af-plans" title="Doanh thu theo gói" empty="Chưa có doanh thu gói trong kỳ." total={summary.revenue}
              rows={summary.plans.map((row) => ({ key: row.code, label: row.name, amount: row.amount }))} />
            <Breakdown id="af-costs" title="Cơ cấu chi phí" empty="Chưa ghi khoản chi nào trong kỳ." total={summary.expenses}
              rows={summary.categories.map((row) => ({ key: row.category, label: expenseCategoryLabel(row.category), amount: row.amount }))}
              link={<Link className="ui-link" href={`/admin/finance/expenses?${keep}`}>{summary.expenses ? "Xem các khoản chi" : "Ghi khoản chi"}</Link>} />
          </div>
        </div>
        {summary.outsideRefunds.count > 0 && <p className="ui-note">Trong kỳ đã hoàn {formatVnd(summary.outsideRefunds.amount)} cho {summary.outsideRefunds.count} giao dịch cần đối soát (chuyển thừa, sai số tiền). Số tiền này chưa từng tính vào doanh thu nên không trừ vào lợi nhuận.</p>}
        <p className="ui-note">Doanh thu tính theo ngày nhận tiền, giờ Việt Nam: gói nhiều tháng vào hết tháng khách trả. Gói dùng thử và gói admin tặng không tính. Đây là số liệu quản trị, không thay cho sổ kế toán thuế.</p>
      </>}
    </main>
  );
}

function Breakdown({ id, title, rows, total, empty, link }: { id: string; title: string; rows: { key: string; label: string; amount: number }[]; total: number; empty: string; link?: React.ReactNode }) {
  return (
    <section className="ui-card" aria-labelledby={id}>
      <div className="ui-card-head"><h2 id={id}>{title}</h2></div>
      {rows.length ? <ul className="fi-bars">{rows.map((row) => (
        <li key={row.key}><span>{row.label}</span><b><Money value={row.amount} /> <small>{Math.round(row.amount * 100 / total)}%</small></b>
          <i style={{ width: `${Math.max(2, row.amount * 100 / rows[0].amount)}%` }} aria-hidden="true" /></li>
      ))}</ul> : <p className="ui-note">{empty}</p>}
      {link}
    </section>
  );
}
