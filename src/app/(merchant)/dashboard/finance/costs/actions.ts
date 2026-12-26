"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { getFinanceAccess } from "../finance-data";

const costsPath = "/dashboard/finance/costs";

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
