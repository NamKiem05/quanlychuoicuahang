import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { featureEnabled } from "@/lib/mvp-features";

/**
 * Business categories a store may use while the platform is food-only.
 * Returns null when every category is allowed (retail enabled).
 *
 * Reads with the service role because merchants only get id and name from
 * get_business_category_options; merchandise_mode is trusted server data.
 * Throws when the lookup fails so callers fail closed instead of allowing all.
 */
export async function allowedStoreCategoryIds(): Promise<Set<string> | null> {
  if (featureEnabled("retail")) return null;
  const { data, error } = await createAdminClient()
    .from("business_categories").select("id").eq("merchandise_mode", "food");
  if (error) throw new Error("Không tải được danh mục ngành hàng quán ăn.");
  return new Set(data.map((row) => row.id as string));
}
