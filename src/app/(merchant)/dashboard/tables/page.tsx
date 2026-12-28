import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { getAppOrigin, tableOrderUrl } from "@/lib/app-origin";
import { deleteStoreTable, rotateStoreTableQr, saveStoreTable } from "../actions";
import { dashboardMessages, getStoreMode, requireDashboardPage } from "../data";
import AddTableDialog, { EditTableDialog } from "./add-table-dialog";
import TableQr from "./table-qr";
import "./tables.css";

export const metadata: Metadata = { title: "Bàn & mã QR | Quản lý cửa hàng" };

type StoreTable = { id: string; name: string; area: string; qr_token: string; is_active: boolean; sort_order: number };

/*
 * Dine-in setup for a food store: the list of tables and their QR codes. Table ordering is
 * switched on and off on the overview page. Everyone in the
 * store sees and prints the codes; only the owner changes them (checked again by the database).
 */
export default async function StoreTablesPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, store, membership }, query] = await Promise.all([requireDashboardPage("/dashboard/tables"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const mode = await getStoreMode(store.id);
  if (mode !== "food") redirect("/dashboard");

  const [tablesResult, origin] = await Promise.all([
    supabase.from("store_tables").select("id, name, area, qr_token, is_active, sort_order").eq("store_id", store.id).order("sort_order").order("name"),
    getAppOrigin(),
  ]);
  const owner = membership.role === "owner";
  const message = query.message ? dashboardMessages[query.message] : undefined;
  const loadError = tablesResult.error;
  const tables = (tablesResult.data ?? []) as StoreTable[];
  const nextSortOrder = tables.reduce((highest, table) => Math.max(highest, table.sort_order), 0) + 1;

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>Bàn &amp; mã QR</h1>
          <p className="ui-page-meta">Khách quét mã trên bàn để xem thực đơn và gọi món. Bật hoặc tắt gọi món tại bàn ở trang Tổng quan.</p>
        </div>
        {!loadError && <div className="ui-page-actions">
          {tables.some((table) => table.is_active) && <Link className="ui-btn" href="/dashboard/tables/print"><SidebarIcon name="print" />In tất cả mã QR</Link>}
          {owner && <AddTableDialog action={saveStoreTable} nextSortOrder={nextSortOrder} />}
        </div>}
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {loadError ? (
        <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh sách bàn. Hãy tải lại trang; nếu vẫn lỗi, hãy liên hệ GrowDesk.</p>
      ) : <>
        {!origin && <p className="ui-alert ui-alert-danger" role="alert">Chưa tạo được địa chỉ cho mã QR. Đừng in mã lúc này, hãy liên hệ GrowDesk.</p>}
        <section className="ui-card">
          <div className="ui-card-head"><h2>Danh sách bàn</h2><span>{tables.length} bàn</span></div>
          {tables.length === 0
            ? <div className="ui-empty"><b>Chưa có bàn nào</b><p>{owner ? "Bấm “Thêm bàn” để tạo bàn và mã QR đầu tiên." : "Chủ cửa hàng cần thêm bàn trước."}</p></div>
            : <ul className="tables-grid">
              {tables.map((table) => {
                const url = tableOrderUrl(origin, table.qr_token);
                return <li key={table.id} className="table-tile" data-active={table.is_active}>
                  <div className="table-tile-qr"><TableQr url={url} size={132} label={`Mã QR gọi món ${table.name}`} /></div>
                  <div className="table-tile-body">
                    <div><strong>{table.name}</strong><small>{table.area || "Chưa ghi khu vực"}</small></div>
                    <span className={`ui-badge${table.is_active ? " ui-badge-success" : ""}`}>{table.is_active ? "Đang mở" : "Đã tắt"}</span>
                  </div>
                  <div className="table-tile-actions">
                    {table.is_active && <Link className="ui-btn ui-btn-sm" href={`/dashboard/tables/print?table=${table.id}`} aria-label={`In mã QR ${table.name}`}>In mã</Link>}
                    {owner && <EditTableDialog action={saveStoreTable} table={table} dangerActions={<>
                      <form action={rotateStoreTableQr}>
                        <input type="hidden" name="table_id" value={table.id} />
                        <ConfirmSubmit className="ui-btn ui-btn-sm" message={`Tạo mã QR mới cho ${table.name}? Mã đang in trên bàn sẽ không dùng được nữa.`}>Tạo mã QR mới</ConfirmSubmit>
                      </form>
                      <form action={deleteStoreTable}>
                        <input type="hidden" name="table_id" value={table.id} />
                        <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" danger message={`Xóa ${table.name}? Bàn đã có đơn sẽ không xóa được, khi đó hãy tắt bàn.`}>Xóa bàn</ConfirmSubmit>
                      </form>
                    </>} />}
                    {table.is_active && <a className="ui-link" href={url} target="_blank" rel="noopener">Xem trang khách</a>}
                  </div>
                </li>;
              })}
            </ul>}
        </section>
      </>}
    </main>
  );
}
