import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAppOrigin, tableOrderUrl } from "@/lib/app-origin";
import { requireDashboardPage } from "../../data";
import SidebarIcon from "@/components/ui/sidebar-icon";
import TableQr, { PrintButton } from "../table-qr";
import "../tables.css";

export const metadata: Metadata = { title: "In mã QR bàn | Quản lý cửa hàng" };

/** Printable QR cards: every open table, or one table (?table=<id>). Only the cards are printed. */
export default async function PrintTablesPage({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/tables"), searchParams]);
  if (!store) redirect("/dashboard");

  let request = supabase.from("store_tables").select("id, name, area, qr_token").eq("store_id", store.id).eq("is_active", true);
  if (query.table && /^[0-9a-f-]{36}$/i.test(query.table)) request = request.eq("id", query.table);
  const [{ data: tables }, origin] = await Promise.all([request.order("sort_order").order("name"), getAppOrigin()]);
  if (!tables?.length) redirect("/dashboard/tables");

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head">
        <div>
          <h1>In mã QR bàn</h1>
          <p className="ui-page-meta">{tables.length} mã, khổ A4, 2 cột. Nên in giấy cứng hoặc ép plastic.</p>
        </div>
        <div className="ui-page-actions"><Link className="ui-btn" href="/dashboard/tables"><SidebarIcon name="arrowLeft" />Về danh sách bàn</Link><PrintButton /></div>
      </header>
      <div className="tables-print-sheet">
        {tables.map((table) => (
          <article key={table.id} className="tables-print-card">
            <span className="tables-print-store">{store.name}</span>
            <strong>{table.name}</strong>
            {table.area && <span className="tables-print-area">{table.area}</span>}
            <TableQr url={tableOrderUrl(origin, table.qr_token)} size={220} label={`Mã QR gọi món ${table.name}`} />
            <p>Quét mã để xem thực đơn và gọi món</p>
          </article>
        ))}
      </div>
    </main>
  );
}
