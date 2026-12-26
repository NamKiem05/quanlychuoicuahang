import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Numbers next to "Đơn hàng Online" and "Đơn tại bàn" in the dashboard menu: how much work is still
 * open on each board, so a number only drops to 0 once nothing is left to do there.
 *   online: orders on /dashboard/online-orders (new, being made, waiting to be handed over, on the way);
 *           delivery staff count their board only (deliveries ready to leave or on the way).
 *   tables: tables on /dashboard/table-orders: a round not paid yet, or paid but not served yet
 *           (a bill settled while dishes were still in the kitchen), cancelled rounds left out.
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

/** Dine-in rounds still on the table board: not paid yet, or paid with dishes not served yet. */
export const tableRoundsOpenFilter = "payment_status.neq.paid,status.in.(pending,confirmed,preparing,ready)";

export async function countOpenTables(supabase: SupabaseClient, storeId: string) {
  const { data, error } = await supabase.from("orders").select("table_id")
    .eq("store_id", storeId).eq("fulfillment", "dine_in").or(tableRoundsOpenFilter)
    .not("status", "in", "(cancelled,rejected)").limit(1000);
  if (error) return null;
  return new Set((data as { table_id: string | null }[]).map((row) => row.table_id ?? "")).size;
}

/**
 * Number next to "Hoàn tiền" (owner and managers): cancelled or rejected transfers that were paid and not
 * refunded yet, the same rows as the "Cần hoàn tiền" tab (store_refunds, 202612260006).
 */
export async function countDueRefunds(supabase: SupabaseClient, storeId: string) {
  const { count, error } = await supabase.from("orders").select("id", { count: "exact", head: true })
    .eq("store_id", storeId).in("status", ["cancelled", "rejected"])
    .eq("payment_method", "bank_transfer").eq("payment_status", "paid").gt("total_vnd", 0).is("refunded_at", null);
  return error ? null : count;
}
