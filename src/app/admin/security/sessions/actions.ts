"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ends one session of any account; the database checks the permission again and logs it. */
export async function endSession(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");
  const id = String(formData.get("session_id") ?? "");
  if (!uuid.test(id)) redirect("/admin/security/sessions?message=invalid");
  const { data, error } = await supabase.rpc("admin_end_session", { target_session: id });
  if (!error && data) await recordAdminActivity(supabase, "security.end_session", { type: "session", id });
  revalidatePath("/admin/security/sessions");
  redirect(`/admin/security/sessions?message=${error ? (error.code === "22023" ? "own" : "failed") : data ? "ended" : "gone"}`);
}
