"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const page = "/admin/content/faq";

function done(message: string, anchor = ""): never {
  revalidatePath(page);
  revalidatePath("/");
  redirect(`${page}?message=${message}${anchor}`);
}

/** Adds a question (placed last) or saves an edited one. */
export async function saveFaq(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const id = String(form.get("id") ?? "");
  const question = String(form.get("question") ?? "").trim();
  const answer = String(form.get("answer") ?? "").replace(/\r\n/g, "\n").trim();
  const isPublished = form.get("is_published") === "on";
  if ((id && !uuid.test(id)) || question.length < 3 || question.length > 300 || answer.length < 1 || answer.length > 2000) redirect(`${page}?message=invalid`);
  const fields = { question, answer, is_published: isPublished };
  const result = id
    ? await supabase.from("platform_faqs").update(fields).eq("id", id).select("id").maybeSingle()
    : await supabase.from("platform_faqs").insert(fields).select("id").maybeSingle();
  if (result.error || !result.data) redirect(`${page}?message=failed`);
  await recordAdminActivity(supabase, id ? "content.faq_update" : "content.faq_create", { type: "content", id: result.data.id, label: question });
  done(id ? "updated" : "created", `#faq-${result.data.id}`);
}

export async function moveFaq(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const id = String(form.get("id") ?? "");
  const direction = String(form.get("direction") ?? "");
  if (!uuid.test(id) || !["up", "down"].includes(direction)) redirect(`${page}?message=invalid`);
  const { error } = await supabase.rpc("admin_move_platform_faq", { faq_id: id, direction });
  if (error) redirect(`${page}?message=failed`);
  await recordAdminActivity(supabase, "content.faq_move", { type: "content", id }, { direction });
  done("moved", `#faq-${id}`);
}

export async function deleteFaq(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const id = String(form.get("id") ?? "");
  if (!uuid.test(id) || form.get("confirm_delete") !== "yes") redirect(`${page}?message=invalid`);
  const result = await supabase.from("platform_faqs").delete().eq("id", id).select("id").maybeSingle();
  if (result.error || !result.data) redirect(`${page}?message=failed`);
  await recordAdminActivity(supabase, "content.faq_delete", { type: "content", id });
  done("deleted");
}
