"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePlatformPermission } from "@/lib/platform-account";
import { createClient } from "@/lib/supabase/server";
import { componentStatuses, readBlockAppearance, readBuilderBlock, themeBlocks, type BlockAppearance, type BuilderBlock } from "@/lib/theme-pages";
import { themeIdPattern } from "@/lib/theme-studio";

type TemplateInput = { name: string; builder: BuilderBlock; appearance: BlockAppearance | null };

/** Shared checks for create and update; mirrors the table CHECKs in 202611290008. */
function readTemplateForm(form: FormData): TemplateInput | string {
  const name = String(form.get("name") ?? "").trim();
  if (Array.from(name).length < 2 || Array.from(name).length > 100) return "Tên component cần từ 2 đến 100 ký tự.";
  let builder: BuilderBlock | null;
  let appearance: BlockAppearance | null = null;
  try {
    builder = readBuilderBlock(JSON.parse(String(form.get("builder") ?? "")));
    const rawAppearance = String(form.get("appearance") ?? "").trim();
    if (rawAppearance) {
      appearance = readBlockAppearance(JSON.parse(rawAppearance));
      if (!appearance) return "Thiết kế component không hợp lệ.";
    }
  } catch {
    return "Cấu hình component không hợp lệ.";
  }
  if (!builder || builder.type !== "custom" || !Object.values(builder.props).some(value => typeof value === "string" && value.trim())) {
    return "Nhập nội dung hợp lệ trước khi lưu component.";
  }
  // Theme images are stored per theme; a template shared by every theme cannot keep one.
  if (appearance?.backgroundImage) return "Component dùng chung chưa hỗ trợ ảnh nền. Hãy thêm ảnh nền trong Theme Studio.";
  return { name, builder, appearance: appearance && Object.keys(appearance).length ? appearance : null };
}

function saveError(code?: string) {
  if (code === "23505") return "Tên component đã được sử dụng.";
  if (code === "23514") return "Thiết kế component không hợp lệ.";
  if (code === "42703" || code === "PGRST204") return "Database chưa hỗ trợ lưu thiết kế component. Hãy chạy migration 202611290008.";
  return "Chưa lưu được component.";
}

function done(message: "created" | "updated" | "deleted"): never {
  revalidatePath("/admin/themes", "layout");
  redirect(`/admin/themes/components?message=${message}`);
}

export async function createComponentTemplate(_: string, form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const input = readTemplateForm(form);
  if (typeof input === "string") return input;
  const { error } = await supabase.from("storefront_component_templates").insert(input);
  if (error) return saveError(error.code);
  done("created");
}

export async function updateComponentTemplate(_: string, form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const id = String(form.get("template") ?? "");
  const expected = String(form.get("updatedAt") ?? "");
  if (!themeIdPattern.test(id) || !expected || Number.isNaN(Date.parse(expected))) return "Component cần sửa không hợp lệ.";
  const input = readTemplateForm(form);
  if (typeof input === "string") return input;
  // Optimistic lock: only update the version this admin opened.
  const { data, error } = await supabase.from("storefront_component_templates")
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", id).eq("updated_at", expected).select("id");
  if (error) return saveError(error.code);
  if (!data?.length) return "Component vừa được sửa ở nơi khác hoặc đã bị xóa. Hãy tải lại trang rồi thử lại.";
  done("updated");
}

export async function deleteComponentTemplate(_: string, form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  const id = String(form.get("template") ?? "");
  if (!themeIdPattern.test(id) || form.get("confirm") !== "yes") return "Cần xác nhận trước khi xóa component.";
  const { data, error } = await supabase.from("storefront_component_templates").delete().eq("id", id).select("id");
  if (error) return "Chưa xóa được component.";
  if (!data?.length) return "Component không còn tồn tại.";
  done("deleted");
}

export async function updateComponentStatus(_: string, form: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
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
