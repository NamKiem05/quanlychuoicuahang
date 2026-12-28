import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { vietnamDay } from "@/lib/finance";
import { isIssueKind, issueKinds } from "@/lib/inventory";
import { loadIngredientOptions, loadWarehouses, requireStockPage, warehouseChoices, stockErrorText, stockFailure, stockNotices } from "../stock-data";
import StockDialog from "../stock-dialog";
import { Money, Pager, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../stock-ui";
import IssueForm from "./issue-form";

export const metadata: Metadata = { title: "Xuất kho | GrowDesk" };

const pageSize = 30;
type Row = { id: string; code: string; kind: string; reason: string; warehouse: string | null; issued_on: string; created_at: string; value: number | null; lines: number; created_by_name: string | null };

export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ kind?: string; page?: string; message?: string; add?: string }> }) {
  const access = await requireStockPage("/dashboard/stock/issues");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const kind = isIssueKind(query.kind) ? query.kind : "";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = stockMessages[query.message ?? ""];
  const href = (nextKind: string, nextPage: number) => {
    const params = new URLSearchParams();
    if (nextKind) params.set("kind", nextKind);
    if (nextPage > 1) params.set("page", String(nextPage));
    return `/dashboard/stock/issues${params.size ? `?${params.toString()}` : ""}`;
  };

  const description = "Nguyên liệu lấy ra khỏi kho ngoài việc bán: dùng nội bộ, sản xuất, hàng hỏng, hàng hủy. Mỗi phiếu lưu người xuất, thời gian, số lượng và giá vốn lúc xuất.";
  const [{ data, error }, ingredients, warehouses] = await Promise.all([
    supabase.rpc("inventory_issues_list", {
      p_store: store.id, p_kind: kind || null, p_from: null, p_to: null, p_limit: pageSize, p_offset: (page - 1) * pageSize,
    }),
    loadIngredientOptions(supabase, store.id),
    loadWarehouses(supabase, store.id),
  ]);
  const showWarehouse = warehouses.rows.length > 1;
  if (error || !data) return <StockError header={<StockHeader title="Xuất kho" active="/dashboard/stock/issues" description={description} />} text={stockErrorText[stockFailure(error)]} />;
  const list = data as { total: number; can_see_cost: boolean; rows: Row[] };
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));

  // Only ingredients in stock can be issued. A new issue starts with the kind the list is filtered on.
  const options = ingredients.options.filter((option) => Number(option.qty) > 0);
  const addIssue = (
    <StockDialog wide trigger={<><SidebarIcon name="plus" />Tạo phiếu xuất</>} title="Tạo phiếu xuất" detailBase="/dashboard/stock/issues" openOnLoad={query.add === "1"}
      description="Xuất nguyên liệu dùng nội bộ, phục vụ sản xuất, hàng hỏng hoặc hủy. Không đủ tồn kho thì cả phiếu không được ghi.">
      {ingredients.error ? <p className="ui-alert ui-alert-danger" role="alert">{stockErrorText[stockFailure(ingredients.error)]}</p>
        : options.length ? <IssueForm key={kind} requestKey={randomUUID()} options={options} today={vietnamDay(new Date())} kind={kind || "internal_use"} warehouses={warehouseChoices(warehouses.active)} />
        : <div className="ui-empty"><b>Chưa có nguyên liệu nào còn tồn</b><p>Nhập kho trước rồi mới xuất được.</p>
          <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/receipts?add=1"><SidebarIcon name="plus" />Tạo phiếu nhập</Link></div>}
    </StockDialog>
  );
  const header = <StockHeader title="Xuất kho" active="/dashboard/stock/issues" actions={addIssue} description={description} />;

  return (
    <main className="admin-content sk-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="ui-card" aria-label="Danh sách phiếu xuất">
        <div className="ui-segmented" role="group" aria-label="Lọc theo loại xuất">
          <Link href={href("", 1)} aria-current={!kind ? "true" : undefined}>Tất cả</Link>
          {(Object.keys(issueKinds) as (keyof typeof issueKinds)[]).map((key) => (
            <Link key={key} href={href(key, 1)} aria-current={kind === key ? "true" : undefined}>{issueKinds[key]}</Link>
          ))}
        </div>
        {list.rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Số phiếu</th><th>Ngày xuất</th><th>Loại</th>{showWarehouse && <th>Kho</th>}<th>Lý do</th><th className="ui-num">Số dòng</th>{list.can_see_cost && <th className="ui-num">Giá trị</th>}<th>Người xuất</th></tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td><Link className="ui-link" href={`/dashboard/stock/issues/${row.id}`}>{row.code}</Link></td>
                <td className="sk-nowrap">{formatDay(row.issued_on)}</td>
                <td><span className={`ui-badge${row.kind === "spoiled" || row.kind === "disposal" ? " ui-badge-danger" : ""}`} title={row.kind === "spoiled" || row.kind === "disposal" ? "Tính là hao hụt" : undefined}>{isIssueKind(row.kind) ? issueKinds[row.kind] : row.kind}</span></td>
                {showWarehouse && <td>{row.warehouse ?? "—"}</td>}
                <td className="is-text">{row.reason}</td>
                <td className="ui-num">{row.lines}</td>
                {list.can_see_cost && <td className="ui-num"><Money value={Number(row.value ?? 0)} /></td>}
                <td><small>{row.created_by_name ?? "—"}<br />{formatTime(row.created_at)}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty">
            <b>{kind ? "Chưa có phiếu xuất loại này" : "Chưa có phiếu xuất nào"}</b>
            <p>Lập phiếu xuất khi lấy nguyên liệu ra dùng ngoài việc bán, hoặc khi hàng hỏng, hết hạn phải bỏ.</p>
            {!kind && <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/issues?add=1"><SidebarIcon name="plus" />Tạo phiếu xuất</Link>}
          </div>
        )}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="phiếu" href={(target) => href(kind, target)} />
      </section>
    </main>
  );
}
