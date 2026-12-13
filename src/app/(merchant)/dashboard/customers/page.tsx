import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  customerQuery, customerSegmentHints, customerSegments, customerSorts, customersPageSize, readCustomerFilters,
  type CustomerRow, type CustomerSegment,
} from "@/lib/customers";
import { formatPrice, requireDashboardPage } from "../data";
import { loadCustomers } from "./customers-data";
import { Avatar, CustomerIcon, relativeDay } from "./customer-ui";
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
    return <main className="admin-content cu-page"><Header exportHref={null} />
      <p className="admin-error" role="alert">{result.status === "migration" ? "Cần chạy migration 202612060010_store_customers.sql trước khi xem khách hàng."
        : result.status === "forbidden" ? "Chỉ chủ quán và quản lý xem được danh sách khách hàng." : "Chưa tải được danh sách khách hàng. Vui lòng tải lại trang."}</p></main>;
  }
  const { summary, segments, total, rows } = result.list;
  const pages = Math.max(1, Math.ceil(total / customersPageSize));
  const returningRate = summary.customers ? Math.round(summary.returning * 100 / summary.customers) : 0;
  const href = (changes: Partial<typeof filters>) => `/dashboard/customers${customerQuery({ ...filters, page: 1, ...changes })}`;

  return (
    <main className="admin-content cu-page">
      <Header exportHref={`/dashboard/customers/export${customerQuery({ ...filters, page: 1 })}`} />

      <section className="cu-kpis" aria-label="Tổng quan khách hàng">
        <Kpi tone="blue" icon="users" label="Tổng khách" value={summary.customers.toLocaleString("vi-VN")} note="đã đặt đơn online" />
        <Kpi tone="green" icon="repeat" label="Khách quay lại" value={`${returningRate}%`} note={`${summary.returning.toLocaleString("vi-VN")} khách từ 2 đơn`} />
        <Kpi tone="violet" icon="spark" label="Khách mới" value={summary.new.toLocaleString("vi-VN")} note="trong 30 ngày qua" />
        <Kpi tone="amber" icon="coins" label="Tổng chi tiêu" value={formatPrice(summary.spent)} note={summary.customers ? `TB ${formatPrice(Math.round(summary.spent / summary.customers))}/khách` : "đơn đã thanh toán"} />
      </section>

      <section className="cu-card" aria-label="Danh sách khách hàng">
        <nav className="cu-segments" aria-label="Nhóm khách">
          {(Object.keys(customerSegments) as CustomerSegment[]).map((segment) => (
            <Link key={segment} href={href({ segment })} className="cu-segment" aria-current={filters.segment === segment ? "page" : undefined} title={customerSegmentHints[segment]}>
              {customerSegments[segment]} <span>{segments[segment].toLocaleString("vi-VN")}</span>
            </Link>
          ))}
        </nav>

        <form className="cu-tools" method="get" role="search">
          {filters.segment !== "all" && <input type="hidden" name="segment" value={filters.segment} />}
          <label className="cu-search"><CustomerIcon name="search" /><span className="cu-sr">Tìm khách</span>
            <input name="q" defaultValue={filters.q} maxLength={100} placeholder="Tìm theo tên hoặc số điện thoại" autoComplete="off" /></label>
          <label className="cu-sort"><span>Sắp xếp</span><select name="sort" defaultValue={filters.sort}>
            {Object.entries(customerSorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button type="submit" className="cu-button">Tìm</button>
          {filters.q && <Link className="cu-clear" href={href({ q: "" })}>Xóa tìm kiếm</Link>}
        </form>

        {rows.length ? <CustomerTable rows={rows} /> : <p className="cu-empty">{filters.q || filters.segment !== "all"
          ? "Không có khách nào khớp bộ lọc." : "Chưa có khách nào. Khách đặt đơn online (giao tận nơi hoặc tự đến lấy) sẽ hiện ở đây."}</p>}

        {pages > 1 && <nav className="cu-pages" aria-label="Phân trang">
          {filters.page > 1 ? <Link href={href({ page: filters.page - 1 })}>← Trước</Link> : <span aria-disabled="true">← Trước</span>}
          <span>Trang {filters.page} / {pages} · {total.toLocaleString("vi-VN")} khách</span>
          {filters.page < pages ? <Link href={href({ page: filters.page + 1 })}>Sau →</Link> : <span aria-disabled="true">Sau →</span>}
        </nav>}
      </section>
      <p className="cu-footnote">Mỗi số điện thoại là một khách. Khách ăn tại bàn không để lại số điện thoại nên không có trong danh sách. Tổng chi chỉ tính đơn đã thanh toán.</p>
    </main>
  );
}

function Header({ exportHref }: { exportHref: string | null }) {
  return <header className="cu-head">
    <div><h1>Khách hàng</h1></div>
    {exportHref && <a className="cu-button is-ghost" href={exportHref} download><CustomerIcon name="download" /> Xuất CSV</a>}
  </header>;
}

function Kpi({ tone, icon, label, value, note }: { tone: string; icon: Parameters<typeof CustomerIcon>[0]["name"]; label: string; value: string; note: string }) {
  return <article className="cu-kpi" data-tone={tone}>
    <span className="cu-kpi-icon"><CustomerIcon name={icon} /></span>
    <div><small>{label}</small><b>{value}</b><small>{note}</small></div>
  </article>;
}

function CustomerTable({ rows }: { rows: CustomerRow[] }) {
  return <div className="cu-table-wrap"><table className="cu-table cu-list">
    <thead><tr><th scope="col">Khách hàng</th><th scope="col">Số điện thoại</th><th scope="col" className="is-num">Số đơn</th>
      <th scope="col" className="is-num">Tổng chi</th><th scope="col">Đơn gần nhất</th><th scope="col"><span className="cu-sr">Xem</span></th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.key}>
      <td><Link className="cu-who" href={`/dashboard/customers/${row.key}`}><Avatar name={row.name} />
        <span><b>{row.name}</b><span className="cu-tags">
          {row.is_new && <span className="cu-tag" data-kind="new">Mới</span>}
          {row.is_loyal && <span className="cu-tag" data-kind="loyal">Khách quen</span>}
          {row.is_lapsed && <span className="cu-tag" data-kind="lapsed">Lâu chưa quay lại</span>}
          {row.has_account && <span className="cu-tag">Có tài khoản</span>}
        </span></span></Link></td>
      <td className="cu-phone"><a href={`tel:${row.key}`}>{row.phone}</a></td>
      <td className="is-num cu-orders">{row.orders}<span className="cu-m-only"> đơn</span></td>
      <td className="is-num cu-spent"><b>{formatPrice(Number(row.spent))}</b></td>
      <td className="cu-last"><span className="cu-when">{relativeDay(row.last_at)}</span></td>
      <td className="cu-go"><Link href={`/dashboard/customers/${row.key}`} aria-label={`Xem ${row.name}`}>›</Link></td>
    </tr>)}</tbody>
  </table></div>;
}
