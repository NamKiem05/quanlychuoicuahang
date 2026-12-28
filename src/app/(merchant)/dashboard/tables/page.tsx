import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { getAppOrigin, tableOrderUrl } from "@/lib/app-origin";
import { deleteStoreTable, rotateStoreTableQr, saveStoreTable } from "../actions";
import { dashboardMessages, getStoreMode, requireDashboardPage } from "../data";
import AddTableDialog, { EditTableDialog } from "./add-table-dialog";
import TableQr, { ConfirmButton } from "./table-qr";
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
  // Missing column / table (migration not run) versus any other failure (permissions, network).
  const migrationMissing = Boolean(loadError && ["42703", "42P01", "PGRST204", "PGRST205"].includes(loadError.code));
  const tables = (tablesResult.data ?? []) as StoreTable[];
  const nextSortOrder = tables.reduce((highest, table) => Math.max(highest, table.sort_order), 0) + 1;

  return (
    <main className="admin-content tables-page">
      <div className="dashboard-kicker">GỌI MÓN TẠI BÀN</div>
      <h1 className="admin-page-title">Bàn &amp; mã QR</h1>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {loadError ? (
        <p className="tables-alert" role="alert">{migrationMissing
          ? "Chưa tải được dữ liệu bàn. Hãy chạy các migration 202612020001, 202612020002 và 202612020003 (gọi món tại bàn) rồi tải lại trang."
          : "Chưa tải được dữ liệu bàn. Hãy tải lại trang; nếu vẫn lỗi, hãy liên hệ hỗ trợ."}</p>
      ) : <>
        <section className="tables-card">
          <div className="tables-list-heading">
            <h2>Danh sách bàn <small>{tables.length} bàn</small></h2>
            <div className="tables-list-actions">
              {tables.some((table) => table.is_active) && <Link className="tables-button" href="/dashboard/tables/print">In tất cả mã QR</Link>}
              {owner && <AddTableDialog action={saveStoreTable} nextSortOrder={nextSortOrder} />}
            </div>
          </div>
          {tables.length === 0
            ? <p className="tables-empty">{owner ? "Chưa có bàn nào. Bấm “+ Thêm bàn” để tạo bàn và mã QR." : "Chưa có bàn nào. Chủ cửa hàng cần thêm bàn trước."}</p>
            : <ul className="tables-grid">
              {tables.map((table) => {
                const url = tableOrderUrl(origin, table.qr_token);
                return <li key={table.id} className="table-tile" data-active={table.is_active}>
                  <div className="table-tile-qr"><TableQr url={url} size={132} label={`Mã QR gọi món ${table.name}`} /></div>
                  <div className="table-tile-body">
                    <strong>{table.name}</strong>
                    <span>{table.area || "Chưa ghi khu vực"}</span>
                    <span className={table.is_active ? "table-tile-status" : "table-tile-status is-off"}>{table.is_active ? "Đang mở" : "Đã tắt"}</span>
                  </div>
                  <div className="table-tile-actions">
                    {table.is_active && <Link className="tables-link" href={`/dashboard/tables/print?table=${table.id}`}>In mã</Link>}
                    {table.is_active && <a className="tables-link" href={url} target="_blank" rel="noopener">Xem trang khách ↗</a>}
                    {owner && <EditTableDialog action={saveStoreTable} table={table} dangerActions={<>
                      <form action={rotateStoreTableQr}>
                        <input type="hidden" name="table_id" value={table.id} />
                        <ConfirmButton className="tables-link" message={`Tạo mã QR mới cho ${table.name}? Mã đang in trên bàn sẽ không dùng được nữa.`}>Tạo mã QR mới</ConfirmButton>
                      </form>
                      <form action={deleteStoreTable}>
                        <input type="hidden" name="table_id" value={table.id} />
                        <ConfirmButton className="tables-link is-danger" message={`Xóa ${table.name}? Bàn đã có đơn sẽ không xóa được, khi đó hãy tắt bàn.`}>Xóa bàn</ConfirmButton>
                      </form>
                    </>} />}
                  </div>
                </li>;
              })}
            </ul>}
          {!origin && <p className="tables-alert" role="alert">Chưa xác định được địa chỉ của ứng dụng. Hãy đặt NEXT_PUBLIC_APP_URL để mã QR mở đúng trang.</p>}
        </section>
      </>}
    </main>
  );
}
