"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { getStockAccess, uuidPattern } from "../stock-data";

/*
 * Stock follows sales (migration 202612240002). The switch is the owner's; the database checks it again
 * (inventory_set_sales_deduct) and records the change in the owner's change log. Since 202612240003 the
 * form may name the warehouse sales take from: turning on there, or moving the switch there when it is on.
 */
export async function setSalesDeduct(form: FormData) {
  const back = form.get("back") === "warehouses" ? "/dashboard/stock/warehouses" : "/dashboard/stock";
  const access = await getStockAccess();
  if (access.status !== "ok" || !access.isOwner) redirect(`${back}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const on = form.get("on") === "true";
  const warehouse = String(form.get("warehouse_id") ?? "");
  if (warehouse && !uuidPattern.test(warehouse)) redirect(`${back}?message=failed`);
  const moving = on && Boolean(warehouse) && form.get("move") === "true";
  const { error } = await supabase.rpc("inventory_set_sales_deduct", { p_store: store.id, p_on: on, p_warehouse: warehouse || null });
  if (error) redirect(`${back}?message=${error.code === "42501" ? "forbidden" : "failed"}`);
  revalidatePath("/dashboard/stock", "layout");
  redirect(`${back}?message=${moving ? "sales-moved" : on ? "sales-on" : "sales-off"}`);
}

/** Posts the sales that failed again, with today's recipes and costs. */
export async function retrySales(form: FormData) {
  const back = form.get("back") === "sales" ? "/dashboard/stock/sales" : "/dashboard/stock";
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${back}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const { data, error } = await supabase.rpc("inventory_retry_sales", { p_store: store.id });
  if (error || !data) redirect(`${back}?message=failed`);
  const result = data as { posted: number; failed: number };
  revalidatePath("/dashboard/stock", "layout");
  redirect(`${back}?message=retried&posted=${Number(result.posted)}&left=${Number(result.failed)}`);
}
