"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { announcementTones, isSafeAnnouncementLink } from "@/lib/platform-content";
import { recordAdminActivity } from "@/lib/admin/activity-log";

const page = "/admin/content/banner";
const localTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** A datetime-local value, read as Vietnam time; empty means no limit. Undefined when malformed. */
function vietnamTime(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!localTime.test(text)) return undefined;
  const date = new Date(`${text}:00+07:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export async function saveAnnouncement(form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const isEnabled = form.get("is_enabled") === "on";
  const message = String(form.get("message") ?? "").replace(/\s+/g, " ").trim();
  const tone = String(form.get("tone") ?? "");
  const linkUrl = String(form.get("link_url") ?? "").trim();
  const linkLabel = String(form.get("link_label") ?? "").trim();
  const startsAt = vietnamTime(form.get("starts_at"));
  const endsAt = vietnamTime(form.get("ends_at"));

  if (message.length > 200 || (isEnabled && message.length < 3) || !Object.hasOwn(announcementTones, tone)) redirect(`${page}?message=invalid`);
  if (Boolean(linkUrl) !== Boolean(linkLabel)) redirect(`${page}?message=link-pair`);
  if (linkUrl && !isSafeAnnouncementLink(linkUrl)) redirect(`${page}?message=link`);
  if (linkLabel.length > 40) redirect(`${page}?message=invalid`);
  if (startsAt === undefined || endsAt === undefined) redirect(`${page}?message=invalid`);
  if (startsAt && endsAt && endsAt <= startsAt) redirect(`${page}?message=dates`);

  const { data, error } = await supabase.from("platform_announcement").update({
    is_enabled: isEnabled, message, tone, link_url: linkUrl || null, link_label: linkLabel || null, starts_at: startsAt, ends_at: endsAt,
  }).eq("id", true).select("id").maybeSingle();
  if (error || !data) redirect(`${page}?message=failed`);
  await recordAdminActivity(supabase, "content.banner", { type: "content", label: message || "(tắt thanh thông báo)" }, { enabled: isEnabled });
  revalidatePath(page);
  revalidatePath("/");
  redirect(`${page}?message=saved`);
}
