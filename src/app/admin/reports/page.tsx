import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { loadServicePlans } from "@/lib/merchant-plans";
import { loadCurrentPlanMetrics, loadMonthPlanRevenue } from "@/lib/admin/plan-metrics";
import StatCard from "@/components/ui/stat-card";
import PlanLifecyclePanel, { type PlanLifecycle } from "./plan-lifecycle";
import "./reports.css";

export const metadata = { title: "Báo cáo kinh doanh | Quản trị" };
type Report = { month: string; new_stores: number; total_stores: number; active_stores: number; revenue: number; basic_revenue: number; plus_revenue: number; upgrade_count: number; payment_count: number; active_basic: number; active_plus: number; monthly_revenue: { month: string; amount: number }[] };
const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const number = new Intl.NumberFormat("vi-VN");
/** Short figure above a column: "1,2 Tr". */
const short = new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const vietnamDate = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
function currentMonth() { return vietnamDate.format(new Date()).slice(0, 7); }
function monthLabel(value: string) { return `${value.slice(5, 7)}/${value.slice(0, 4)}`; }

export default async function BusinessReports({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "reports.view");
  // Plan prices come from the catalog (service_plans).
  const plansRequest = loadServicePlans(supabase);
  const current = currentMonth();
  const valid = typeof query.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month) && query.month >= "2010-01" && query.month <= current;
  const month = valid ? query.month! : current;
  // Any number of catalog plans: current accounts and revenue per plan are computed from payments.
  const [result, recurring, monthRevenue, lifecycleResult] = await Promise.all([
    supabase.rpc("get_admin_business_report", { report_month: `${month}-01` }),
    plansRequest.then(({ plans }) => loadCurrentPlanMetrics(supabase, plans)),
    plansRequest.then(({ plans }) => loadMonthPlanRevenue(supabase, plans, month)),
    supabase.rpc("get_admin_plan_lifecycle", { report_month: `${month}-01` }),
  ]);
  const { plans } = await plansRequest;
  const data = result.data as Report | null;
  const lifecycle = lifecycleResult.error ? null : lifecycleResult.data as PlanLifecycle | null;
  const estimatedMrr = recurring.totalMrr;
  const activeRatio = data && Number(data.total_stores) > 0 ? Number(data.active_stores) / Number(data.total_stores) : null;
  const series = data?.monthly_revenue ?? [];
  const peak = Math.max(1, ...series.map((item) => Number(item.amount)));
  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Báo cáo kinh doanh</h1><p className="ui-page-meta">Theo dõi cửa hàng và doanh thu gói dịch vụ.</p></div>
      <form className="ui-page-actions" method="get">
        <label className="ui-field">Tháng báo cáo<input className="ui-input" type="month" name="month" min="2010-01" max={current} defaultValue={month} required /></label>
        <button className="ui-btn ui-btn-primary" type="submit">Xem báo cáo</button>
      </form>
    </header>
    {query.month !== undefined && !valid && <p className="ui-alert ui-alert-danger" role="alert">Tháng không hợp lệ; đang hiển thị tháng hiện tại.</p>}
    {result.error || !data ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được báo cáo. Cần chạy migration 202611180014_admin_business_report.sql sau các migration gói dịch vụ.</p> : <>
      <section className="ui-stats" aria-label="Chỉ số kinh doanh">
        <StatCard isKey label="Doanh thu tháng" value={currency.format(data.revenue)} note={`${number.format(data.payment_count)} giao dịch đã xác nhận`} />
        <StatCard label="Cửa hàng mới" value={number.format(data.new_stores)} note={`Đăng ký trong tháng ${monthLabel(data.month)}`} />
        <StatCard label="Tỷ lệ hoạt động" value={activeRatio === null ? "—" : percent.format(activeRatio)} note={`${number.format(data.active_stores)} / ${number.format(data.total_stores)} cửa hàng hiện có`} />
        <StatCard label="Số lần nâng cấp" value={number.format(data.upgrade_count)} note="Thanh toán nâng cấp hợp lệ trong tháng" />
      </section>
      <p className="ui-note"><b>Phạm vi số liệu:</b> doanh thu là phí gói đã xác nhận theo ngày nhận tiền, giờ Việt Nam; không bao gồm doanh thu bán hàng của cửa hàng hoặc giao dịch cần đối soát. Cửa hàng mới được tính từ dữ liệu còn tồn tại. Trạng thái hoạt động và số gói còn hạn được tính tại thời điểm xem.</p>

      <div className="rp-grid">
        <section className="ui-card" aria-labelledby="rp-revenue">
          <header className="ui-card-head"><div><h2 id="rp-revenue">Doanh thu theo tháng</h2><p>12 tháng đến tháng {monthLabel(data.month)}</p></div><Link href="/admin/plan-payments">Xem giao dịch</Link></header>
          <ol className="rp-bars">{series.map((item) => <li key={item.month} title={`Tháng ${monthLabel(item.month)}: ${currency.format(item.amount)}`}>
            <span className="sr-only">Tháng {monthLabel(item.month)}: {currency.format(item.amount)}</span>
            <div aria-hidden="true">
              {Number(item.amount) > 0 && <b>{short.format(item.amount)}</b>}
              <i style={{ height: `${Number(item.amount) / peak * 100}%` }} />
            </div>
            <small aria-hidden="true">{`${item.month.slice(5, 7)}/${item.month.slice(2, 4)}`}</small>
          </li>)}</ol>
          <details className="rp-details"><summary>Xem số tiền từng tháng</summary>
            <dl className="rp-rows">{series.map((item) => <div key={item.month}><dt>{monthLabel(item.month)}</dt><dd>{currency.format(item.amount)}</dd></div>)}</dl>
          </details>
        </section>
        <div className="rp-side">
          <section className="ui-card" aria-labelledby="rp-plans">
            <header className="ui-card-head"><div><h2 id="rp-plans">Doanh thu theo gói</h2><p>Tháng {monthLabel(data.month)}</p></div></header>
            <dl className="rp-rows">
              {monthRevenue.rows.length ? monthRevenue.rows.map((row) => <div key={row.code}><dt>{row.name}</dt><dd>{currency.format(row.amount)}</dd></div>)
                : <div><dt>Chưa có doanh thu gói trong tháng</dt><dd>{currency.format(0)}</dd></div>}
              <div className="is-total"><dt>Tổng phí đã xác nhận</dt><dd>{currency.format(data.revenue)}</dd></div>
            </dl>
          </section>
          <section className="ui-card" aria-labelledby="rp-methods">
            <header className="ui-card-head"><div><h2 id="rp-methods">Phương thức thanh toán</h2><p>Tháng {monthLabel(data.month)}</p></div></header>
            <dl className="rp-rows"><div><dt>Chuyển khoản QR · SePay</dt><dd>{currency.format(data.revenue)}</dd></div></dl>
            <p className="ui-note rp-note">Luồng thanh toán gói đã xác nhận hiện dùng giao dịch SePay; các khoản cần đối soát không được tính.</p>
          </section>
        </div>
      </div>

      <section className="ui-card" aria-labelledby="rp-recurring">
        <header className="ui-card-head"><div><h2 id="rp-recurring">Ước tính doanh thu theo gói còn hạn</h2><p>Tính tại thời điểm xem, không phụ thuộc tháng đang chọn.</p></div></header>
        <dl className="rp-figures">
          <div><dt>Mỗi tháng (MRR tham khảo)</dt><dd>{currency.format(estimatedMrr)}</dd></div>
          <div><dt>Cả năm (ARR tham khảo)</dt><dd>{currency.format(estimatedMrr * 12)}</dd></div>
          <div><dt>Gói còn hiệu lực</dt><dd>{number.format(recurring.paidAccounts)}</dd></div>
        </dl>
        <p className="ui-note rp-note">Ước tính bằng tổng giá mỗi tháng mà các tài khoản đang có gói đã trả (giá lúc mua, chia theo số tháng của kỳ); không tính tài khoản đang dùng thử. ARR bằng 12 lần số này. Hệ thống gia hạn thủ công, nên đây không phải doanh thu định kỳ thực thu hoặc cam kết gia hạn. Không tính cửa hàng cũ chưa liên kết tài khoản thanh toán.</p>
      </section>
      {lifecycle ? <PlanLifecyclePanel data={lifecycle} isCurrentMonth={month === current} />
        : <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được vòng đời gói. Cần chạy migration 202612090002_admin_plan_lifecycle.sql.</p>}
    </>}
  </main>;
}
