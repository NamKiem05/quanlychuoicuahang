import StatCard from "@/components/ui/stat-card";
import type { Metadata } from "next";
import Link from "next/link";
import { readPeriod } from "@/lib/finance";
import { isIssueKind, isMovementFilter, isMovementKind, issueKinds, movementFilters, movementKinds } from "@/lib/inventory";
import { PeriodFilter } from "../../finance/finance-ui";
import { loadIngredientOptions, loadWarehouses, requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../stock-data";
import { Money, Pager, Qty, StockError, StockHeader, StockNotice, formatDay, formatTime } from "../stock-ui";

export const metadata: Metadata = { title: "Lịch sử kho | GrowDesk" };

const pageSize = 50;
type Search = { period?: string; from?: string; to?: string; ingredient?: string; kind?: string; warehouse?: string; page?: string };
type Row = {
  id: number; kind: string; occurred_on: string; created_at: string; ingredient_id: string; ingredient: string; code: string; base_unit: string;
  qty_delta: number; qty_after: number; unit_cost: number | null; value_delta: number | null; document_id: string; document: string | null; detail: string | null; created_by_name: string | null;
  warehouse?: string | null; counterpart?: string | null;
};
type List = { total: number; can_see_cost: boolean; value_in: number | null; value_out: number | null; rows: Row[] };
const documentPath: Record<string, string> = { receipt: "receipts", issue: "issues", count: "counts", sale: "sales", transfer_out: "transfers", transfer_in: "transfers" };

export default async function StockHistoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireStockPage("/dashboard/stock/history");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const period = readPeriod({ period: query.period ?? "30d", from: query.from, to: query.to }, new Date());
  const ingredient = uuidPattern.test(String(query.ingredient ?? "")) ? String(query.ingredient) : "";
  const kind = isMovementFilter(query.kind) ? query.kind : "";
  const warehouseList = await loadWarehouses(supabase, store.id);
  const several = warehouseList.rows.length > 1;
  const warehouse = warehouseList.rows.find((row) => row.id === query.warehouse)?.id ?? "";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const filters = { period: period.preset, ...(period.preset === "custom" ? { from: period.from, to: period.to } : {}), ingredient, kind, warehouse };
  const href = (target: number) => {
    const params = new URLSearchParams(Object.entries({ ...filters, page: target > 1 ? String(target) : "" }).filter(([, value]) => value));
    return `/dashboard/stock/history?${params.toString()}`;
  };

  const header = <StockHeader title="Lịch sử kho" active="/dashboard/stock/history"
    description="Mọi lần nhập, xuất, điều chuyển, kiểm kê đã xác nhận và nguyên liệu trừ theo đơn bán, theo thứ tự thời gian. Sổ kho không sửa được: sai sót được điều chỉnh bằng chứng từ mới." />;
  const [listResult, { options }] = await Promise.all([
    supabase.rpc("inventory_transactions_list", {
      p_store: store.id, p_from: period.from, p_to: period.to, p_ingredient: ingredient || null, p_kind: kind || null,
      p_limit: pageSize, p_offset: (page - 1) * pageSize, p_warehouse: warehouse || null,
    }),
    loadIngredientOptions(supabase, store.id),
  ]);
  if (listResult.error || !listResult.data) return <StockError header={header} text={stockErrorText[stockFailure(listResult.error)]} />;
  const list = listResult.data as List;
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));

  return (
    <main className="admin-content sk-page">
      {header}
      <PeriodFilter period={period} action="/dashboard/stock/history" hidden={{ ingredient, kind, warehouse }} />
      {list.can_see_cost && (
        <section className="ui-stats" data-count="3" aria-label="Giá trị nhập xuất trong kỳ">
          <StatCard label="Giá trị vào kho" value={<Money value={Number(list.value_in ?? 0)} />} note={several ? "Nhập kho, chuyển đến và kiểm kê thừa" : "Nhập kho và kiểm kê thừa"} />
          <StatCard label="Giá trị ra khỏi kho" value={<Money value={Number(list.value_out ?? 0)} />} note={several ? "Bán hàng, xuất kho, chuyển đi và kiểm kê thiếu" : "Bán hàng, xuất kho và kiểm kê thiếu"} />
          <StatCard label="Số lần biến động" value={Number(list.total).toLocaleString("vi-VN")} note="Theo bộ lọc" />
        </section>
      )}
      <section className="ui-card" aria-label="Sổ kho">
        <form className="sk-filters" method="get">
          <input type="hidden" name="period" value={period.preset} />
          {period.preset === "custom" && <><input type="hidden" name="from" value={period.from} /><input type="hidden" name="to" value={period.to} /></>}
          <label className="ui-field"><span>Nguyên liệu</span>
            <select className="ui-select" name="ingredient" defaultValue={ingredient}>
              <option value="">Tất cả nguyên liệu</option>
              {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select></label>
          <label className="ui-field"><span>Loại</span>
            <select className="ui-select" name="kind" defaultValue={kind}>
              <option value="">Tất cả</option>
              {Object.entries(movementFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          {several && (
            <label className="ui-field"><span>Kho</span>
              <select className="ui-select" name="warehouse" defaultValue={warehouse}>
                <option value="">Tất cả kho</option>
                {warehouseList.rows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select></label>
          )}
          <button type="submit" className="ui-btn">Lọc</button>
          {(ingredient || kind || warehouse) && <Link className="ui-link" href={`/dashboard/stock/history?period=${period.preset}${period.preset === "custom" ? `&from=${period.from}&to=${period.to}` : ""}`}>Xóa bộ lọc</Link>}
        </form>
        {list.rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Ngày</th><th>Loại</th><th>Chứng từ</th><th>Nguyên liệu</th>{several && <th>Kho</th>}<th className="ui-num">Thay đổi</th><th className="ui-num">{several ? "Tồn kho đó sau" : "Tồn sau"}</th>
              {list.can_see_cost && <><th className="ui-num">Giá vốn / đơn vị</th><th className="ui-num">Giá trị</th></>}<th>Người thực hiện</th></tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td className="sk-nowrap">{formatDay(row.occurred_on)}</td>
                <td><span className="ui-badge">{isMovementKind(row.kind) ? movementKinds[row.kind] : row.kind}</span>
                  {row.detail && isIssueKind(row.detail) && <small>{issueKinds[row.detail]}</small>}</td>
                <td>{row.document ? <Link className="ui-link" href={`/dashboard/stock/${documentPath[row.kind] ?? "history"}/${row.document_id}`}>{row.document}</Link> : "—"}</td>
                <td><Link className="ui-link" href={`/dashboard/stock/ingredients/${row.ingredient_id}`}>{row.ingredient}</Link></td>
                {several && <td className="sk-nowrap">{row.warehouse ?? "—"}{row.counterpart && <small>{row.kind === "transfer_out" ? `đến ${row.counterpart}` : `từ ${row.counterpart}`}</small>}</td>}
                <td className="ui-num"><Qty value={Number(row.qty_delta)} unit={row.base_unit} signed /></td>
                <td className="ui-num"><Qty value={Number(row.qty_after)} unit={row.base_unit} /></td>
                {list.can_see_cost && <>
                  <td className="ui-num">{Number(row.unit_cost ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} đ</td>
                  <td className="ui-num"><Money value={Number(row.value_delta ?? 0)} signed /></td>
                </>}
                <td><small>{row.created_by_name ?? "—"}<br />{formatTime(row.created_at)}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <div className="ui-empty"><b>Không có biến động nào trong kỳ</b><p>Hãy đổi khoảng thời gian hoặc bộ lọc.</p></div>}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="dòng" href={href} />
      </section>
    </main>
  );
}
