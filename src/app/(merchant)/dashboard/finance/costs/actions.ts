"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { parseMoney } from "@/lib/finance";
import { getFinanceAccess } from "../finance-data";

const costsPath = "/dashboard/finance/costs";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxCost = 100_000_000;

/**
 * Saves the dish costs that changed. Each row sends cost_<id> (what the owner typed) and was_<id>
 * (the cost shown when the page loaded); only rows where they differ are sent to the database.
 */
export async function saveDishCosts(form: FormData) {
  const access = await getFinanceAccess();
  if (access.status !== "ok") redirect(`${costsPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const items: { product_id: string; unit_cost_vnd: number | null }[] = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("cost_")) continue;
    const id = key.slice(5);
    if (!uuidPattern.test(id)) continue;
    const typed = String(value).trim();
    const cost = typed === "" ? null : parseMoney(typed, maxCost);
    if (typed !== "" && cost === null) redirect(`${costsPath}?message=invalid`);
    const before = String(form.get(`was_${id}`) ?? "");
    if ((cost === null ? "" : String(cost)) === before) continue;
    items.push({ product_id: id, unit_cost_vnd: cost });
  }
  if (!items.length) redirect(`${costsPath}?message=unchanged`);
  if (items.length > 1000) redirect(`${costsPath}?message=invalid`);
  const { error } = await supabase.rpc("finance_set_product_costs", { p_store: store.id, p_items: items });
  if (error) redirect(`${costsPath}?message=${error.code === "PGRST202" ? "migration" : "failed"}`);
  revalidatePath(costsPath);
  redirect(`${costsPath}?message=saved&count=${items.length}`);
}

/** Gives the current costs to dishes already sold without one (dated on their sale day). */
export async function fillMissingCosts(form: FormData) {
  const access = await getFinanceAccess();
  if (access.status !== "ok") redirect(`${costsPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const { data, error } = await supabase.rpc("finance_fill_missing_costs", { p_store: store.id });
  if (error) redirect(`${costsPath}?message=failed`);
  revalidatePath("/dashboard/finance", "layout");
  redirect(`${costsPath}?message=filled&count=${Number(data ?? 0)}`);
}
