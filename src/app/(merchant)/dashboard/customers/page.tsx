import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  customerQuery, customerSegmentHints, customerSegments, customerSorts, customersPageSize, readCustomerFilters,
  type CustomerRow, type CustomerSegment,
} from "@/lib/customers";
import { formatPrice, requireDashboardPage } from "../data";
import { loadCustomers } from "./customers-data";
import InitialAvatar from "@/components/ui/initial-avatar";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import { Pager } from "../finance/finance-ui";
import { relativeDay } from "./relative-day";
import "./customers.css";

export const metadata: Metadata = { title: "Khách hàng | GrowDesk" };

type Search = { q?: string; segment?: string; sort?: string; page?: string };

/*
 * Customers of the store, one per phone number (orders placed online: delivery and pickup). Groups,
 * search and sort run in the database (store_customers, 202612060010); owner and manager only.
 */
export default async function CustomersPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireDashboardPage("/dashboard/customers");
  const filters = readCustomerFilters(await searchParams);
  const result = await loadCustomers(filters, customersPageSize, (filters.page - 1) * customersPageSize);
  if (result.status === "no-store") redirect("/dashboard");
  if (result.status === "plan") redirect("/merchant-plan?message=feature-required&feature=customers");
  if (result.status !== "ok") {
    return <main className="admin-content ui-page cu-page"><Header exportHref={null} />
      <p className="ui-alert ui-alert-danger" role="alert">{result.status === "migration" ? "Cần chạy migration 202612060010_store_customers.sql trước khi xem khách hàng."
        : result.status === "forbidden" ? "Chỉ chủ quán và quản lý xem được danh sách khách hàng." : "Chưa tải được danh sách khách hàng. Vui lòng tải lại trang."}</p></main>;
  }
  const { summary, segments, total, rows } = result.list;
  const pages = Math.max(1, Math.ceil(total / customersPageSize));
  const returningRate = summary.customers ? Math.round(summary.returning * 100 / summary.customers) : 0;
  const href = (changes: Partial<typeof filters>) => `/dashboard/customers${customerQuery({ ...filters, page: 1, ...changes })}`;

  return (
    <main className="admin-content ui-page cu-page">
      <Header exportHref={`/dashboard/customers/export${customerQuery({ ...filters, page: 1 })}`} />

      <section className="ui-stats" aria-label="Tổng quan khách hàng">
        <StatCard label="Tổng khách" value={summary.customers.toLocaleString("vi-VN")} note="đã đặt đơn online" />
        <StatCard label="Khách quay lại" value={`${returningRate}%`} note={`${summary.returning.toLocaleString("vi-VN")} khách từ 2 đơn`} />
        <StatCard label="Khách mới" value={summary.new.toLocaleString("vi-VN")} note="trong 30 ngày qua" />
        <StatCard label="Tổng chi tiêu" value={formatPrice(summary.spent)} note={summary.customers ? `TB ${formatPrice(Math.round(summary.spent / summary.customers))}/khách` : "đơn đã thanh toán"} />
      </section>

      <section className="ui-card cu-panel" aria-label="Danh sách khách hàng">
        <nav className="ui-segmented" aria-label="Nhóm khách">
          {(Object.keys(customerSegments) as CustomerSegment[]).map((segment) => (
            <Link key={segment} href={href({ segment })} aria-current={filters.segment === segment ? "page" : undefined} title={customerSegmentHints[segment]}>
              {customerSegments[segment]} <span className="ui-count">{segments[segment].toLocaleString("vi-VN")}</span>
            </Link>
          ))}
        </nav>

        <form className="cu-tools" method="get" role="search">
          {filters.segment !== "all" && <input type="hidden" name="segment" value={filters.segment} />}
          <label className="cu-search"><span className="sr-only">Tìm khách</span><SidebarIcon name="search" />
            <input className="ui-input" name="q" defaultValue={filters.q} maxLength={100} placeholder="Tìm theo tên hoặc số điện thoại" autoComplete="off" /></label>
          <label className="cu-sort"><span>Sắp xếp</span><select className="ui-select" name="sort" defaultValue={filters.sort}>
            {Object.entries(customerSorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button type="submit" className="ui-btn">Tìm</button>
          {filters.q && <Link className="ui-link" href={href({ q: "" })}>Xóa tìm kiếm</Link>}
        </form>

        {rows.length ? <CustomerTable rows={rows} /> : <div className="ui-empty">{filters.q || filters.segment !== "all"
          ? <><b>Không có khách nào khớp bộ lọc</b><Link className="ui-btn ui-btn-sm" href="/dashboard/customers">Xem tất cả khách</Link></>
          : <><b>Chưa có khách nào</b><p>Khách đặt đơn online (giao tận nơi hoặc tự đến lấy) sẽ hiện ở đây.</p></>}</div>}

        <Pager page={filters.page} pages={pages} total={total} unit="khách" href={(page) => href({ page })} />
      </section>
      <p className="ui-note">Khách ăn tại bàn không để lại số điện thoại nên không có trong danh sách. Tổng chi chỉ tính đơn đã thanh toán.</p>
    </main>
  );
}

function Header({ exportHref }: { exportHref: string | null }) {
  return <header className="ui-page-head">
    <div>
      <h1>Khách hàng</h1>
      <p className="ui-page-meta">Mỗi số điện thoại đặt đơn online là một khách. Xem ai hay quay lại, ai lâu chưa ghé để chăm sóc kịp.</p>
    </div>
    {exportHref && <div className="ui-page-actions"><a className="ui-btn" href={exportHref} download><SidebarIcon name="download" />Xuất Excel</a></div>}
  </header>;
}

function CustomerTable({ rows }: { rows: CustomerRow[] }) {
  return <div className="ui-table-wrap"><table className="ui-table cu-list">
    <thead><tr><th scope="col">Khách hàng</th><th scope="col">Số điện thoại</th><th scope="col" className="ui-num">Số đơn</th>
      <th scope="col" className="ui-num">Tổng chi</th><th scope="col">Đơn gần nhất</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.key}>
      <td><Link className="cu-who" href={`/dashboard/customers/${row.key}`}><InitialAvatar name={row.name} />
        <span><b>{row.name}</b><span className="cu-tags">
          {row.is_new && <span className="ui-badge ui-badge-info">Mới</span>}
          {row.is_loyal && <span className="ui-badge ui-badge-success">Khách quen</span>}
          {row.is_lapsed && <span className="ui-badge ui-badge-warning">Lâu chưa quay lại</span>}
          {row.has_account && <span className="ui-badge">Có tài khoản</span>}
        </span></span></Link></td>
      <td className="cu-phone"><a href={`tel:${row.key}`}>{row.phone}</a></td>
      <td className="ui-num cu-orders">{row.orders}<span className="cu-m-only"> đơn</span></td>
      <td className="ui-num cu-spent"><b>{formatPrice(Number(row.spent))}</b></td>
      <td className="cu-last">{relativeDay(row.last_at)}</td>
    </tr>)}</tbody>
  </table></div>;
}
