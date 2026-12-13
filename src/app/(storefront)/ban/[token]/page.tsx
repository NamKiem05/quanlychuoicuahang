import type { Metadata } from "next";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadOrderMenu } from "@/lib/order-menu";
import DineInClient from "./dine-in-client";
import "./dine-in.css";

export const metadata: Metadata = { title: "Gọi món tại bàn", robots: { index: false, follow: false } };

type DineInTable = { store_slug: string; store_name: string; table_name: string; table_area: string; accepts_orders: boolean };

/*
 * The page a table QR code opens. The store and the table come only from the QR token
 * (get_dine_in_table); the menu is the store's public menu, read with the same public queries as the
 * storefront. Orders go through create_dine_in_order, which checks everything again.
 */
export default async function DineInPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const supabase = await createClient();
  const { data: tableData } = /^[0-9a-f]{32}$/.test(token)
    ? await supabase.rpc("get_dine_in_table", { p_token: token })
    : { data: null };
  const table = tableData as DineInTable | null;
  if (!table) return <Unavailable />;

  const { data: store } = await supabase.from("stores").select("id, name, logo_url, banner_url, address").eq("slug", table.store_slug).eq("status", "active").maybeSingle();
  if (!store) return <Unavailable />;

  const { categories, dishes, planAllowsOrders } = await loadOrderMenu(supabase, store.id);

  return <DineInClient
    token={token}
    storeName={store.name}
    logoUrl={store.logo_url}
    bannerUrl={store.banner_url}
    address={store.address}
    tableName={table.table_name}
    tableArea={table.table_area}
    acceptsOrders={table.accepts_orders && planAllowsOrders}
    categories={categories}
    dishes={dishes}
  />;
}

function Unavailable() {
  return (
    <main className="dine-in-page dine-in-unavailable">
      <div>
        <span aria-hidden="true">🍽</span>
        <h1>Mã QR này chưa dùng được</h1>
        <p>Quán có thể đang tạm dừng gọi món tại bàn, hoặc mã QR đã được thay mới. Bạn vui lòng gọi nhân viên để được hỗ trợ.</p>
      </div>
    </main>
  );
}
