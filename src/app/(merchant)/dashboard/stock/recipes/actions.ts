"use server";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { parseQuantity, readRecipeLines, stockErrorMessage } from "@/lib/inventory";
import { getStockAccess, uuidPattern } from "../stock-data";
import type { StockSaved } from "../stock-dialog";

const listPath = "/dashboard/stock/recipes";

/** A refusal to show in the editor, or the saved recipe (the dialog then closes or opens its page). */
export type RecipeFormState = { error: string | null; saved?: StockSaved };

function deniedText(status: "forbidden" | "plan" | "retail") {
  if (status === "plan") return "Gói hiện tại chưa có Quản lý kho nguyên liệu.";
  return "Bạn không có quyền sửa công thức của quán này.";
}

/**
 * Saves a recipe: a dish's (product_id) or a prep (id, or new with request_key). The database checks
 * the store of every ingredient, refuses a prep inside itself and an editor opened before someone
 * else's save (version), and keeps a version only when something changed.
 */
export async function saveRecipe(_previous: RecipeFormState, form: FormData): Promise<RecipeFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: deniedText(access.status) };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const productId = String(form.get("product_id") ?? "");
  const id = String(form.get("id") ?? "");
  const key = String(form.get("request_key") ?? "");
  if (productId ? !uuidPattern.test(productId) : id ? !uuidPattern.test(id) : !uuidPattern.test(key)) {
    return { error: "Công thức không hợp lệ. Hãy tải lại trang." };
  }
  const lines = readRecipeLines(form.get("lines"));
  if ("error" in lines) return { error: lines.error };
  const versionText = String(form.get("version") ?? "");
  const version = /^\d{1,9}$/.test(versionText) ? Number(versionText) : null;

  const header: Record<string, string> = { note: String(form.get("note") ?? "").trim().slice(0, 500) };
  if (!productId) {
    const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 120) return { error: "Tên bán thành phẩm cần từ 2 đến 120 ký tự." };
    const yieldQty = parseQuantity(form.get("yield_qty"), { max: 1_000_000 });
    if (!yieldQty) return { error: "Sản lượng mỗi mẻ phải lớn hơn 0 (tối đa 3 chữ số thập phân)." };
    const yieldUnit = String(form.get("yield_unit") ?? "").trim();
    if (!yieldUnit || yieldUnit.length > 20) return { error: "Hãy ghi đơn vị của sản lượng (tối đa 20 ký tự)." };
    Object.assign(header, { name, yield_qty: yieldQty, yield_unit: yieldUnit });
  }

  const { data, error } = await supabase.rpc("inventory_save_recipe", {
    p_store: store.id, p_recipe: !productId && id ? id : null, p_product: productId || null, p_key: !productId && !id ? key : null,
    p_header: header, p_lines: lines.lines, p_version: version,
  });
  const saved = data as { id?: string } | null;
  if (error || !saved?.id) return { error: stockErrorMessage(error, "Chưa lưu được công thức. Hãy thử lại.") };
  revalidatePath(listPath, "layout");
  // A new prep opens its page; an edited recipe (and a dish, whose page is the product's) stays put.
  if (!productId && !id) return { error: null, saved: { id: saved.id, created: true } };
  refresh();
  return { error: null, saved: { id: productId || saved.id, created: false } };
}

/** Owner: the finance cost of a dish follows its recipe ("recipe") or is typed ("direct"). */
export async function setDishCosting(form: FormData) {
  const productId = String(form.get("product_id") ?? "");
  const page = uuidPattern.test(productId) ? `${listPath}/dishes/${productId}` : listPath;
  const access = await getStockAccess();
  if (access.status !== "ok" || !access.isOwner) redirect(`${page}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  if (!uuidPattern.test(productId)) redirect(`${listPath}?message=failed`);
  const method = form.get("method") === "recipe" ? "recipe" : "direct";
  const { error } = await supabase.rpc("inventory_set_dish_costing", { p_store: store.id, p_product: productId, p_method: method });
  if (error) redirect(`${page}?message=${error.message?.includes("without price") ? "missing-price" : "failed"}`);
  revalidatePath(listPath, "layout");
  revalidatePath("/dashboard/finance", "layout");
  redirect(`${page}?message=${method === "recipe" ? "costing-recipe" : "costing-direct"}`);
}

/** Deletes a recipe (a prep in use is refused by the database). */
export async function deleteRecipe(form: FormData) {
  const id = String(form.get("id") ?? "");
  const back = String(form.get("back") ?? "");
  const page = /^\/dashboard\/stock\/recipes(\/(dishes|preps)\/[0-9a-f-]{36})?$/i.test(back) ? back : listPath;
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${page}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  if (!uuidPattern.test(id)) redirect(`${page}?message=failed`);
  const { error } = await supabase.rpc("inventory_delete_recipe", { p_store: store.id, p_id: id });
  if (error) redirect(`${page}?message=${error.code === "23503" ? "prep-in-use" : "failed"}`);
  revalidatePath(listPath, "layout");
  revalidatePath("/dashboard/finance", "layout");
  redirect(`${form.get("kind") === "prep" ? `${listPath}?view=preps&` : `${page}?`}message=recipe-deleted`);
}

/** Stops or resumes offering a prep in recipe lines. */
export async function setPrepActive(form: FormData) {
  const id = String(form.get("id") ?? "");
  const page = uuidPattern.test(id) ? `${listPath}/preps/${id}` : `${listPath}?view=preps`;
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${page}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const active = form.get("active") === "true";
  const { error } = await supabase.rpc("inventory_set_prep_active", { p_store: store.id, p_id: id, p_active: active });
  if (error) redirect(`${page}?message=failed`);
  revalidatePath(listPath, "layout");
  redirect(`${page}?message=${active ? "activated" : "deactivated"}`);
}
