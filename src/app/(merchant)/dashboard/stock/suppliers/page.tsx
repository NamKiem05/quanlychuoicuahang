import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { requireStockPage, stockErrorText, stockFailure, stockNotices } from "../stock-data";
import { StockError, StockHeader, StockNotice, formatDay, stockMessages } from "../stock-ui";
import StockDialog from "../stock-dialog";
import SupplierForm from "./supplier-form";

export const metadata: Metadata = { title: "Nhà cung cấp | GrowDesk" };

/** List address that keeps the search text when switching between active and all suppliers. */
function listHref(search: string, all: boolean) {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (all) params.set("all", "1");
  const query = params.toString();
  return `/dashboard/stock/suppliers${query ? `?${query}` : ""}`;
}

type Row = { id: string; name: string; phone: string; address: string; contact_name: string; active: boolean; receipts: number; last_received_on: string | null };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string; all?: string; message?: string; add?: string }> }) {
  const access = await requireStockPage("/dashboard/stock/suppliers");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const search = String(query.q ?? "").trim().slice(0, 100);
  const all = query.all === "1";
  const notice = stockMessages[query.message ?? ""];
  // The add form is keyed on the list it sits above, so it comes back empty once a supplier is added.
  const header = (supplierCount = 0) => <StockHeader title="Nhà cung cấp" active="/dashboard/stock/suppliers" actions={
    <StockDialog trigger={<><SidebarIcon name="plus" />Thêm nhà cung cấp</>} title="Thêm nhà cung cấp" detailBase="/dashboard/stock/suppliers" openOnLoad={query.add === "1"}
      description="Chỉ tên là bắt buộc. Bạn có thể bổ sung thông tin sau.">
      <SupplierForm key={supplierCount} initial={{ id: null, name: "", phone: "", address: "", contactName: "", note: "" }} />
    </StockDialog>}
    description="Nơi quán mua nguyên liệu. Mỗi nhà cung cấp có lịch sử phiếu nhập và giá mua theo từng lần." />;
  const { data, error } = await supabase.rpc("inventory_suppliers_list", { p_store: store.id, p_search: search, p_include_inactive: all });
  if (error) return <StockError header={header()} text={stockErrorText[stockFailure(error)]} />;
  const rows = (Array.isArray(data) ? data : []) as Row[];

  return (
    <main className="admin-content sk-page">
      {header(rows.length)}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="ui-card" aria-label="Danh sách nhà cung cấp">
        <div className="sk-supplier-tools">
          <form className="sk-supplier-search" method="get" role="search">
            {all && <input type="hidden" name="all" value="1" />}
            <label className="sk-search"><span className="sr-only">Tìm nhà cung cấp</span>
              <input className="ui-input" name="q" defaultValue={search} maxLength={100} placeholder="Tìm theo tên hoặc số điện thoại" autoComplete="off" /></label>
            <button type="submit" className="ui-btn">Tìm</button>
          </form>
          <div className="ui-segmented" role="group" aria-label="Hiển thị">
            <Link aria-current={!all} href={listHref(search, false)}>Đang hợp tác</Link>
            <Link aria-current={all} href={listHref(search, true)}>Tất cả, kể cả đã ngừng</Link>
          </div>
        </div>
        {rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table sk-supplier-list">
            <thead><tr><th>Nhà cung cấp</th><th>Điện thoại</th><th>Người liên hệ</th><th className="ui-num">Phiếu nhập</th><th>Nhập gần nhất</th>{all && <th>Trạng thái</th>}</tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td className="sk-supplier-name"><Link className="ui-link" href={`/dashboard/stock/suppliers/${row.id}`}>{row.name}</Link>{row.address && <small>{row.address}</small>}</td>
                <td className="sk-nowrap">{row.phone ? <a className="ui-link" href={`tel:${row.phone.replace(/[^0-9+]/g, "")}`}>{row.phone}</a> : "—"}</td>
                <td>{row.contact_name || "—"}</td>
                <td className="ui-num">{row.receipts || "—"}</td>
                <td className="sk-nowrap">{row.last_received_on ? formatDay(row.last_received_on) : <span className="sk-muted">Chưa nhập</span>}</td>
                {all && <td>{row.active ? <span className="ui-badge ui-badge-success">Đang hợp tác</span> : <span className="ui-badge">Đã ngừng</span>}</td>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty">
            <b>{search ? "Không tìm thấy nhà cung cấp nào" : all ? "Chưa có nhà cung cấp nào" : "Không có nhà cung cấp đang hợp tác"}</b>
            <p>{search ? "Hãy thử từ khóa khác." : !all ? "Bấm \u201cTất cả, kể cả đã ngừng\u201d để xem nhà cung cấp đã ngừng hợp tác, hoặc thêm nhà cung cấp mới." : "Bấm \u201cThêm nhà cung cấp\u201d để ghi nơi quán hay mua hàng, dùng trong phiếu nhập và so sánh giá mua giữa các lần."}</p>
          </div>
        )}
      </section>
    </main>
  );
}
