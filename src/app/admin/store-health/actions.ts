"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { readCareNote } from "@/lib/store-care";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Adds an internal note. The database checks the permission (stores.manage or support.manage) and every rule again. */
export async function addCareNote(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.view");
  const store = String(form.get("store_id") ?? ""), request = String(form.get("request_id") ?? "");
  const checked = readCareNote({ outcome: form.get("outcome"), note: form.get("note"), next: form.get("next") }, new Date());
  if (!uuid.test(store) || !uuid.test(request) || !checked) redirect(backTo(form, "care-invalid"));
  const { error } = await supabase.rpc("platform_store_add_care_note", { p_request: request, p_store: store, p_outcome: checked.outcome, p_note: checked.note, p_next: checked.next });
  if (error) redirect(backTo(form, "care-failed"));
  // The text stays in the note: the staff activity log is read by more roles.
  await recordAdminActivity(supabase, "store.care_note", { type: "store", id: store, label: String(form.get("store_name") ?? ""), storeId: store });
  revalidatePath("/admin/store-health");
  revalidatePath(`/admin/stores/${store}`);
  redirect(backTo(form, "care-saved"));
}

/** Only the list with its filters, or the page of a store. */
function backTo(form: FormData, message: string) {
  const url = new URL(String(form.get("back") ?? ""), "https://growdesk.invalid");
  const storePage = url.pathname.startsWith("/admin/stores/") && uuid.test(url.pathname.slice("/admin/stores/".length));
  const known = url.origin === "https://growdesk.invalid" && (url.pathname === "/admin/store-health" || storePage);
  const params = known ? url.searchParams : new URLSearchParams();
  params.set("message", message);
  return `${known ? url.pathname : "/admin/store-health"}?${params}`;
}
