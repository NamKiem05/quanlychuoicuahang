"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMerchantContext, getPlanFeatures } from "../../data";
import { requireExpectedStore } from "@/lib/active-store";
import {
  maxMenuPhotoBytes, maxMenuPhotos, maxMenuPhotosBytes, menuImportCostUsd, menuPhotoType, monthlyMenuImportLimit, readReviewedDishes,
  type ImportedDish, type MenuPhotoType,
} from "@/lib/menu-import";
import { menuReaderConfigured, readMenuPhotos } from "@/lib/ai/menu-reader";
import { createAdminClient } from "@/lib/supabase/admin";
import { refreshStorefront } from "@/lib/storefront-cache";

export type ReadPhotosResult =
  | { ok: true; isMenu: boolean; dishes: ImportedDish[]; used: number; limit: number }
  | { ok: false; message: string };

const migrationMessage = "Cần chạy migration 202612060011_ai_menu_import.sql trước khi nhập thực đơn.";

/** The store of the session, for a member who manages the menu of a food store; null otherwise. */
async function menuManager(form: FormData) {
  const context = await getMerchantContext();
  if (!context.store) redirect("/dashboard");
  requireExpectedStore(form, context.store.id);
  if (!context.permissions.includes("menu.manage")) return null;
  const mode = await context.supabase.rpc("get_store_merchandise_mode", { target_store: context.store.id });
  return mode.data === "food" ? { supabase: context.supabase, userId: context.userId, storeId: context.store.id } : null;
}

/**
 * Reads the uploaded menu photos with Gemini and returns the dishes as a draft (nothing is saved to the menu).
 * Each reading takes one of the store's monthly readings and is logged with its tokens and estimated cost.
 */
