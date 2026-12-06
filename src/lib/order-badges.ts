import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Numbers next to "Đơn hàng Online" and "Đơn tại bàn" in the dashboard menu: how much work is still
 * open on each board, so a number only drops to 0 once nothing is left to do there.
 *   online: orders on /dashboard/online-orders (new, being made, waiting to be handed over, on the way);
 *           delivery staff count their board only (deliveries ready to leave or on the way).
 *   tables: tables with an open bill on /dashboard/table-orders (rounds not paid, not cancelled).
 * Used by the layout (first render) and the sidebar (live refresh), so both always agree.
 */
export const onlineOpenStatuses = ["pending", "confirmed", "preparing", "ready", "out_for_delivery"];
export const deliveryOpenStatuses = ["ready", "out_for_delivery"];

export async function countOpenOnlineOrders(supabase: SupabaseClient, storeId: string, deliveryOnly: boolean) {
  const query = supabase.from("orders").select("id", { count: "exact", head: true }).eq("store_id", storeId);
  const { count, error } = await (deliveryOnly
    ? query.eq("fulfillment", "delivery").in("status", deliveryOpenStatuses)
    : query.in("fulfillment", ["pickup", "delivery"]).in("status", onlineOpenStatuses));
  return error ? null : count;
}

export async function countOpenTables(supabase: SupabaseClient, storeId: string) {
  const { data, error } = await supabase.from("orders").select("table_id")
    .eq("store_id", storeId).eq("fulfillment", "dine_in").neq("payment_status", "paid")
    .not("status", "in", "(cancelled,rejected)").limit(1000);
  if (error) return null;
  return new Set((data as { table_id: string | null }[]).map((row) => row.table_id ?? "")).size;
}
