import { getMerchantContext } from "../data";
import { refundPageSize, type RefundFilters, type RefundRow } from "@/lib/refunds";

/**
 * Refunds of the store of the session (never a store id from the URL), for the owner and managers
 * (store.settings). store_refunds() checks the role and the session again (202612260006).
 */
export async function loadRefunds(filters: RefundFilters, limit = refundPageSize, offset = (filters.page - 1) * refundPageSize) {
  const { supabase, store, permissions, membership } = await getMerchantContext();
  if (!store) return { status: "no-store" } as const;
  if (!permissions.includes("store.settings")) return { status: "forbidden" } as const;
  const done = filters.tab === "done";
  const { data, error } = await supabase.rpc("store_refunds", {
    p_store: store.id, p_done: done, p_from: done ? filters.from : null, p_to: done ? filters.to : null, p_limit: limit, p_offset: offset,
  });
  if (error) return { status: error.code === "42501" ? "forbidden" : error.code === "PGRST202" || error.code === "42883" ? "migration" : "error" } as const;
  const rows = (data ?? []) as RefundRow[];
  return {
    status: "ok", store, owner: membership?.role === "owner", rows,
    total: Number(rows[0]?.total_count ?? 0), totalAmount: Number(rows[0]?.total_amount_vnd ?? 0),
  } as const;
}
