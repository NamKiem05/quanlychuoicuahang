"use server";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireExpectedStore } from "@/lib/active-store";
import { parseMoney } from "@/lib/finance";
import { readDocumentLines, stockErrorMessage } from "@/lib/inventory";
import { getStockAccess, uuidPattern } from "../stock-data";
import type { StockSaved } from "../stock-dialog";

const listPath = "/dashboard/stock/receipts";
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** A refusal to show in the form, or the saved receipt (the dialog then closes or opens its page). */
export type ReceiptFormState = { error: string | null; saved?: StockSaved };

/**
 * Saves a receipt draft (new: with the request key of the page, so a double click makes one draft),
 * then confirms it when asked: stock, average cost and lots are updated in the database at once.
 */
export async function saveReceipt(_previous: ReceiptFormState, form: FormData): Promise<ReceiptFormState> {
  const access = await getStockAccess();
  if (access.status !== "ok") return { error: access.status === "plan" ? "Gói hiện tại chưa có Quản lý kho nguyên liệu." : "Bạn không có quyền nhập kho của quán này." };
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);

  const id = String(form.get("id") ?? "");
  const key = String(form.get("request_key") ?? "");
  if (id ? !uuidPattern.test(id) : !uuidPattern.test(key)) return { error: "Phiếu không hợp lệ. Hãy tải lại trang." };
  const receivedOn = String(form.get("received_on") ?? "");
  if (!datePattern.test(receivedOn)) return { error: "Hãy chọn ngày nhập." };
  const supplier = String(form.get("supplier_id") ?? "");
  if (supplier && !uuidPattern.test(supplier)) return { error: "Nhà cung cấp không hợp lệ." };
  const feeText = String(form.get("shipping_fee") ?? "").trim();
  const fee = feeText ? parseMoney(feeText, 1_000_000_000) : 0;
  if (fee === null) return { error: "Phí vận chuyển không hợp lệ." };
  const warehouse = String(form.get("warehouse_id") ?? "");
  if (warehouse && !uuidPattern.test(warehouse)) return { error: "Kho không hợp lệ. Hãy tải lại trang." };
  const lines = readDocumentLines(form.get("lines"), true);
  if ("error" in lines) return { error: lines.error };

  const { data, error } = await supabase.rpc("inventory_save_receipt", {
    p_store: store.id, p_id: id || null, p_key: id ? null : key,
    p_header: { supplier_id: supplier || null, warehouse_id: warehouse || null, received_on: receivedOn, shipping_fee: String(fee), note: String(form.get("note") ?? "").trim().slice(0, 500) },
    p_lines: lines.lines,
  });
  if (error || typeof data !== "string") return { error: stockErrorMessage(error, "Chưa lưu được phiếu nhập. Hãy thử lại.") };
  revalidatePath(listPath, "layout");
  if (form.get("intent") !== "confirm") {
    // An edited draft stays on its page: the dialog closes on the refreshed page that comes with this answer.
    if (id) { refresh(); return { error: null, saved: { id: data, created: false } }; }
    return { error: null, saved: { id: data, created: true, message: "saved" } };
  }

  const confirmed = await supabase.rpc("inventory_confirm_receipt", { p_store: store.id, p_id: data });
  if (confirmed.error) return { error: null, saved: { id: data, created: !id, message: "confirm-failed" } };
  revalidatePath("/dashboard/stock", "layout");
  return { error: null, saved: { id: data, created: !id, message: "confirmed" } };
}

/** Confirms or cancels a draft from its page. */
export async function closeReceipt(form: FormData) {
  const access = await getStockAccess();
  if (access.status !== "ok") redirect(`${listPath}?message=forbidden`);
  const { context: { supabase }, store } = access;
  requireExpectedStore(form, store.id);
  const id = String(form.get("id") ?? "");
  if (!uuidPattern.test(id)) redirect(`${listPath}?message=failed`);
  const confirm = form.get("intent") === "confirm";
  const { error } = confirm
    ? await supabase.rpc("inventory_confirm_receipt", { p_store: store.id, p_id: id })
    : await supabase.rpc("inventory_cancel_receipt", { p_store: store.id, p_id: id });
  revalidatePath("/dashboard/stock", "layout");
  redirect(`${listPath}/${id}?message=${error ? (confirm ? "confirm-failed" : "failed") : confirm ? "confirmed" : "cancelled"}`);
}
