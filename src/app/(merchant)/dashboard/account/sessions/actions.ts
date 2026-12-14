"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const page = "/dashboard/account/sessions";

/**
 * Ends one of the signed-in account's other sessions, or all of them. The database matches the
 * sessions by the caller's own account and never ends the current one (end_my_other_sessions).
 */
export async function endMySessions(formData: FormData) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  const target = String(formData.get("session_id") ?? "");
  if (target && !uuid.test(target)) redirect(`${page}?message=failed`);
  const { data: ended, error } = await supabase.rpc("end_my_other_sessions", { target_session: target || null });
  revalidatePath(page);
  redirect(`${page}?message=${error ? "failed" : (ended ?? 0) > 0 ? (target ? "ended-one" : "ended-all") : "none"}`);
}
