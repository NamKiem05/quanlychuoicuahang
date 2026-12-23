"use server";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { ingredientImageBucket, maxImportRows, stockErrorMessage, validateIngredient, type IngredientInput } from "@/lib/inventory";
import type { StockSaved } from "../stock-dialog";
import { getStockAccess, uuidPattern } from "../stock-data";

const listPath = "/dashboard/stock/ingredients";

/** A refusal to show in the form, or the saved ingredient (the form then closes or opens its page). */
export type IngredientFormState = { error: string | null; saved?: StockSaved };

function deniedText(status: "forbidden" | "plan" | "retail") {
  return status === "plan" ? "Gói hiện tại chưa có Quản lý kho nguyên liệu." : "Bạn không có quyền sửa kho nguyên liệu của quán này.";
}

/** Adds or edits an ingredient of the active store. The image is uploaded by the browser first. */
export async function saveIngredient(_previous: IngredientFormState, form: FormData): Promise<IngredientFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: deniedText(access.status) };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const id = String(form.get("id") ?? "");
  if (id && !uuidPattern.test(id)) return { error: "Không tìm thấy nguyên liệu." };
  const checked = validateIngredient(Object.fromEntries(
    ["code", "name", "category", "base_unit", "purchase_unit", "purchase_factor", "reference_price", "min_stock", "note"].map((key) => [key, form.get(key)])));
  if ("error" in checked) return { error: checked.error };
  const image = String(form.get("image_path") ?? "").trim() || null;
  const uploaded = form.get("image_uploaded") === "1" ? image : null;

  const { data, error } = await supabase.rpc("inventory_save_ingredient", {
    p_store: store.id, p_id: id || null, p_data: { ...checked.data, image_path: image },
  });
  if (error) {
    if (uploaded) await supabase.storage.from(ingredientImageBucket).remove([uploaded]);
    if (error.code === "55000") return { error: "Nguyên liệu đã có nhập xuất nên không đổi được đơn vị tồn kho. Hãy tạo nguyên liệu mới nếu cần." };
    return { error: stockErrorMessage(error, "Chưa lưu được nguyên liệu. Hãy thử lại.") };
  }
  const result = data as { id: string; old_image: string | null };
  if (result.old_image) await supabase.storage.from(ingredientImageBucket).remove([result.old_image]);
  revalidatePath(listPath, "layout");
  // The page the dialog sits on comes back with this response, so the closed dialog shows saved values.
  refresh();
  return { error: null, saved: { id: result.id, created: !id } };
}

/** Stops or resumes using an ingredient (it stays in documents and history). */
export async function setIngredientActive(form: FormData) {
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (!uuidPattern.test(id)) redirect(`${listPath}?message=failed`);
  const active = form.get("active") === "1";
  const { error } = await supabase.rpc("inventory_set_ingredient_active", { p_store: store.id, p_id: id, p_active: active });
  revalidatePath(listPath);
  redirect(`${listPath}/${id}?message=${error ? "failed" : active ? "activated" : "deactivated"}`);
}

export type ImportResult = { error: string } | { created: number; skipped: { row: number; name: string; reason: string }[] };

/** Creates the ingredients checked in the browser preview (new ones only; existing names or codes are skipped). */
export async function importIngredients(rows: IngredientInput[], storeId: string): Promise<ImportResult> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: deniedText(access.status) };
  const { context: { supabase }, store } = access;
  if (storeId !== store.id) return { error: "Cửa hàng đang làm việc đã thay đổi. Hãy tải lại trang." };
  if (!Array.isArray(rows) || !rows.length) return { error: "Không có dòng nào để nhập." };
  if (rows.length > maxImportRows) return { error: `Mỗi lần nhập tối đa ${maxImportRows} nguyên liệu.` };
  // Checked again on the server: the browser preview is only a convenience.
  const clean: IngredientInput[] = [];
  for (const row of rows) {
    const checked = validateIngredient((row ?? {}) as Record<string, unknown>);
    if ("error" in checked) return { error: `"${String(row?.name ?? "")}": ${checked.error}` };
    clean.push(checked.data);
  }
  const { data, error } = await supabase.rpc("inventory_import_ingredients", { p_store: store.id, p_rows: clean });
  if (error) return { error: stockErrorMessage(error, "Chưa nhập được danh sách. Hãy thử lại.") };
  revalidatePath(listPath);
  return data as { created: number; skipped: { row: number; name: string; reason: string }[] };
}
