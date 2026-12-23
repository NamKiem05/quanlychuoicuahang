"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { parseQuantity, stockErrorMessage } from "@/lib/inventory";
import { getStockAccess, uuidPattern } from "../stock-data";
import type { StockSaved } from "../stock-dialog";

const listPath = "/dashboard/stock/counts";

/** A refusal to show in the start form, or the new sheet (the dialog then opens it). */
export type CountStartState = { error: string | null; saved?: StockSaved };

/** Starts a stock-take sheet of every active ingredient (or one group). The page's key makes it once. */
export async function startCount(_previous: CountStartState, form: FormData): Promise<CountStartState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: access.status === "plan" ? "Gói hiện tại chưa có Quản lý kho nguyên liệu." : "Bạn không có quyền kiểm kê kho của quán này." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const key = String(form.get("request_key") ?? "");
  if (!uuidPattern.test(key)) return { error: "Phiếu không hợp lệ. Hãy tải lại trang." };
  const warehouse = String(form.get("warehouse_id") ?? "");
  if (warehouse && !uuidPattern.test(warehouse)) return { error: "Kho không hợp lệ. Hãy tải lại trang." };
  const { data, error } = await supabase.rpc("inventory_start_count", {
    p_store: store.id, p_key: key, p_warehouse: warehouse || null, p_category: String(form.get("category") ?? "").trim() || null, p_note: String(form.get("note") ?? "").trim().slice(0, 500),
  });
  if (error?.message?.includes("nothing to count")) return { error: "Không có nguyên liệu đang dùng nào trong nhóm đã chọn." };
  if (error || typeof data !== "string") return { error: stockErrorMessage(error, "Chưa tạo được phiếu kiểm kê. Hãy thử lại.") };
  revalidatePath(listPath);
  return { error: null, saved: { id: data, created: true } };
}

/**
 * Saves the typed counts (an empty box means "not counted": that ingredient is left as it is), then
 * confirms when asked: each counted ingredient moves to its count, the difference is kept on the sheet.
 */
export async function saveCount(form: FormData) {
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (!uuidPattern.test(id)) redirect(`${listPath}?message=failed`);
  const page = `${listPath}/${id}`;
  const countedOn = String(form.get("counted_on") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(countedOn)) redirect(`${page}?message=bad-date`);

  const lines: { ingredient_id: string; counted_qty: string | null }[] = [];
  const bad: string[] = [];
  for (const [name, value] of form.entries()) {
    if (!name.startsWith("qty:")) continue;
    const ingredient = name.slice(4);
    if (!uuidPattern.test(ingredient)) continue;
    const text = String(value).trim();
    const qty = text ? parseQuantity(text, { allowZero: true }) : null;
    if (text && qty === null) { bad.push(ingredient); continue; }
    lines.push({ ingredient_id: ingredient, counted_qty: qty });
  }
  if (bad.length) redirect(`${page}?message=bad-qty`);
  if (lines.length > 3000) redirect(`${page}?message=failed`);

  const saved = await supabase.rpc("inventory_save_count", { p_store: store.id, p_id: id, p_counted_on: countedOn, p_lines: lines });
  if (saved.error) redirect(`${page}?message=${saved.error.code === "55000" ? "closed" : saved.error.message.includes("date") ? "bad-date" : "failed"}`);
  revalidatePath(page);
  if (form.get("intent") !== "confirm") redirect(`${page}?message=saved`);

  const confirmed = await supabase.rpc("inventory_confirm_count", { p_store: store.id, p_id: id });
  if (confirmed.error) {
    const text = stockErrorMessage(confirmed.error);
    redirect(`${page}?message=${text.includes("ít nhất một") ? "nothing-counted" : "confirm-failed"}`);
  }
  revalidatePath("/dashboard/stock", "layout");
  redirect(`${page}?message=confirmed`);
}

export async function cancelCount(form: FormData) {
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (!uuidPattern.test(id)) redirect(`${listPath}?message=failed`);
  const { error } = await supabase.rpc("inventory_cancel_count", { p_store: store.id, p_id: id });
  revalidatePath(listPath);
  redirect(`${listPath}/${id}?message=${error ? "failed" : "cancelled"}`);
}
