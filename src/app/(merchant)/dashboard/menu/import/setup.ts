import { monthlyMenuImportLimit } from "@/lib/menu-import";
import { menuReaderConfigured } from "@/lib/ai/menu-reader";
import type { createClient } from "@/lib/supabase/server";
import { getPlanFeatures } from "../../data";

/** What the "Nhập thực đơn" dialog needs from the server. */
export type MenuImportSetup = {
  /** Photo reading quota, when reading photos is offered (server key and a plan with ai_menu_import). */
  photos: { used: number; limit: number } | null;
  /** The server can read photos, but the store's plan does not include it. */
  photosNeedPlan: boolean;
  /** The quota could not be read: migration missing, or another error (Excel still works). */
  usageError: "migration" | "error" | null;
};

/** Menu import (202612060011): Excel/CSV on every plan, photos of a printed menu on plans with ai_menu_import. */
export async function loadMenuImportSetup(supabase: Awaited<ReturnType<typeof createClient>>, storeId: string): Promise<MenuImportSetup> {
  const configured = menuReaderConfigured();
  const photosOnPlan = configured && (await getPlanFeatures(storeId)).includes("ai_menu_import");
  if (!photosOnPlan) return { photos: null, photosNeedPlan: configured, usageError: null };
  const usage = await supabase.rpc("ai_menu_import_usage", { p_store: storeId });
  if (usage.error) return { photos: null, photosNeedPlan: false, usageError: usage.error.code === "PGRST202" ? "migration" : "error" };
  return {
    photos: { used: Number(usage.data ?? 0), limit: monthlyMenuImportLimit(process.env.AI_MENU_IMPORT_MONTHLY_LIMIT) },
    photosNeedPlan: false, usageError: null,
  };
}
