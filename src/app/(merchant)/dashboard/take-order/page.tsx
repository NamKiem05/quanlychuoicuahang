import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loadOrderMenu } from "@/lib/order-menu";
import { mustOpenCashShift } from "../cash-shift/shift-gate";
import { getStoreMode, redirectToDashboardHome, requireDashboardPage } from "../data";
import TableOrdersLive from "../table-orders/table-orders-live";
import TakeOrderClient, { type TableRound, type TakeOrderTable } from "./take-order-client";
import "../../../(storefront)/ban/[token]/dine-in.css";
import "../table-orders/table-orders.css";
import "./take-order.css";

export const metadata: Metadata = { title: "Gọi món | Quản lý cửa hàng" };

/*
 * Staff take an order for a guest: a round on a table's bill, or a takeaway. Menu on the left, the
 * order and its payment on the right. Same menu as the table QR page; the order goes through
 * store_create_staff_order (migration 202612130007), which checks the permission, prices and stock
 * again and sends it to the kitchen. Members who take money also collect it here: a table bill with the
 * functions of Đơn tại bàn, a takeaway with store_collect_staff_takeaway (202701010006).
 */
export default async function TakeOrderPage({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const [{ supabase, store, permissions, userId, membership }, query] = await Promise.all([requireDashboardPage("/dashboard/take-order"), searchParams]);
  if (!store) redirect("/dashboard");
  const owner = membership?.role === "owner";
  const canCollect = permissions.includes("payments.collect");
  const [mode, tablesResult, menu, roundsResult, needsShift, bankResult] = await Promise.all([
    getStoreMode(store.id),
    supabase.from("store_tables").select("id, name, area").eq("store_id", store.id).eq("is_active", true)
      .order("sort_order").order("name"),
    loadOrderMenu(supabase, store.id),
    // What each table already ordered and has not paid: the rest of its bill.
    supabase.from("orders").select("id, table_id, status, total_vnd, created_at, order_items(product_name_snapshot, quantity)")
      .eq("store_id", store.id).eq("fulfillment", "dine_in").neq("payment_status", "paid")
      .not("status", "in", "(cancelled,rejected)").order("created_at").limit(300),
    canCollect ? mustOpenCashShift({ supabase, storeId: store.id, userId, owner, permissions }) : false,
    canCollect ? supabase.from("store_payment_methods").select("bank_code, bank_name, account_number, account_name").eq("store_id", store.id).maybeSingle() : null,
  ]);
  if (mode !== "food") redirectToDashboardHome(permissions, "/dashboard/take-order");

  const tables: TakeOrderTable[] = (tablesResult.data ?? []).map((table) => ({ id: table.id, name: table.name, area: table.area ?? "" }));
  const initialTable = tables.some((table) => table.id === query.table) ? query.table! : null;
  const rounds: TableRound[] = (roundsResult.data ?? []).map((round) => ({
    id: round.id, tableId: round.table_id, pending: round.status === "pending", total: Number(round.total_vnd),
    items: round.order_items.map((item) => ({ name: item.product_name_snapshot, quantity: item.quantity })),
  }));

  return <>
    <TableOrdersLive storeId={store.id} />
    <TakeOrderClient
      storeId={store.id}
      acceptsOrders={menu.planAllowsOrders}
      tables={tables}
      rounds={roundsResult.error ? null : rounds}
      initialTable={initialTable}
      categories={menu.categories}
      dishes={menu.dishes}
      collect={canCollect ? { needsShift, bank: bankResult?.data ?? null, owner } : null}
    />
  </>;
}
