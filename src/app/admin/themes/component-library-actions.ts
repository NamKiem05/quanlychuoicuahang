"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import { createClient } from "@/lib/supabase/server";
import { componentStatuses, readBuilderBlock, themeBlocks } from "@/lib/theme-pages";

export async function createComponentTemplate(_: string, form: FormData) {
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const name = String(form.get("name") ?? "").trim();
  if (Array.from(name).length < 2 || Array.from(name).length > 100) return "Tên component cần từ 2 đến 100 ký tự.";
  let builder;
  try {
    builder = readBuilderBlock(JSON.parse(String(form.get("builder") ?? "")));
  } catch {
    return "Cấu hình component không hợp lệ.";
  }
  if (!builder || builder.type !== "custom" || !Object.values(builder.props).some(value => typeof value === "string" && value.trim())) {
    return "Nhập nội dung hợp lệ trước khi lưu component.";
  }
  const { error } = await supabase.from("storefront_component_templates").insert({ name, builder });
  if (error) return error.code === "23505" ? "Tên component đã được sử dụng." : "Chưa lưu được component.";
  revalidatePath("/admin/themes", "layout");
  redirect("/admin/themes/components?message=created");
}

export async function updateComponentStatus(_: string, form: FormData) {
  const supabase = await createClient();
  await requirePlatformAdminAccess(supabase);
  const key = String(form.get("component") ?? "");
  const next = String(form.get("state") ?? "");
  const expected = String(form.get("expected") ?? "");
  if (!Object.hasOwn(themeBlocks, key) || !Object.hasOwn(componentStatuses, next)
    || !Object.hasOwn(componentStatuses, expected) || form.get("confirm") !== "yes") return "Trạng thái hoặc mã component không hợp lệ.";
  const { error } = await supabase.rpc("admin_set_theme_component_status", { component: key, next_state: next, expected_state: expected });
  if (error) return error.code === "40001" ? "Trạng thái vừa thay đổi. Hãy làm mới trước khi tiếp tục." : "Chưa cập nhật được trạng thái.";
  revalidatePath("/admin/themes", "layout");
  revalidatePath("/dashboard/themes");
  redirect(`/admin/themes/components?preview=${key}&message=saved`);
}
