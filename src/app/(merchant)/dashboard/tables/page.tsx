import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { getAppOrigin, tableOrderUrl } from "@/lib/app-origin";
import { deleteStoreTable, rotateStoreTableQr, saveStoreTable, updateDineInEnabled } from "../actions";
import { dashboardMessages, requireDashboardPage } from "../data";
import TableQr, { ConfirmButton } from "./table-qr";
import "./tables.css";

export const metadata: Metadata = { title: "Bàn & mã QR | Quản lý cửa hàng" };

type StoreTable = { id: string; name: string; area: string; qr_token: string; is_active: boolean; sort_order: number };

/*
 * Dine-in setup for a food store: the switch, the list of tables and their QR codes. Everyone in the
 * store sees and prints the codes; only the owner changes them (checked again by the database).
 */
export default async function StoreTablesPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const [{ supabase, store, membership }, query] = await Promise.all([requireDashboardPage("/dashboard/tables"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const { data: mode } = await supabase.rpc("get_store_merchandise_mode", { target_store: store.id });
  if (mode !== "food") redirect("/dashboard");

  const [setting, tablesResult, origin] = await Promise.all([
    supabase.from("stores").select("dine_in_enabled").eq("id", store.id).maybeSingle(),
    supabase.from("store_tables").select("id, name, area, qr_token, is_active, sort_order").eq("store_id", store.id).order("sort_order").order("name"),
    getAppOrigin(),
  ]);
  const owner = membership.role === "owner";
  const message = query.message ? dashboardMessages[query.message] : undefined;
  const loadError = setting.error ?? tablesResult.error;
  // Missing column / table (migration not run) versus any other failure (permissions, network).
  const migrationMissing = Boolean(loadError && ["42703", "42P01", "PGRST204", "PGRST205"].includes(loadError.code));
  const enabled = setting.data?.dine_in_enabled === true;
  const tables = (tablesResult.data ?? []) as StoreTable[];
  const nextSortOrder = tables.reduce((highest, table) => Math.max(highest, table.sort_order), 0) + 1;
  const activeCount = tables.filter((table) => table.is_active).length;

  return (
    <main className="admin-content tables-page">
      <div className="dashboard-kicker">GỌI MÓN TẠI BÀN</div>
      <h1 className="admin-page-title">Bàn &amp; mã QR</h1>
      <p className="dashboard-intro">Mỗi bàn có một mã QR riêng. Khách ngồi tại bàn quét mã để xem thực đơn và gọi món, không cần tài khoản hay số điện thoại. Mỗi lần gọi là một đơn mới gắn với bàn: bạn xác nhận, làm món như đơn thường và thu tiền cả bàn khi khách về.</p>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {loadError ? (
        <p className="tables-alert" role="alert">{migrationMissing
          ? "Chưa tải được dữ liệu bàn. Hãy chạy các migration 202612020001, 202612020002 và 202612020003 (gọi món tại bàn) rồi tải lại trang."
          : "Chưa tải được dữ liệu bàn. Hãy tải lại trang; nếu vẫn lỗi, hãy liên hệ hỗ trợ."}</p>
      ) : <>
        <section className="tables-switch" data-enabled={enabled}>
          <div>
            <span className="tables-switch-state">{enabled ? "Đang nhận gọi món tại bàn" : "Đang tạm dừng"}</span>
            <p>{enabled
              ? `${activeCount} bàn đang mở. Đơn gọi tại bàn vào mục Đơn hàng và cần được xác nhận trước khi làm món.`
              : "Khách quét mã sẽ thấy thông báo quán tạm dừng gọi món tại bàn. Mã QR đã in vẫn dùng lại được khi bạn bật lại."}</p>
          </div>
          {owner && <form action={updateDineInEnabled}>
            <input type="hidden" name="dine_in_enabled" value={enabled ? "false" : "true"} />
            <button className={enabled ? "tables-button" : "tables-button tables-button-primary"} type="submit">{enabled ? "Tạm dừng" : "Bật gọi món tại bàn"}</button>
          </form>}
        </section>

        {owner && <section className="tables-card">
          <h2>Thêm bàn</h2>
          <form action={saveStoreTable} className="tables-form">
            <label>Tên bàn<input name="name" required maxLength={40} placeholder="Ví dụ: Bàn 1, A3, Phòng VIP" /></label>
            <label>Khu vực<input name="area" maxLength={40} placeholder="Không bắt buộc, ví dụ: Tầng 1" /></label>
            <label>Thứ tự<input name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={nextSortOrder} required /></label>
            <button className="tables-button tables-button-primary" type="submit">+ Thêm bàn</button>
          </form>
        </section>}

        <section className="tables-card">
          <div className="tables-list-heading">
            <h2>Danh sách bàn <small>{tables.length} bàn</small></h2>
            {tables.some((table) => table.is_active) && <Link className="tables-button" href="/dashboard/tables/print">In tất cả mã QR</Link>}
          </div>
          {tables.length === 0
            ? <p className="tables-empty">{owner ? "Chưa có bàn nào. Thêm bàn ở trên để tạo mã QR." : "Chưa có bàn nào. Chủ cửa hàng cần thêm bàn trước."}</p>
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
                    {owner && <details className="table-tile-edit">
                      <summary>Sửa</summary>
                      <form action={saveStoreTable} className="tables-form tables-form-compact">
                        <input type="hidden" name="table_id" value={table.id} />
                        <label>Tên bàn<input name="name" required maxLength={40} defaultValue={table.name} /></label>
                        <label>Khu vực<input name="area" maxLength={40} defaultValue={table.area} /></label>
                        <label>Thứ tự<input name="sort_order" type="number" min={0} max={9999} step={1} defaultValue={table.sort_order} required /></label>
                        <label>Trạng thái<select name="is_active" defaultValue={table.is_active ? "true" : "false"}><option value="true">Đang mở</option><option value="false">Tắt (không nhận gọi món)</option></select></label>
                        <button className="tables-button tables-button-primary" type="submit">Lưu</button>
                      </form>
                      <div className="table-tile-danger">
                        <form action={rotateStoreTableQr}>
                          <input type="hidden" name="table_id" value={table.id} />
                          <ConfirmButton className="tables-link" message={`Tạo mã QR mới cho ${table.name}? Mã đang in trên bàn sẽ không dùng được nữa.`}>Tạo mã QR mới</ConfirmButton>
                        </form>
                        <form action={deleteStoreTable}>
                          <input type="hidden" name="table_id" value={table.id} />
                          <ConfirmButton className="tables-link is-danger" message={`Xóa ${table.name}? Bàn đã có đơn sẽ không xóa được, khi đó hãy tắt bàn.`}>Xóa bàn</ConfirmButton>
                        </form>
                      </div>
                    </details>}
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
