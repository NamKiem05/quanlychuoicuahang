"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMerchantContext } from "../data";
import { requireExpectedStore } from "@/lib/active-store";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Back to the list the form was sent from (filters and page kept); anything else goes to the list. */
function backTo(form: FormData, message?: string): never {
  const raw = String(form.get("back") ?? "");
  const url = new URL(/^\/dashboard\/notifications(\?[\w=&%-]*)?$/.test(raw) ? raw : "/dashboard/notifications", "http://local");
  if (message) url.searchParams.set("message", message);
  else url.searchParams.delete("message");
  redirect(url.pathname + url.search);
}

function refresh() {
  revalidatePath("/dashboard/notifications");
  revalidatePath("/dashboard", "layout");
}

export async function markNoticeRead(form: FormData) {
  const { supabase, store } = await getMerchantContext();
  const notice = String(form.get("notice_id") ?? "");
  if (!store || !uuid.test(notice)) backTo(form, "failed");
  requireExpectedStore(form, store.id);
  const { error } = await supabase.rpc("mark_platform_notification_read", { requested_notice: notice, requested_store: store.id });
  if (error) backTo(form, "failed");
  refresh();
  backTo(form);
}

/** Marks every unread notice of the store read for this user, through the same RPC as one notice. */
export async function markAllNoticesRead(form: FormData) {
  const { supabase, store, userId } = await getMerchantContext();
  if (!store) backTo(form, "failed");
  requireExpectedStore(form, store.id);
  const [notices, reads] = await Promise.all([
    supabase.from("platform_notifications").select("id, platform_notification_recipients!inner(store_id)")
      .eq("platform_notification_recipients.store_id", store.id).order("created_at", { ascending: false }).limit(500),
    supabase.from("platform_notification_reads").select("notification_id").eq("store_id", store.id).eq("user_id", userId),
  ]);
  if (notices.error || reads.error) backTo(form, "failed");
  const read = new Set((reads.data ?? []).map((row) => row.notification_id));
  const unread = (notices.data ?? []).map((row) => row.id).filter((id) => !read.has(id));
  const results = await Promise.all(unread.map((id) =>
    supabase.rpc("mark_platform_notification_read", { requested_notice: id, requested_store: store.id })));
  refresh();
  backTo(form, results.some((result) => result.error) ? "failed" : "all-read");
}
