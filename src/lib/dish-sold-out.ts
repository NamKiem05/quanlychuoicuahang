import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Dishes of these stores marked "sold out" for today (products.sold_out_until, migration 202612060004).
 * Read in a separate query so a page keeps working before that migration has run: the column is
 * missing then, the query fails, and no dish counts as sold out.
 * Storefront pages show these dishes as an empty stock (stock 0), which they already handle.
 */
export async function loadSoldOutDishIds(supabase: SupabaseClient, storeIds: readonly string[]) {
  if (!storeIds.length) return new Set<string>();
  const { data, error } = await supabase.from("products").select("id")
    .in("store_id", [...storeIds]).eq("status", "active").gt("sold_out_until", new Date().toISOString());
  return new Set(error ? [] : (data as { id: string }[]).map((row) => row.id));
}

/** Stock as shown to guests: 0 while the dish is sold out for today. */
export function stockForGuests(stock: number | null, soldOut: boolean) {
  return soldOut ? 0 : stock;
}
