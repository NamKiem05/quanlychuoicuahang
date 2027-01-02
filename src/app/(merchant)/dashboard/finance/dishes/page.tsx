import type { Metadata } from "next";
import Link from "next/link";
import { dishSorts, formatPercent, periodQuery, readDishSort, readPeriod } from "@/lib/finance";
import { financeErrorText, loadDishes, requireFinancePage } from "../finance-data";
import { FinanceHeader, FinanceNotice, Money, Pager, PeriodFilter, ownerOnlyNotice } from "../finance-ui";

export const metadata: Metadata = { title: "Lợi nhuận món | GrowDesk" };

const pageSize = 30;
type Search = { period?: string; from?: string; to?: string; sort?: string; page?: string };

/*
 * Quantity, revenue (after the store's discounts and refunds, shared between the dish lines), cost and
 * gross profit of each dish over a period, grouped and sorted in the database (finance_dishes).
 */
export default async function DishProfitPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const period = readPeriod(query, new Date());
  const sort = readDishSort(query.sort);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const href = (changes: { sort?: string; page?: number }) => {
    const params = new URLSearchParams(periodQuery(period));
    const nextSort = changes.sort ?? sort;
    if (nextSort !== "profit_desc") params.set("sort", nextSort);
    if ((changes.page ?? 1) > 1) params.set("page", String(changes.page));
    return `/dashboard/finance/dishes?${params.toString()}`;
  };
  const exportLink = <a className="ui-btn" href={`/dashboard/finance/reports/export?report=dishes&format=xlsx&${periodQuery(period)}`} download>Xuất Excel</a>;
  const header = <FinanceHeader title="Lợi nhuận từng món" active="/dashboard/finance/dishes" period={period} actions={exportLink}
    description="Món nào mang lại nhiều lợi nhuận, món nào bán chạy nhưng lãi thấp." />;

  const result = await loadDishes(supabase, store.id, period, sort, pageSize, (page - 1) * pageSize);
  if (result.status !== "ok") return <main className="admin-content ui-page fi-page">{header}<p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[result.status]}</p></main>;
  const { total, rows } = result.dishes;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const uncosted = rows.some((row) => row.uncosted > 0);

  return (
    <main className="admin-content ui-page fi-page">
      {header}
      <PeriodFilter period={period} action="/dashboard/finance/dishes" hidden={sort !== "profit_desc" ? { sort } : undefined} />
      {uncosted && <p className="ui-alert ui-alert-warning" role="status">Một số món chưa có giá vốn (đánh dấu *): lợi nhuận của các món đó đang cao hơn thực tế. <Link href="/dashboard/stock/recipes?filter=missing">Ghi công thức cho món</Link></p>}

      <section className="ui-card" aria-label="Lợi nhuận từng món">
        <nav className="ui-segmented" aria-label="Sắp xếp">
          {Object.entries(dishSorts).map(([value, label]) => (
            <Link key={value} href={href({ sort: value })} aria-current={sort === value ? "true" : undefined}>{label}</Link>
          ))}
        </nav>
        {rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>#</th><th>Món</th><th className="ui-num">Đã bán</th><th className="ui-num">Doanh thu</th><th className="ui-num">Giá vốn</th><th className="ui-num">Lợi nhuận gộp</th><th className="ui-num">Biên lợi nhuận</th></tr></thead>
            <tbody>{rows.map((row, index) => (
              <tr key={row.product_id ?? `${row.name}-${index}`}>
                <td className="fi-rank">{(page - 1) * pageSize + index + 1}</td>
                <td><b>{row.name}{row.uncosted > 0 ? " *" : ""}</b>{row.uncosted > 0 && <small>{row.uncosted.toLocaleString("vi-VN")} phần chưa có giá vốn</small>}</td>
                <td className="ui-num">{row.quantity.toLocaleString("vi-VN")}</td>
                <td className="ui-num"><Money value={row.revenue} /></td>
                <td className="ui-num"><Money value={row.cost} /></td>
                <td className="ui-num"><b><Money value={row.profit} /></b></td>
                <td className="ui-num">{formatPercent(row.margin)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty"><b>Chưa có món nào được bán trong kỳ</b><p>Chỉ tính đơn đã hoàn tất và đã thanh toán. Hãy chọn khoảng thời gian khác.</p></div>
        )}
        <Pager page={page} pages={pages} total={total} unit="món" href={(target) => href({ page: target })} />
      </section>
      <p className="ui-note">Doanh thu của món đã trừ phần giảm giá quán chịu và phần hoàn tiền chia theo giá trị từng món; không gồm phí giao. Giá vốn là giá tại thời điểm bán; đơn đã trừ kho lấy đúng giá trị nguyên liệu đã trừ.</p>
    </main>
  );
}
