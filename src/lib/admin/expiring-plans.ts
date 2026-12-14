import type { SupabaseClient } from "@supabase/supabase-js";

export const expiringPlanDays = 7;

/**
 * Accounts whose plan ends within the next `days` days: their latest approved plan is still running
 * but runs out soon, and no later payment (a renewal) has been approved yet. Returns null when the
 * payments cannot be read, so callers never show "nothing expiring" on an error.
 */
export async function expiringPlanOwners(client: SupabaseClient, days = expiringPlanDays): Promise<Set<string> | null> {
  const now = new Date();
  const latest = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from("merchant_plan_payments")
      .select("user_id, valid_until")
      .eq("status", "approved")
      .gt("valid_until", now.toISOString())
      .order("user_id").order("valid_until", { ascending: false }).order("id")
      .range(from, from + 999);
    if (error || !data) return null;
    for (const row of data as { user_id: string; valid_until: string }[]) {
      const end = Date.parse(row.valid_until);
      if (end > (latest.get(row.user_id) ?? 0)) latest.set(row.user_id, end);
    }
    if (data.length < 1000) break;
  }
  const limit = now.getTime() + days * 86_400_000;
  return new Set([...latest].flatMap(([owner, end]) => end <= limit ? [owner] : []));
}
