"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";

const statuses = new Set(["new", "seen", "resolved"]);
const views = new Set(["open", "new", "resolved", "all"]);

/** Marks an alert seen, resolved (with an optional note) or new again; the database checks the permission again. */
export async function updateAlert(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");
  const id = Number(formData.get("alert_id"));
  const status = String(formData.get("status") ?? "");
  const rawView = String(formData.get("view") ?? "");
  const view = views.has(rawView) ? rawView : "open";
  const back = (message: string) => `/admin/security/alerts?${view !== "open" ? `view=${view}&` : ""}message=${message}`;
  if (!Number.isSafeInteger(id) || id <= 0 || !statuses.has(status)) redirect(back("invalid"));
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  const { data, error } = await supabase.rpc("admin_security_alert_update", { p_id: id, p_status: status, p_note: note || null });
  if (!error && data) await recordAdminActivity(supabase, "security.alert", { type: "alert", id: String(id) }, { to: status, note });
  revalidatePath("/admin", "layout");
  redirect(back(error ? "failed" : data ? status : "gone"));
}
