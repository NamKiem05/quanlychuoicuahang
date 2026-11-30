import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import { featureEnabled } from "@/lib/mvp-features";

type ServerClient = Awaited<ReturnType<typeof createClient>>;
export type StoreCategoryOption = { id: string; name: string; merchandise_mode: string };

/**
 * Business categories with their merchandise mode, read as the signed-in user through
 * get_store_category_options (migration 202611300009). Before that migration the function is
 * missing: fall back to the old pair of queries (names for the user, modes via the service role).
 * Errors are logged with their code so a failure can be diagnosed from the server log.
 */
export async function loadStoreCategoryOptions(supabase: ServerClient): Promise<{ options: StoreCategoryOption[] | null }> {
  const current = await supabase.rpc("get_store_category_options");
  if (!current.error) return { options: (current.data ?? []) as StoreCategoryOption[] };
  if (current.error.code !== "PGRST202") {
    console.error("Store category options failed", { code: current.error.code, message: current.error.message });
    return { options: null };
  }

  const names = await supabase.rpc("get_business_category_options");
  if (names.error) {
    console.error("Business category options failed", { code: names.error.code, message: names.error.message });
    return { options: null };
  }
  try {
    const modes = await createAdminClient().from("business_categories").select("id, merchandise_mode");
    if (modes.error) throw modes.error;
    const modeById = new Map((modes.data ?? []).map((row) => [row.id as string, String(row.merchandise_mode ?? "general")]));
    return { options: ((names.data ?? []) as { id: string; name: string }[]).map((row) => ({ ...row, merchandise_mode: modeById.get(row.id) ?? "general" })) };
  } catch (error) {
    console.error("Business category modes (service role) failed; run migration 202611300009", error);
    return { options: null };
  }
}

/** Categories a new store may use: all of them, or only food ones while the MVP is food-only. */
export function storeCategoryChoices(options: StoreCategoryOption[]) {
  return featureEnabled("retail") ? options : options.filter((option) => option.merchandise_mode === "food");
}

/**
 * Server check for a chosen category. Returns null when every category is allowed (retail on);
 * throws when the categories cannot be read so callers fail closed instead of allowing all.
 */
export async function allowedStoreCategoryIds(supabase: ServerClient): Promise<Set<string> | null> {
  if (featureEnabled("retail")) return null;
  const { options } = await loadStoreCategoryOptions(supabase);
  if (!options) throw new Error("Không tải được danh mục ngành hàng quán ăn.");
  return new Set(storeCategoryChoices(options).map((option) => option.id));
}
