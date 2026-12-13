import { getMerchantContext, getPlanFeatures } from "../data";
import { isCustomerKey, type CustomerList, type CustomerSegment, type CustomerSort } from "@/lib/customers";

export type CustomerDetail = {
  key: string; name: string; phone: string; email: string | null; address: string | null; has_account: boolean;
  orders: number; cancelled: number; spent: number; delivery_orders: number; pickup_orders: number; first_at: string; last_at: string;
  dishes: { name: string; quantity: number; orders: number }[];
  recent: { id: string; public_code: string; created_at: string; status: string; payment_status: string; payment_method: string; fulfillment: string; total_vnd: number }[];
};

/** Why the customers could not be read, as a status the page and the export understand. */
function failure(error: { code?: string }) {
  if (error.code === "PGRST202" || error.code === "42883") return "migration" as const;
  if (error.code === "42501") return "forbidden" as const;
  return "error" as const;
}

/**
 * The customers of the store of the session (never a store id from the URL), for members with
 * marketing.manage (owner, manager). store_customers() checks the permission again.
 */
export async function loadCustomers(filters: { q: string; segment: CustomerSegment; sort: CustomerSort }, limit: number, offset: number) {
  const { supabase, store, permissions } = await getMerchantContext();
  if (!store) return { status: "no-store" } as const;
  if (!permissions.includes("marketing.manage")) return { status: "forbidden" } as const;
  if (!(await getPlanFeatures(store.id)).includes("customers")) return { status: "plan" } as const;
  const { data, error } = await supabase.rpc("store_customers", {
    p_store: store.id, p_search: filters.q, p_segment: filters.segment, p_sort: filters.sort, p_limit: limit, p_offset: offset,
  });
  if (error || !data) return { status: error ? failure(error) : "error" } as const;
  return { status: "ok", store, list: data as CustomerList } as const;
}

/** One customer of the store of the session, or null when the store has no order with that phone. */
export async function loadCustomer(key: string) {
  const { supabase, store, permissions } = await getMerchantContext();
  if (!store) return { status: "no-store" } as const;
  if (!permissions.includes("marketing.manage")) return { status: "forbidden" } as const;
  if (!(await getPlanFeatures(store.id)).includes("customers")) return { status: "plan" } as const;
  if (!isCustomerKey(key)) return { status: "not-found" } as const;
  const { data, error } = await supabase.rpc("store_customer_detail", { p_store: store.id, p_key: key });
  if (error) return { status: failure(error) } as const;
  if (!data) return { status: "not-found" } as const;
  return { status: "ok", customer: data as CustomerDetail } as const;
}
