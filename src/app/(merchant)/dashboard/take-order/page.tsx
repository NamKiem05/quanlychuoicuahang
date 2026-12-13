import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loadOrderMenu } from "@/lib/order-menu";
import { getStoreMode, redirectToDashboardHome, requireDashboardPage } from "../data";
import TakeOrderClient, { type TakeOrderTable } from "./take-order-client";
import "../../../(storefront)/ban/[token]/dine-in.css";
import "./take-order.css";

export const metadata: Metadata = { title: "Gọi món | Quản lý cửa hàng" };

/*
 * Staff take an order for a guest: a round on a table's bill, or a takeaway paid at the counter.
 * Same menu as the table QR page; the order goes through store_create_staff_order (migration
 * 202612130007), which checks the permission, prices and stock again and sends it to the kitchen.
 */
export default async function TakeOrderPage({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const [{ supabase, store, permissions }, query] = await Promise.all([requireDashboardPage("/dashboard/take-order"), searchParams]);
  if (!store) redirect("/dashboard");
  const [mode, tablesResult, menu] = await Promise.all([
    getStoreMode(store.id),
    supabase.from("store_tables").select("id, name, area").eq("store_id", store.id).eq("is_active", true)
      .order("sort_order").order("name"),
    loadOrderMenu(supabase, store.id),
  ]);
  if (mode !== "food") redirectToDashboardHome(permissions, "/dashboard/take-order");

  const tables: TakeOrderTable[] = (tablesResult.data ?? []).map((table) => ({ id: table.id, name: table.name, area: table.area ?? "" }));
  const initialTable = tables.some((table) => table.id === query.table) ? query.table! : null;

  return <TakeOrderClient
    storeId={store.id}
    acceptsOrders={store.accepts_orders !== false && menu.planAllowsOrders}
    tables={tables}
    initialTable={initialTable}
    categories={menu.categories}
    dishes={menu.dishes}
  />;
}