export async function readMenuPhotosAction(form: FormData): Promise<ReadPhotosResult> {
  if (!menuReaderConfigured()) return { ok: false, message: "Tính năng nhập thực đơn từ ảnh chưa được bật trên hệ thống." };
  const manager = await menuManager(form);
  if (!manager) return { ok: false, message: "Chỉ chủ quán và quản lý của quán ăn mới nhập được thực đơn." };
  if (!(await getPlanFeatures(manager.storeId)).includes("ai_menu_import")) return { ok: false, message: "Đọc thực đơn từ ảnh có ở Gói Nâng cao. Bạn vẫn nhập được từ file Excel." };

  const files = form.getAll("photo").filter((value): value is File => value instanceof File && value.size > 0);
  if (!files.length) return { ok: false, message: "Hãy chọn ít nhất một ảnh thực đơn." };
  if (files.length > maxMenuPhotos) return { ok: false, message: `Mỗi lần chỉ đọc được tối đa ${maxMenuPhotos} ảnh.` };
  if (files.some((file) => file.size > maxMenuPhotoBytes) || files.reduce((sum, file) => sum + file.size, 0) > maxMenuPhotosBytes) {
    return { ok: false, message: "Ảnh quá lớn. Hãy chọn ảnh nhỏ hơn hoặc bớt số ảnh." };
  }
  const photos: { type: MenuPhotoType; data: string }[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = menuPhotoType(bytes);
    if (!type) return { ok: false, message: "Chỉ nhận ảnh JPG, PNG hoặc WebP." };
    photos.push({ type, data: Buffer.from(bytes).toString("base64") });
  }

  const limit = monthlyMenuImportLimit(process.env.AI_MENU_IMPORT_MONTHLY_LIMIT);
  const usage = await manager.supabase.rpc("ai_menu_import_usage", { p_store: manager.storeId });
  if (usage.error) return { ok: false, message: usage.error.code === "PGRST202" ? migrationMessage : "Chưa kiểm tra được lượt đọc ảnh. Vui lòng thử lại." };
  if (Number(usage.data) >= limit) return { ok: false, message: `Quán đã dùng hết ${limit} lượt đọc ảnh của tháng này.` };

  const admin = createAdminClient();
  const started = await admin.rpc("start_ai_menu_import", { p_store: manager.storeId, p_user: manager.userId, p_images: photos.length, p_monthly_limit: limit });
  if (started.error || typeof started.data !== "string") {
    if (started.error?.message?.includes("ai import quota")) return { ok: false, message: `Quán đã dùng hết ${limit} lượt đọc ảnh của tháng này.` };
    console.error("[menu-import] start failed:", started.error?.code, started.error?.message);
    return { ok: false, message: started.error?.code === "PGRST202" ? migrationMessage : "Chưa bắt đầu đọc ảnh được. Vui lòng thử lại." };
  }

  const reading = await readMenuPhotos(photos);
  const { error: logError } = await admin.from("ai_menu_imports").update({
    status: reading.ok ? "succeeded" : "failed",
    model: reading.model.slice(0, 80),
    input_tokens: reading.usage.input,
    output_tokens: reading.usage.output,
    cost_usd: menuImportCostUsd(reading.model, reading.usage),
    dish_count: reading.ok ? reading.dishes.length : 0,
    error_code: reading.ok ? null : reading.reason,
    finished_at: new Date().toISOString(),
  }).eq("id", started.data);
  if (logError) console.error("[menu-import] log update failed:", logError.code, logError.message);

  const used = Number(usage.data) + (reading.ok || reading.usage.input > 0 ? 1 : 0);
  if (!reading.ok) {
    const message = {
      refused: "Không đọc được nội dung ảnh này. Hãy thử ảnh thực đơn khác.",
      "too-long": "Thực đơn quá dài cho một lần đọc. Hãy chia thành ít ảnh hơn mỗi lần.",
      unreadable: "Chưa đọc được thực đơn từ ảnh. Hãy chụp rõ hơn, đủ sáng và thẳng góc rồi thử lại.",
      busy: "Dịch vụ đọc ảnh đang bận. Vui lòng thử lại sau ít phút.",
      failed: "Chưa đọc được ảnh do lỗi hệ thống. Vui lòng thử lại sau.",
    }[reading.reason];
    return { ok: false, message };
  }
  return { ok: true, isMenu: reading.isMenu, dishes: reading.dishes, used, limit };
}

/**
 * Adds the reviewed dishes to the menu as drafts (one transaction). Returns an error message; on success
 * "" (the dialog, stay=1, closes itself on the refreshed menu) or a redirect to the menu.
 */
export async function saveImportedDishes(form: FormData): Promise<string> {
  const manager = await menuManager(form);
  if (!manager) return "Chỉ chủ quán và quản lý của quán ăn mới thêm được món.";
  refreshStorefront(manager.storeId);
  const dishes = readReviewedDishes(String(form.get("dishes") ?? ""));
  if (dishes === "empty") return "Hãy chọn ít nhất một món để thêm.";
  if (dishes === "price") return "Mỗi món được chọn cần có giá (và giá cho từng kích cỡ).";
  if (dishes === "invalid") return "Danh sách món chưa hợp lệ. Hãy kiểm tra tên món, danh mục và kích cỡ.";

  const { error } = await manager.supabase.rpc("import_menu_dishes", { p_store: manager.storeId, p_dishes: dishes });
  if (error) {
    if (error.message?.includes("plan_product_limit")) return "Gói hiện tại không đủ số món cho danh sách này. Hãy bỏ bớt món hoặc nâng cấp gói.";
    if (error.code === "PGRST202") return migrationMessage;
    if (error.code === "42501") return "Bạn không có quyền thêm món cho quán này.";
    console.error("[menu-import] import failed:", error.code, error.message);
    return "Chưa thêm được các món. Hãy kiểm tra lại danh sách rồi thử lại.";
  }
  revalidatePath("/dashboard/menu");
  if (form.get("stay") === "1") return "";
  redirect("/dashboard/menu?message=menu-imported");
}
